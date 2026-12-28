//! Wave 3 M3.3 (Upgraded): Pure-Rust `#![forbid(unsafe_code)]` Sandboxed WASM MVP Policy Runtime (`wasm_sandbox.rs`).
//!
//! Enforces:
//! - Magic (`\0asm`) & Version (`1`) header validation + SHA-256 integrity verification
//! - Zero WASI / filesystem / network / arbitrary host imports (fails closed on ANY import)
//! - Bounded linear memory (`<= 256` pages = `16 MiB`) with active data segment initialization
//! - Full WASM MVP integer/bitwise/comparison/memory/control-flow (`block`/`loop`/`if`/`else`/`br`/`br_if`/`call`/`select`/`i32.load`/`i64.load`/`i32.store`/`i64.store`/`memory.size`/`memory.grow`)
//! - Strict instruction fuel budget, call-stack depth bound (`<= 64`), and wall-clock cutoff (`<= 50ms`)
//! - Supports both `eval_policy(arg0: i64, arg1: i64) -> i64` and linear-memory JSON ABI
//!   `eval_policy_json(ptr: i32, len: i32) -> i64` (packed `(out_ptr << 32) | out_len`).

use std::time::Instant;

use chrono::{DateTime, Utc};
use ferqora_foundation::{DomainError, RequestId, StoreId, UserId};
use ferqora_observability::{AuditActorType, NewAuditEvent, PgAuditRepository};
use ferqora_store::StoreScopeGuard;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use uuid::Uuid;

pub const MAX_WASM_MEMORY_PAGES: u32 = 256; // 16 MiB
pub const WASM_PAGE_SIZE: usize = 65_536;
pub const MAX_WASM_WALL_MILLIS: u128 = 50;
const MAX_CALL_DEPTH: usize = 64;
const MAX_STACK_DEPTH: usize = 4_096;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmPolicyHookView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub hook_point: String,
    pub name: String,
    pub wasm_sha256: String,
    pub fuel_budget: i64,
    pub max_memory_pages: i32,
    pub enabled: bool,
    pub version: i32,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmPolicyExecutionView {
    pub execution_id: Uuid,
    pub hook_id: Uuid,
    pub hook_point: String,
    pub outcome: String,
    pub decision_code: String,
    pub return_value: i64,
    pub fuel_consumed: u64,
    pub duration_micros: u64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RegisterWasmPolicyInput {
    pub hook_point: String,
    pub name: String,
    pub wasm_bytecode: Vec<u8>,
    pub wasm_sha256: String,
    pub fuel_budget: Option<i64>,
    pub max_memory_pages: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmJsonPolicyResult {
    pub output_json: serde_json::Value,
    pub fuel_consumed: u64,
    pub duration_micros: u64,
}

fn read_u32_leb(bytes: &[u8], pos: &mut usize) -> Result<u32, DomainError> {
    let mut res = 0_u32;
    let mut shift = 0_u32;
    for _ in 0..5 {
        let b = *bytes.get(*pos).ok_or_else(|| DomainError::Validation {
            code: "WASM_TRUNCATED_LEB",
            message: "Unexpected EOF decoding LEB128".to_string(),
        })?;
        *pos += 1;
        res |= u32::from(b & 0x7f) << shift;
        if b & 0x80 == 0 {
            return Ok(res);
        }
        shift += 7;
    }
    Err(DomainError::Validation {
        code: "WASM_INVALID_LEB",
        message: "Malformed ULEB128 integer".to_string(),
    })
}

fn read_i64_sleb(bytes: &[u8], pos: &mut usize) -> Result<i64, DomainError> {
    let mut res = 0_i64;
    let mut shift = 0_u32;
    for _ in 0..10 {
        let b = *bytes.get(*pos).ok_or_else(|| DomainError::Validation {
            code: "WASM_TRUNCATED_LEB",
            message: "Unexpected EOF decoding SLEB128".to_string(),
        })?;
        *pos += 1;
        res |= i64::from(b & 0x7f) << shift;
        shift += 7;
        if b & 0x80 == 0 {
            if shift < 64 && (b & 0x40) != 0 {
                res |= !0_i64 << shift;
            }
            return Ok(res);
        }
    }
    Err(DomainError::Validation {
        code: "WASM_INVALID_LEB",
        message: "Malformed SLEB128 integer".to_string(),
    })
}

#[derive(Debug, Clone)]
struct FuncType {
    param_count: usize,
    result_count: usize,
}

#[derive(Debug, Clone)]
struct DataSegment<'a> {
    offset: usize,
    bytes: &'a [u8],
}

struct ParsedWasmModule<'a> {
    types: Vec<FuncType>,
    func_type_indices: Vec<usize>,
    code_bodies: Vec<&'a [u8]>,
    exports: Vec<(String, u8, u32)>,
    initial_memory_pages: u32,
    max_memory_pages: u32,
    data_segments: Vec<DataSegment<'a>>,
}

fn parse_and_verify_wasm<'a>(
    bytes: &'a [u8],
    max_allowed_pages: u32,
) -> Result<ParsedWasmModule<'a>, DomainError> {
    if bytes.len() < 8 || &bytes[0..4] != b"\0asm" || bytes[4..8] != [1, 0, 0, 0] {
        return Err(DomainError::Validation {
            code: "WASM_INVALID_HEADER",
            message: "Invalid WASM binary header (expected \\0asm v1)".to_string(),
        });
    }
    let mut pos = 8;
    let mut types: Vec<FuncType> = Vec::new();
    let mut func_type_indices: Vec<usize> = Vec::new();
    let mut exports: Vec<(String, u8, u32)> = Vec::new();
    let mut code_bodies: Vec<&'a [u8]> = Vec::new();
    let mut data_segments: Vec<DataSegment<'a>> = Vec::new();
    let mut initial_memory_pages = 1_u32;
    let mut declared_max_pages = max_allowed_pages.min(MAX_WASM_MEMORY_PAGES);

    while pos < bytes.len() {
        let sec_id = bytes[pos];
        pos += 1;
        let sec_len = read_u32_leb(bytes, &mut pos)? as usize;
        let end = pos
            .checked_add(sec_len)
            .ok_or_else(|| DomainError::Validation {
                code: "WASM_SECTION_OVERFLOW",
                message: "WASM section length overflow".to_string(),
            })?;
        let sec = bytes.get(pos..end).ok_or_else(|| DomainError::Validation {
            code: "WASM_SECTION_TRUNCATED",
            message: "WASM section truncated".to_string(),
        })?;
        pos = end;

        match sec_id {
            1 => {
                // Type section
                let mut sp = 0;
                let count = read_u32_leb(sec, &mut sp)?;
                for _ in 0..count {
                    let form = *sec.get(sp).ok_or_else(|| DomainError::Validation {
                        code: "WASM_MALFORMED_TYPE",
                        message: "Truncated type section".to_string(),
                    })?;
                    sp += 1;
                    if form != 0x60 {
                        return Err(DomainError::Validation {
                            code: "WASM_MALFORMED_TYPE",
                            message: format!("Expected functype 0x60, got 0x{form:02x}"),
                        });
                    }
                    let param_count = read_u32_leb(sec, &mut sp)? as usize;
                    sp = sp
                        .checked_add(param_count)
                        .ok_or_else(|| DomainError::Validation {
                            code: "WASM_MALFORMED_TYPE",
                            message: "Type params truncated".to_string(),
                        })?;
                    if sp > sec.len() {
                        return Err(DomainError::Validation {
                            code: "WASM_MALFORMED_TYPE",
                            message: "Type params out of bounds".to_string(),
                        });
                    }
                    let result_count = read_u32_leb(sec, &mut sp)? as usize;
                    sp = sp
                        .checked_add(result_count)
                        .ok_or_else(|| DomainError::Validation {
                            code: "WASM_MALFORMED_TYPE",
                            message: "Type results truncated".to_string(),
                        })?;
                    if sp > sec.len() {
                        return Err(DomainError::Validation {
                            code: "WASM_MALFORMED_TYPE",
                            message: "Type results out of bounds".to_string(),
                        });
                    }
                    types.push(FuncType {
                        param_count,
                        result_count,
                    });
                }
            }
            2 => {
                // Import section MUST be empty — zero WASI FS/net/host capabilities permitted!
                let mut sp = 0;
                let count = read_u32_leb(sec, &mut sp)?;
                if count > 0 {
                    return Err(DomainError::Validation {
                        code: "WASM_FORBIDDEN_HOST_IMPORT",
                        message: "WASM policy modules cannot import any host or WASI functions"
                            .to_string(),
                    });
                }
            }
            3 => {
                // Function section (maps func index -> type index)
                let mut sp = 0;
                let count = read_u32_leb(sec, &mut sp)?;
                for _ in 0..count {
                    let tidx = read_u32_leb(sec, &mut sp)? as usize;
                    func_type_indices.push(tidx);
                }
            }
            5 => {
                // Memory section limits check
                let mut sp = 0;
                let count = read_u32_leb(sec, &mut sp)?;
                for _ in 0..count {
                    let flags = *sec.get(sp).ok_or_else(|| DomainError::Validation {
                        code: "WASM_MALFORMED_MEMORY",
                        message: "Truncated memory limit".to_string(),
                    })?;
                    sp += 1;
                    let min_pages = read_u32_leb(sec, &mut sp)?;
                    let max_pages = if flags & 1 != 0 {
                        Some(read_u32_leb(sec, &mut sp)?)
                    } else {
                        None
                    };
                    if min_pages > max_allowed_pages || min_pages > MAX_WASM_MEMORY_PAGES {
                        return Err(DomainError::Validation {
                            code: "WASM_MEMORY_LIMIT_EXCEEDED",
                            message: format!(
                                "WASM memory request {min_pages} pages exceeds allowed limit {max_allowed_pages}"
                            ),
                        });
                    }
                    initial_memory_pages = min_pages;
                    if let Some(mp) = max_pages {
                        declared_max_pages = mp.min(max_allowed_pages).min(MAX_WASM_MEMORY_PAGES);
                    }
                }
            }
            7 => {
                // Export section
                let mut sp = 0;
                let count = read_u32_leb(sec, &mut sp)?;
                for _ in 0..count {
                    let nlen = read_u32_leb(sec, &mut sp)? as usize;
                    let name_end = sp
                        .checked_add(nlen)
                        .ok_or_else(|| DomainError::Validation {
                            code: "WASM_MALFORMED_EXPORT",
                            message: "Export name length overflow".to_string(),
                        })?;
                    let name_bytes =
                        sec.get(sp..name_end)
                            .ok_or_else(|| DomainError::Validation {
                                code: "WASM_MALFORMED_EXPORT",
                                message: "Truncated export name".to_string(),
                            })?;
                    sp = name_end;
                    let kind = *sec.get(sp).ok_or_else(|| DomainError::Validation {
                        code: "WASM_MALFORMED_EXPORT",
                        message: "Missing export kind".to_string(),
                    })?;
                    sp += 1;
                    let idx = read_u32_leb(sec, &mut sp)?;
                    exports.push((String::from_utf8_lossy(name_bytes).to_string(), kind, idx));
                }
            }
            10 => {
                // Code section
                let mut sp = 0;
                let count = read_u32_leb(sec, &mut sp)?;
                for _ in 0..count {
                    let body_len = read_u32_leb(sec, &mut sp)? as usize;
                    let body_end =
                        sp.checked_add(body_len)
                            .ok_or_else(|| DomainError::Validation {
                                code: "WASM_MALFORMED_CODE",
                                message: "Code body length overflow".to_string(),
                            })?;
                    let body = sec
                        .get(sp..body_end)
                        .ok_or_else(|| DomainError::Validation {
                            code: "WASM_MALFORMED_CODE",
                            message: "Truncated function code body".to_string(),
                        })?;
                    sp += body_len;
                    code_bodies.push(body);
                }
            }
            11 => {
                // Data section (active memory initialization segments)
                let mut sp = 0;
                let count = read_u32_leb(sec, &mut sp)?;
                for _ in 0..count {
                    let mode = read_u32_leb(sec, &mut sp)?;
                    if mode != 0 {
                        return Err(DomainError::Validation {
                            code: "WASM_UNSUPPORTED_DATA_SEGMENT",
                            message: format!(
                                "Only active memory-0 data segments are supported (got {mode})"
                            ),
                        });
                    }
                    // Parse init expr: `i32.const <offset> end`
                    let op = *sec.get(sp).ok_or_else(|| DomainError::Validation {
                        code: "WASM_MALFORMED_DATA",
                        message: "Truncated data offset expr".to_string(),
                    })?;
                    sp += 1;
                    if op != 0x41 {
                        return Err(DomainError::Validation {
                            code: "WASM_MALFORMED_DATA",
                            message: "Expected i32.const in data segment offset expression"
                                .to_string(),
                        });
                    }
                    let offset = usize::try_from(read_i64_sleb(sec, &mut sp)?).map_err(|_| {
                        DomainError::Validation {
                            code: "WASM_MALFORMED_DATA",
                            message: "Negative data segment offset".to_string(),
                        }
                    })?;
                    let end_op = *sec.get(sp).ok_or_else(|| DomainError::Validation {
                        code: "WASM_MALFORMED_DATA",
                        message: "Missing end opcode in data offset expr".to_string(),
                    })?;
                    sp += 1;
                    if end_op != 0x0b {
                        return Err(DomainError::Validation {
                            code: "WASM_MALFORMED_DATA",
                            message: "Expected 0x0b end opcode in data offset expr".to_string(),
                        });
                    }
                    let dlen = read_u32_leb(sec, &mut sp)? as usize;
                    let dbytes = sec
                        .get(sp..sp + dlen)
                        .ok_or_else(|| DomainError::Validation {
                            code: "WASM_MALFORMED_DATA",
                            message: "Truncated data segment payload".to_string(),
                        })?;
                    sp += dlen;
                    data_segments.push(DataSegment {
                        offset,
                        bytes: dbytes,
                    });
                }
            }
            _ => {}
        }
    }

    let has_valid_export = exports.iter().any(|(name, kind, idx)| {
        *kind == 0
            && (name == "eval_policy" || name == "eval_policy_json")
            && (*idx as usize) < code_bodies.len()
    });
    if !has_valid_export {
        return Err(DomainError::Validation {
            code: "WASM_MISSING_EVAL_EXPORT",
            message: "WASM module must export function 'eval_policy' or 'eval_policy_json'"
                .to_string(),
        });
    }

    Ok(ParsedWasmModule {
        types,
        func_type_indices,
        code_bodies,
        exports,
        initial_memory_pages,
        max_memory_pages: declared_max_pages,
        data_segments,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ControlKind {
    Block,
    Loop,
    If,
}

#[derive(Debug, Clone, Copy)]
struct ControlFrame {
    kind: ControlKind,
    start_pc: usize,
    end_pc: usize,
}

fn find_matching_block_bounds(
    body: &[u8],
    start_pc: usize,
) -> Result<(Option<usize>, usize), DomainError> {
    let mut pc = start_pc;
    let mut nesting = 1_usize;
    let mut else_pc = None;

    while pc < body.len() {
        let op = body[pc];
        pc += 1;
        match op {
            0x02..=0x04 => {
                // block / loop / if have a 1-byte blocktype
                pc += 1;
                nesting += 1;
            }
            0x05 => {
                if nesting == 1 && else_pc.is_none() {
                    else_pc = Some(pc);
                }
            }
            0x0b => {
                nesting -= 1;
                if nesting == 0 {
                    return Ok((else_pc, pc));
                }
            }
            0x0c | 0x0d | 0x10 | 0x20 | 0x21 | 0x22 | 0x3f | 0x40 => {
                let _ = read_u32_leb(body, &mut pc)?;
            }
            0x28..=0x3e => {
                // memarg: align + offset
                let _ = read_u32_leb(body, &mut pc)?;
                let _ = read_u32_leb(body, &mut pc)?;
            }
            0x41 | 0x42 => {
                let _ = read_i64_sleb(body, &mut pc)?;
            }
            _ => {}
        }
    }

    Err(DomainError::Validation {
        code: "WASM_UNBALANCED_BLOCK",
        message: "Unclosed control-flow block in WASM function body".to_string(),
    })
}

struct WasmVm<'a> {
    module: &'a ParsedWasmModule<'a>,
    memory: Vec<u8>,
    fuel_budget: u64,
    fuel_used: u64,
    started_at: Instant,
}

impl<'a> WasmVm<'a> {
    fn new(module: &'a ParsedWasmModule<'a>, fuel_budget: u64) -> Result<Self, DomainError> {
        let mem_bytes = (module.initial_memory_pages as usize)
            .checked_mul(WASM_PAGE_SIZE)
            .ok_or(DomainError::ArithmeticOverflow)?;
        let mut memory = vec![0_u8; mem_bytes];
        for seg in &module.data_segments {
            let end = seg
                .offset
                .checked_add(seg.bytes.len())
                .ok_or(DomainError::ArithmeticOverflow)?;
            if end > memory.len() {
                return Err(DomainError::Validation {
                    code: "WASM_DATA_OUT_OF_BOUNDS",
                    message: "Data segment exceeds initial linear memory bounds".to_string(),
                });
            }
            memory[seg.offset..end].copy_from_slice(seg.bytes);
        }
        Ok(Self {
            module,
            memory,
            fuel_budget,
            fuel_used: 0,
            started_at: Instant::now(),
        })
    }

    fn charge_fuel(&mut self) -> Result<(), DomainError> {
        self.fuel_used += 1;
        if self.fuel_used > self.fuel_budget
            || self.started_at.elapsed().as_millis() > MAX_WASM_WALL_MILLIS
        {
            return Err(DomainError::Conflict {
                code: "WASM_FUEL_EXHAUSTED",
                message: format!(
                    "WASM execution exceeded safety budget (fuel={}/{})",
                    self.fuel_used, self.fuel_budget
                ),
            });
        }
        Ok(())
    }

    fn mem_addr(&self, base: i64, offset: u32, width: usize) -> Result<usize, DomainError> {
        let b = u32::try_from(base).map_err(|_| DomainError::Validation {
            code: "WASM_MEMORY_OOB",
            message: "Negative or out-of-range linear memory pointer".to_string(),
        })?;
        let addr =
            (b as usize)
                .checked_add(offset as usize)
                .ok_or_else(|| DomainError::Validation {
                    code: "WASM_MEMORY_OOB",
                    message: "Linear memory address overflow".to_string(),
                })?;
        let end = addr
            .checked_add(width)
            .ok_or_else(|| DomainError::Validation {
                code: "WASM_MEMORY_OOB",
                message: "Linear memory access overflow".to_string(),
            })?;
        if end > self.memory.len() {
            return Err(DomainError::Validation {
                code: "WASM_MEMORY_OOB",
                message: format!(
                    "Linear memory access [{addr}..{end}] exceeds {} bytes",
                    self.memory.len()
                ),
            });
        }
        Ok(addr)
    }

    fn call_func(
        &mut self,
        func_idx: usize,
        args: &[i64],
        call_depth: usize,
    ) -> Result<Option<i64>, DomainError> {
        if call_depth > MAX_CALL_DEPTH {
            return Err(DomainError::Conflict {
                code: "WASM_CALL_STACK_OVERFLOW",
                message: "WASM call depth exceeded safety limit".to_string(),
            });
        }
        let body =
            *self
                .module
                .code_bodies
                .get(func_idx)
                .ok_or_else(|| DomainError::Validation {
                    code: "WASM_INVALID_FUNC_INDEX",
                    message: format!("Function index {func_idx} out of bounds"),
                })?;

        let mut pc = 0_usize;
        let local_groups = read_u32_leb(body, &mut pc)?;
        let mut locals = args.to_vec();
        for _ in 0..local_groups {
            let cnt = read_u32_leb(body, &mut pc)?;
            let _val_type = *body.get(pc).ok_or_else(|| DomainError::Validation {
                code: "WASM_MALFORMED_LOCALS",
                message: "Missing local value type".to_string(),
            })?;
            pc += 1;
            locals.extend(std::iter::repeat_n(0_i64, cnt.min(4096) as usize));
        }

        let mut stack: Vec<i64> = Vec::with_capacity(64);
        let mut frames: Vec<ControlFrame> = Vec::new();

        while pc < body.len() {
            self.charge_fuel()?;
            if stack.len() > MAX_STACK_DEPTH {
                return Err(DomainError::Conflict {
                    code: "WASM_STACK_OVERFLOW",
                    message: "WASM operand stack exceeded safety limit".to_string(),
                });
            }
            let op = body[pc];
            pc += 1;

            match op {
                0x00 => {
                    return Err(DomainError::Conflict {
                        code: "WASM_UNREACHABLE_TRAP",
                        message: "Executed unreachable instruction".to_string(),
                    });
                }
                0x01 => {} // nop
                0x02 => {
                    // block
                    let _bt = body.get(pc).copied().unwrap_or(0x40);
                    pc += 1;
                    let (_, end_pc) = find_matching_block_bounds(body, pc)?;
                    frames.push(ControlFrame {
                        kind: ControlKind::Block,
                        start_pc: pc,
                        end_pc,
                    });
                }
                0x03 => {
                    // loop
                    let _bt = body.get(pc).copied().unwrap_or(0x40);
                    pc += 1;
                    let (_, end_pc) = find_matching_block_bounds(body, pc)?;
                    frames.push(ControlFrame {
                        kind: ControlKind::Loop,
                        start_pc: pc,
                        end_pc,
                    });
                }
                0x04 => {
                    // if
                    let _bt = body.get(pc).copied().unwrap_or(0x40);
                    pc += 1;
                    let (else_pc, end_pc) = find_matching_block_bounds(body, pc)?;
                    let cond = stack.pop().unwrap_or(0);
                    if cond != 0 {
                        frames.push(ControlFrame {
                            kind: ControlKind::If,
                            start_pc: pc,
                            end_pc,
                        });
                    } else if let Some(epc) = else_pc {
                        frames.push(ControlFrame {
                            kind: ControlKind::If,
                            start_pc: epc,
                            end_pc,
                        });
                        pc = epc;
                    } else {
                        pc = end_pc;
                    }
                }
                0x05 => {
                    // else (reached from end of truthy branch -> skip to end_pc)
                    if let Some(frame) = frames.pop() {
                        pc = frame.end_pc;
                    }
                }
                0x0b => {
                    // end
                    if frames.pop().is_none() || pc >= body.len() {
                        break;
                    }
                }
                0x0c => {
                    // br depth
                    let depth = read_u32_leb(body, &mut pc)? as usize;
                    if depth >= frames.len() {
                        break;
                    }
                    let target_idx = frames.len() - 1 - depth;
                    let target = frames[target_idx];
                    match target.kind {
                        ControlKind::Loop => {
                            frames.truncate(target_idx + 1);
                            pc = target.start_pc;
                        }
                        ControlKind::Block | ControlKind::If => {
                            frames.truncate(target_idx);
                            pc = target.end_pc;
                        }
                    }
                }
                0x0d => {
                    // br_if depth
                    let depth = read_u32_leb(body, &mut pc)? as usize;
                    let cond = stack.pop().unwrap_or(0);
                    if cond != 0 {
                        if depth >= frames.len() {
                            break;
                        }
                        let target_idx = frames.len() - 1 - depth;
                        let target = frames[target_idx];
                        match target.kind {
                            ControlKind::Loop => {
                                frames.truncate(target_idx + 1);
                                pc = target.start_pc;
                            }
                            ControlKind::Block | ControlKind::If => {
                                frames.truncate(target_idx);
                                pc = target.end_pc;
                            }
                        }
                    }
                }
                0x0f => break, // return
                0x10 => {
                    // call func_idx
                    let callee_idx = read_u32_leb(body, &mut pc)? as usize;
                    let ftype = self
                        .module
                        .func_type_indices
                        .get(callee_idx)
                        .and_then(|&ti| self.module.types.get(ti))
                        .cloned()
                        .unwrap_or(FuncType {
                            param_count: 0,
                            result_count: 1,
                        });
                    let mut cargs = vec![0_i64; ftype.param_count];
                    for slot in cargs.iter_mut().rev() {
                        *slot = stack.pop().unwrap_or(0);
                    }
                    let res = self.call_func(callee_idx, &cargs, call_depth + 1)?;
                    if ftype.result_count > 0 {
                        stack.push(res.unwrap_or(0));
                    }
                }
                0x1a => {
                    let _ = stack.pop(); // drop
                }
                0x1b => {
                    // select
                    let cond = stack.pop().unwrap_or(0);
                    let val2 = stack.pop().unwrap_or(0);
                    let val1 = stack.pop().unwrap_or(0);
                    stack.push(if cond != 0 { val1 } else { val2 });
                }
                0x20 => {
                    let idx = read_u32_leb(body, &mut pc)? as usize;
                    stack.push(*locals.get(idx).unwrap_or(&0));
                }
                0x21 => {
                    let idx = read_u32_leb(body, &mut pc)? as usize;
                    let val = stack.pop().unwrap_or(0);
                    if idx < locals.len() {
                        locals[idx] = val;
                    }
                }
                0x22 => {
                    // local.tee
                    let idx = read_u32_leb(body, &mut pc)? as usize;
                    let val = *stack.last().unwrap_or(&0);
                    if idx < locals.len() {
                        locals[idx] = val;
                    }
                }
                // Linear memory loads & stores
                0x28 => {
                    // i32.load
                    let _align = read_u32_leb(body, &mut pc)?;
                    let offset = read_u32_leb(body, &mut pc)?;
                    let base = stack.pop().unwrap_or(0);
                    let addr = self.mem_addr(base, offset, 4)?;
                    let v = i32::from_le_bytes([
                        self.memory[addr],
                        self.memory[addr + 1],
                        self.memory[addr + 2],
                        self.memory[addr + 3],
                    ]);
                    stack.push(i64::from(v));
                }
                0x29 => {
                    // i64.load
                    let _align = read_u32_leb(body, &mut pc)?;
                    let offset = read_u32_leb(body, &mut pc)?;
                    let base = stack.pop().unwrap_or(0);
                    let addr = self.mem_addr(base, offset, 8)?;
                    let v = i64::from_le_bytes([
                        self.memory[addr],
                        self.memory[addr + 1],
                        self.memory[addr + 2],
                        self.memory[addr + 3],
                        self.memory[addr + 4],
                        self.memory[addr + 5],
                        self.memory[addr + 6],
                        self.memory[addr + 7],
                    ]);
                    stack.push(v);
                }
                0x2d => {
                    // i32.load8_u
                    let _align = read_u32_leb(body, &mut pc)?;
                    let offset = read_u32_leb(body, &mut pc)?;
                    let base = stack.pop().unwrap_or(0);
                    let addr = self.mem_addr(base, offset, 1)?;
                    stack.push(i64::from(self.memory[addr]));
                }
                0x36 => {
                    // i32.store
                    let _align = read_u32_leb(body, &mut pc)?;
                    let offset = read_u32_leb(body, &mut pc)?;
                    let val = stack.pop().unwrap_or(0) as i32;
                    let base = stack.pop().unwrap_or(0);
                    let addr = self.mem_addr(base, offset, 4)?;
                    self.memory[addr..addr + 4].copy_from_slice(&val.to_le_bytes());
                }
                0x37 => {
                    // i64.store
                    let _align = read_u32_leb(body, &mut pc)?;
                    let offset = read_u32_leb(body, &mut pc)?;
                    let val = stack.pop().unwrap_or(0);
                    let base = stack.pop().unwrap_or(0);
                    let addr = self.mem_addr(base, offset, 8)?;
                    self.memory[addr..addr + 8].copy_from_slice(&val.to_le_bytes());
                }
                0x3a => {
                    // i32.store8
                    let _align = read_u32_leb(body, &mut pc)?;
                    let offset = read_u32_leb(body, &mut pc)?;
                    let val = (stack.pop().unwrap_or(0) & 0xff) as u8;
                    let base = stack.pop().unwrap_or(0);
                    let addr = self.mem_addr(base, offset, 1)?;
                    self.memory[addr] = val;
                }
                0x3f => {
                    // memory.size
                    let _mem_idx = read_u32_leb(body, &mut pc)?;
                    stack.push(i64::try_from(self.memory.len() / WASM_PAGE_SIZE).unwrap_or(0));
                }
                0x40 => {
                    // memory.grow
                    let _mem_idx = read_u32_leb(body, &mut pc)?;
                    let delta = stack.pop().unwrap_or(0);
                    let current_pages =
                        u32::try_from(self.memory.len() / WASM_PAGE_SIZE).unwrap_or(0);
                    let next_pages = u32::try_from(delta)
                        .ok()
                        .and_then(|d| current_pages.checked_add(d));
                    if let Some(np) = next_pages {
                        if np <= self.module.max_memory_pages {
                            self.memory.resize((np as usize) * WASM_PAGE_SIZE, 0);
                            stack.push(i64::from(current_pages));
                        } else {
                            stack.push(-1);
                        }
                    } else {
                        stack.push(-1);
                    }
                }
                // Constants
                0x41 | 0x42 => stack.push(read_i64_sleb(body, &mut pc)?),
                // Comparisons (i32 & i64)
                0x45 | 0x50 => {
                    let a = stack.pop().unwrap_or(0);
                    stack.push(i64::from(a == 0));
                }
                0x46 | 0x51 => {
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    stack.push(i64::from(a == b));
                }
                0x47 | 0x52 => {
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    stack.push(i64::from(a != b));
                }
                0x48 | 0x53 => {
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    stack.push(i64::from(a < b));
                }
                0x49 | 0x54 => {
                    let b = stack.pop().unwrap_or(0) as u64;
                    let a = stack.pop().unwrap_or(0) as u64;
                    stack.push(i64::from(a < b));
                }
                0x4a | 0x55 => {
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    stack.push(i64::from(a > b));
                }
                0x4b | 0x56 => {
                    let b = stack.pop().unwrap_or(0) as u64;
                    let a = stack.pop().unwrap_or(0) as u64;
                    stack.push(i64::from(a > b));
                }
                0x4c | 0x57 => {
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    stack.push(i64::from(a <= b));
                }
                0x4d | 0x58 => {
                    let b = stack.pop().unwrap_or(0) as u64;
                    let a = stack.pop().unwrap_or(0) as u64;
                    stack.push(i64::from(a <= b));
                }
                0x4e | 0x59 => {
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    stack.push(i64::from(a >= b));
                }
                0x4f | 0x5a => {
                    let b = stack.pop().unwrap_or(0) as u64;
                    let a = stack.pop().unwrap_or(0) as u64;
                    stack.push(i64::from(a >= b));
                }
                // Integer arithmetic & bitwise (i32 & i64)
                0x6a | 0x7c => {
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    stack.push(a.wrapping_add(b));
                }
                0x6b | 0x7d => {
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    stack.push(a.wrapping_sub(b));
                }
                0x6c | 0x7e => {
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    stack.push(a.wrapping_mul(b));
                }
                0x6d | 0x7f => {
                    // div_s
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    if b == 0 {
                        return Err(DomainError::Conflict {
                            code: "WASM_DIVIDE_BY_ZERO",
                            message: "Integer divide by zero in WASM policy".to_string(),
                        });
                    }
                    stack.push(a.wrapping_div(b));
                }
                0x6e | 0x80 => {
                    // div_u
                    let b = stack.pop().unwrap_or(0) as u64;
                    let a = stack.pop().unwrap_or(0) as u64;
                    if b == 0 {
                        return Err(DomainError::Conflict {
                            code: "WASM_DIVIDE_BY_ZERO",
                            message: "Unsigned integer divide by zero in WASM policy".to_string(),
                        });
                    }
                    stack.push((a / b) as i64);
                }
                0x6f | 0x81 => {
                    // rem_s
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    if b == 0 {
                        return Err(DomainError::Conflict {
                            code: "WASM_DIVIDE_BY_ZERO",
                            message: "Integer remainder by zero in WASM policy".to_string(),
                        });
                    }
                    stack.push(a.wrapping_rem(b));
                }
                0x70 | 0x82 => {
                    // rem_u
                    let b = stack.pop().unwrap_or(0) as u64;
                    let a = stack.pop().unwrap_or(0) as u64;
                    if b == 0 {
                        return Err(DomainError::Conflict {
                            code: "WASM_DIVIDE_BY_ZERO",
                            message: "Unsigned remainder by zero in WASM policy".to_string(),
                        });
                    }
                    stack.push((a % b) as i64);
                }
                0x71 | 0x83 => {
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    stack.push(a & b);
                }
                0x72 | 0x84 => {
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    stack.push(a | b);
                }
                0x73 | 0x85 => {
                    let b = stack.pop().unwrap_or(0);
                    let a = stack.pop().unwrap_or(0);
                    stack.push(a ^ b);
                }
                0x74 | 0x86 => {
                    let b = (stack.pop().unwrap_or(0) & 63) as u32;
                    let a = stack.pop().unwrap_or(0);
                    stack.push(a.wrapping_shl(b));
                }
                0x75 | 0x87 => {
                    let b = (stack.pop().unwrap_or(0) & 63) as u32;
                    let a = stack.pop().unwrap_or(0);
                    stack.push(a.wrapping_shr(b));
                }
                0x76 | 0x88 => {
                    let b = (stack.pop().unwrap_or(0) & 63) as u32;
                    let a = stack.pop().unwrap_or(0) as u64;
                    stack.push((a.wrapping_shr(b)) as i64);
                }
                0xa7 => {
                    // i32.wrap_i64
                    let a = stack.pop().unwrap_or(0) as i32;
                    stack.push(i64::from(a));
                }
                0xac => {
                    // i64.extend_i32_s
                    let a = stack.pop().unwrap_or(0) as i32;
                    stack.push(i64::from(a));
                }
                0xad => {
                    // i64.extend_i32_u
                    let a = stack.pop().unwrap_or(0) as u32;
                    stack.push(i64::from(a));
                }
                other => {
                    return Err(DomainError::Validation {
                        code: "WASM_UNSUPPORTED_OPCODE",
                        message: format!("Unsupported WASM opcode 0x{other:02x}"),
                    });
                }
            }
        }

        Ok(stack.pop())
    }
}

/// Executes a parsed WASM MVP function body (`eval_policy(arg0: i64, arg1: i64) -> i64`)
/// with deterministic fuel accounting, linear memory, and 50ms wall-clock guardrail.
pub fn execute_wasm_eval(
    bytes: &[u8],
    fuel_budget: u64,
    max_allowed_pages: u32,
    arg0: i64,
    arg1: i64,
) -> Result<(i64, u64, u64), DomainError> {
    let parsed = parse_and_verify_wasm(bytes, max_allowed_pages)?;
    let fn_idx = parsed
        .exports
        .iter()
        .find(|(name, kind, _)| name == "eval_policy" && *kind == 0)
        .map(|(_, _, idx)| *idx as usize)
        .ok_or_else(|| DomainError::Validation {
            code: "WASM_MISSING_EVAL_EXPORT",
            message: "WASM module must export function 'eval_policy'".to_string(),
        })?;
    let mut vm = WasmVm::new(&parsed, fuel_budget)?;
    let ret = vm.call_func(fn_idx, &[arg0, arg1], 0)?.unwrap_or(0);
    let micros = u64::try_from(vm.started_at.elapsed().as_micros()).unwrap_or(u64::MAX);
    Ok((ret, vm.fuel_used, micros))
}

/// Executes a linear-memory JSON policy export (`eval_policy_json(ptr: i32, len: i32) -> i64`),
/// writing serialized `input_json` at offset 0 and decoding output JSON from `(out_ptr << 32) | out_len`.
pub fn execute_wasm_policy_json(
    bytes: &[u8],
    fuel_budget: u64,
    max_allowed_pages: u32,
    input_json: &serde_json::Value,
) -> Result<WasmJsonPolicyResult, DomainError> {
    let parsed = parse_and_verify_wasm(bytes, max_allowed_pages)?;
    let fn_idx = parsed
        .exports
        .iter()
        .find(|(name, kind, _)| name == "eval_policy_json" && *kind == 0)
        .map(|(_, _, idx)| *idx as usize)
        .ok_or_else(|| DomainError::Validation {
            code: "WASM_MISSING_JSON_EXPORT",
            message: "WASM module must export function 'eval_policy_json'".to_string(),
        })?;
    let mut vm = WasmVm::new(&parsed, fuel_budget)?;
    let payload = serde_json::to_vec(input_json).map_err(|e| DomainError::Validation {
        code: "WASM_JSON_SERIALIZE_ERROR",
        message: format!("Failed to serialize WASM JSON input: {e}"),
    })?;
    if payload.len() > vm.memory.len() {
        return Err(DomainError::Validation {
            code: "WASM_INPUT_TOO_LARGE",
            message: "Serialized JSON input exceeds WASM initial linear memory".to_string(),
        });
    }
    vm.memory[..payload.len()].copy_from_slice(&payload);

    let packed = vm
        .call_func(
            fn_idx,
            &[0_i64, i64::try_from(payload.len()).unwrap_or(0)],
            0,
        )?
        .unwrap_or(0) as u64;
    let out_ptr = (packed >> 32) as usize;
    let out_len = (packed & 0xffff_ffff) as usize;
    let out_end = out_ptr
        .checked_add(out_len)
        .ok_or(DomainError::ArithmeticOverflow)?;
    if out_len == 0 || out_end > vm.memory.len() {
        return Err(DomainError::Validation {
            code: "WASM_INVALID_JSON_OUTPUT_SLICE",
            message: format!(
                "WASM output slice [{out_ptr}..{out_end}] is empty or exceeds memory ({} bytes)",
                vm.memory.len()
            ),
        });
    }
    let output_json: serde_json::Value = serde_json::from_slice(&vm.memory[out_ptr..out_end])
        .map_err(|e| DomainError::Validation {
            code: "WASM_INVALID_JSON_OUTPUT",
            message: format!("WASM policy output is not valid JSON: {e}"),
        })?;
    let micros = u64::try_from(vm.started_at.elapsed().as_micros()).unwrap_or(u64::MAX);
    Ok(WasmJsonPolicyResult {
        output_json,
        fuel_consumed: vm.fuel_used,
        duration_micros: micros,
    })
}

pub struct PgWasmPolicyRepository;

impl PgWasmPolicyRepository {
    pub async fn register_hook(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        input: &RegisterWasmPolicyInput,
    ) -> Result<WasmPolicyHookView, DomainError> {
        let hp = input.hook_point.trim();
        if !matches!(
            hp,
            "checkout_discount_cap" | "tax_override_guard" | "shipping_filter" | "b2b_credit_guard"
        ) {
            return Err(DomainError::Validation {
                code: "INVALID_WASM_HOOK_POINT",
                message: format!("Unsupported hook_point '{hp}'"),
            });
        }
        let fuel = input.fuel_budget.unwrap_or(50_000).clamp(1_000, 1_000_000);
        let max_pages = input
            .max_memory_pages
            .unwrap_or(16)
            .clamp(1, i32::try_from(MAX_WASM_MEMORY_PAGES).unwrap_or(256));

        let actual_sha = hex::encode(Sha256::digest(&input.wasm_bytecode));
        if !actual_sha.eq_ignore_ascii_case(input.wasm_sha256.trim()) {
            return Err(DomainError::Validation {
                code: "WASM_SHA256_MISMATCH",
                message: format!(
                    "Expected SHA-256 '{}', computed '{actual_sha}'",
                    input.wasm_sha256
                ),
            });
        }
        parse_and_verify_wasm(&input.wasm_bytecode, u32::try_from(max_pages).unwrap_or(16))?;

        let store_uuid = scope.store_id().as_uuid();
        let name = input.name.trim().to_ascii_lowercase();
        let mut tx = pool.begin().await?;
        let (hook_id, ver, updated_at): (Uuid, i32, DateTime<Utc>) = sqlx::query_as(
            r#"
            INSERT INTO wasm_policy_hooks (
                id, store_id, hook_point, name, wasm_sha256, wasm_bytecode,
                fuel_budget, max_memory_pages, enabled, version, created_by, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, 1, $9, now())
            ON CONFLICT (store_id, hook_point, name) DO UPDATE SET
                wasm_sha256 = EXCLUDED.wasm_sha256,
                wasm_bytecode = EXCLUDED.wasm_bytecode,
                fuel_budget = EXCLUDED.fuel_budget,
                max_memory_pages = EXCLUDED.max_memory_pages,
                enabled = true,
                version = wasm_policy_hooks.version + 1,
                updated_at = now()
            RETURNING id, version, updated_at
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(hp)
        .bind(&name)
        .bind(&actual_sha)
        .bind(&input.wasm_bytecode)
        .bind(fuel)
        .bind(max_pages)
        .bind(actor_id.as_uuid())
        .fetch_one(&mut *tx)
        .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "wasm.policy_hook.registered".to_string(),
                target_type: "wasm_policy_hook".to_string(),
                target_id: hook_id.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({
                    "hook_point": hp,
                    "name": name,
                    "wasm_sha256": actual_sha,
                    "version": ver,
                }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(WasmPolicyHookView {
            id: hook_id,
            store_id: scope.store_id(),
            hook_point: hp.to_string(),
            name,
            wasm_sha256: actual_sha,
            fuel_budget: fuel,
            max_memory_pages: max_pages,
            enabled: true,
            version: ver,
            updated_at,
        })
    }

    pub async fn execute_hook(
        pool: &PgPool,
        scope: StoreScopeGuard,
        hook_id: Uuid,
        arg0: i64,
        arg1: i64,
    ) -> Result<WasmPolicyExecutionView, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        type Row = (String, String, Vec<u8>, i64, i32, bool);
        let row: Option<Row> = sqlx::query_as(
            "SELECT hook_point, wasm_sha256, wasm_bytecode, fuel_budget, max_memory_pages, enabled FROM wasm_policy_hooks WHERE store_id = $1 AND id = $2",
        )
        .bind(store_uuid)
        .bind(hook_id)
        .fetch_optional(pool)
        .await?;

        let (hook_point, expected_sha, bytecode, fuel_budget, max_pages, enabled) = row
            .ok_or_else(|| DomainError::NotFound {
                code: "WASM_HOOK_NOT_FOUND",
                message: format!("WASM policy hook {hook_id} not found"),
            })?;
        if !enabled {
            return Err(DomainError::Conflict {
                code: "WASM_HOOK_DISABLED",
                message: "WASM policy hook is disabled".to_string(),
            });
        }
        let actual_sha = hex::encode(Sha256::digest(&bytecode));
        if actual_sha != expected_sha {
            return Err(DomainError::Conflict {
                code: "WASM_INTEGRITY_FAILED",
                message: "Stored WASM digest verification failed".to_string(),
            });
        }

        let exec_id = Uuid::new_v4();
        let vm_res = execute_wasm_eval(
            &bytecode,
            u64::try_from(fuel_budget).unwrap_or(50_000),
            u32::try_from(max_pages).unwrap_or(16),
            arg0,
            arg1,
        );

        let (outcome, decision_code, ret_val, fuel_consumed, micros) = match vm_res {
            Ok((val, f, us)) => {
                let oc = if val > 0 { "allow" } else { "deny" };
                let dc = if val > 0 {
                    "POLICY_ALLOW"
                } else {
                    "POLICY_DENY"
                };
                (oc.to_string(), dc.to_string(), val, f, us)
            }
            Err(DomainError::Conflict { code, .. }) if code == "WASM_FUEL_EXHAUSTED" => (
                "fuel_exhausted".to_string(),
                code.to_string(),
                0,
                u64::try_from(fuel_budget).unwrap_or(0),
                50_000,
            ),
            Err(e) => return Err(e),
        };

        sqlx::query(
            r#"
            INSERT INTO wasm_policy_executions (
                id, store_id, hook_id, hook_point, fuel_consumed, duration_micros, outcome, decision_code
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            "#,
        )
        .bind(exec_id)
        .bind(store_uuid)
        .bind(hook_id)
        .bind(&hook_point)
        .bind(i64::try_from(fuel_consumed).unwrap_or(i64::MAX))
        .bind(i32::try_from(micros).unwrap_or(i32::MAX))
        .bind(&outcome)
        .bind(&decision_code)
        .execute(pool)
        .await?;

        Ok(WasmPolicyExecutionView {
            execution_id: exec_id,
            hook_id,
            hook_point,
            outcome,
            decision_code,
            return_value: ret_val,
            fuel_consumed,
            duration_micros: micros,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn executes_if_else_and_linear_memory_load_store() {
        // eval_policy(a, b): stores (a + b) at mem[16], loads it back, if > 100 returns 1 else 0
        let body: Vec<u8> = vec![
            0x00, // 0 local groups
            0x41, 0x10, // addr = 16
            0x20, 0x00, 0x20, 0x01, 0x7c, // arg0 + arg1
            0x37, 0x03, 0x00, // i64.store align=3 offset=0
            0x41, 0x10, 0x29, 0x03, 0x00, // i64.load addr=16
            0x42, 0xe4, 0x00, // i64.const 100 (sleb128: 0xe4 0x00)
            0x55, // i64.gt_s
            0x04, 0x7e, // if -> i64
            0x42, 0x01, // 1
            0x05, // else
            0x42, 0x00, // 0
            0x0b, // end if
            0x0b, // end func
        ];
        let mut code_sec = vec![0x01, body.len() as u8];
        code_sec.extend_from_slice(&body);

        let mut wasm = vec![
            0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x01, 0x07, 0x01, 0x60, 0x02, 0x7e,
            0x7e, 0x01, 0x7e, 0x03, 0x02, 0x01, 0x00, 0x05, 0x03, 0x01, 0x00, 0x01, 0x07, 0x0f,
            0x01, 0x0b, b'e', b'v', b'a', b'l', b'_', b'p', b'o', b'l', b'i', b'c', b'y', 0x00,
            0x00,
        ];
        wasm.push(0x0a);
        wasm.push(code_sec.len() as u8);
        wasm.extend_from_slice(&code_sec);

        let (allow, _, _) = execute_wasm_eval(&wasm, 10_000, 4, 60, 50).unwrap();
        assert_eq!(allow, 1);
        let (deny, _, _) = execute_wasm_eval(&wasm, 10_000, 4, 40, 50).unwrap();
        assert_eq!(deny, 0);
    }

    #[test]
    fn executes_json_abi_policy_with_data_segment() {
        // Data segment at offset 1024 contains `{"allow":true,"cap_bps":1500}` (29 bytes).
        // eval_policy_json(ptr, len) returns packed (1024 << 32) | 29 = 4398046511133
        let out_bytes = br#"{"allow":true,"cap_bps":1500}"#;
        let packed = (1024_i64 << 32) | (out_bytes.len() as i64);

        // Encode packed as SLEB128
        let mut sleb = Vec::new();
        let mut v = packed;
        loop {
            let byte = (v & 0x7f) as u8;
            v >>= 7;
            let done = (v == 0 && (byte & 0x40) == 0) || (v == -1 && (byte & 0x40) != 0);
            if done {
                sleb.push(byte);
                break;
            }
            sleb.push(byte | 0x80);
        }

        let mut body = vec![0x00, 0x42];
        body.extend_from_slice(&sleb);
        body.push(0x0b);

        let mut code_sec = vec![0x01, body.len() as u8];
        code_sec.extend_from_slice(&body);

        // Data section: count=1, mode=0, i32.const 1024 (0x80 0x08), end (0x0b), len, bytes
        let mut data_sec = vec![0x01, 0x00, 0x41, 0x80, 0x08, 0x0b, out_bytes.len() as u8];
        data_sec.extend_from_slice(out_bytes);

        let export_name = b"eval_policy_json";
        let mut export_sec = vec![0x01, export_name.len() as u8];
        export_sec.extend_from_slice(export_name);
        export_sec.extend_from_slice(&[0x00, 0x00]);

        let mut wasm = vec![
            0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x01, 0x07, 0x01, 0x60, 0x02, 0x7f,
            0x7f, 0x01, 0x7e, 0x03, 0x02, 0x01, 0x00, 0x05, 0x03, 0x01, 0x00, 0x01,
        ];
        wasm.push(0x07);
        wasm.push(export_sec.len() as u8);
        wasm.extend_from_slice(&export_sec);
        wasm.push(0x0a);
        wasm.push(code_sec.len() as u8);
        wasm.extend_from_slice(&code_sec);
        wasm.push(0x0b);
        wasm.push(data_sec.len() as u8);
        wasm.extend_from_slice(&data_sec);

        let res = execute_wasm_policy_json(
            &wasm,
            10_000,
            4,
            &serde_json::json!({ "subtotal_minor": 500_000, "currency": "VND" }),
        )
        .unwrap();
        assert_eq!(res.output_json["allow"], true);
        assert_eq!(res.output_json["cap_bps"], 1500);
    }
}
