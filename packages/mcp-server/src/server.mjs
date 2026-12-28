#!/usr/bin/env node
/**
 * FERQORA Production Model Context Protocol (MCP) Server (stdio JSON-RPC 2.0)
 *
 * Strictly enforces RBAC via the operator's FERQORA_STAFF_TOKEN against FERQORA_API_URL.
 * Zero mock data: every tool calls the real FERQORA REST API v1 directly.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { FerqoraClient } from '../../sdk-ts/dist/index.js';

export const MCP_PROTOCOL_VERSION = '2024-11-05';

export const FERQORA_MCP_TOOLS = [
  {
    name: 'list_orders',
    description: 'List recent store orders with payment, fulfillment, and return statuses (EN/VI).',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
    },
  },
  {
    name: 'get_order',
    description: 'Fetch full details for a single order by UUID.',
    inputSchema: {
      type: 'object',
      required: ['order_id'],
      properties: { order_id: { type: 'string' } },
    },
  },
  {
    name: 'list_draft_orders',
    description: 'List draft orders created from chat, Zalo, Facebook, phone, or B2B.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
    },
  },
  {
    name: 'create_draft_order',
    description: 'Create a real draft order for a customer (supports VND/USD/SEA currencies, COD/VietQR/VNPay).',
    inputSchema: {
      type: 'object',
      required: ['customer_email', 'currency', 'lines'],
      properties: {
        sales_channel: { type: 'string', default: 'chat' },
        customer_email: { type: 'string' },
        customer_name: { type: 'string' },
        customer_phone: { type: 'string' },
        payment_method: { type: 'string', default: 'cod' },
        currency: { type: 'string', default: 'VND' },
        shipping_minor: { type: 'integer', default: 0 },
        notes: { type: 'string' },
        lines: {
          type: 'array',
          items: {
            type: 'object',
            required: ['quantity', 'unit_amount_minor'],
            properties: {
              variant_id: { type: 'string' },
              sku: { type: 'string' },
              title: { type: 'string' },
              quantity: { type: 'integer', minimum: 1 },
              unit_amount_minor: { type: 'integer', minimum: 0 },
            },
          },
        },
      },
    },
  },
  {
    name: 'convert_draft_order',
    description: 'Atomically convert an open draft order into a live order, payment intent, and COD tracker.',
    inputSchema: {
      type: 'object',
      required: ['draft_id'],
      properties: { draft_id: { type: 'string' } },
    },
  },
  {
    name: 'generate_vietqr',
    description: 'Generate an EMVCo CRC16 VietQR payload and QR image URL for a VND order.',
    inputSchema: {
      type: 'object',
      required: ['order_id'],
      properties: { order_id: { type: 'string' } },
    },
  },
  {
    name: 'list_cod_reconciliations',
    description: 'List COD reconciliation records (pending collection, collected, reconciled, disputed).',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 } },
    },
  },
  {
    name: 'check_cod_risk',
    description: 'Check customer COD return/cancellation risk score from real order history.',
    inputSchema: {
      type: 'object',
      required: ['email'],
      properties: { email: { type: 'string' } },
    },
  },
  {
    name: 'list_products',
    description: 'List catalog products in the store.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100, default: 25 } },
    },
  },
  {
    name: 'list_workflows',
    description: 'Inspect recent durable workflow executions and step logs (draft_order.convert, order.edit, order.exchange, vietqr.reconcile).',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100, default: 25 } },
    },
  },
  {
    name: 'get_vn_sea_catalog',
    description: 'Fetch active SEA country packs, Vietnam provinces, NAPAS banks, and store bilingual UI preferences.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_marketplace_channels',
    description: 'List connected Southeast Asian marketplace channels (Shopee, TikTok Shop, Lazada).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'push_marketplace_inventory',
    description: 'Push real PostgreSQL available stock balances to a connected marketplace channel (shopee or tiktok_shop).',
    inputSchema: {
      type: 'object',
      required: ['channel'],
      properties: { channel: { type: 'string', enum: ['shopee', 'tiktok_shop'] } },
    },
  },
  {
    name: 'list_ui_widgets',
    description: 'List declarative Admin UI extension widgets registered for this store.',
    inputSchema: {
      type: 'object',
      properties: { slot: { type: 'string' } },
    },
  },
];

function requireNonEmptyString(args, key) {
  const val = typeof args?.[key] === 'string' ? args[key].trim() : '';
  if (!val) {
    throw new Error(`Missing required non-empty string argument: ${key}`);
  }
  return val;
}

function parseBoundedLimit(raw, fallback, max = 100) {
  if (raw === undefined || raw === null) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.trunc(n), max);
}

export async function executeMcpTool(client, toolName, args = {}) {
  switch (toolName) {
    case 'list_orders':
      return client.adminListOrders({ limit: parseBoundedLimit(args.limit, 20) });
    case 'get_order':
      return client.adminGetOrder(requireNonEmptyString(args, 'order_id'));
    case 'list_draft_orders':
      return client.adminListDraftOrders(parseBoundedLimit(args.limit, 20));
    case 'create_draft_order':
      if (!args || typeof args !== 'object' || !Array.isArray(args.lines) || args.lines.length === 0) {
        throw new Error('create_draft_order requires a non-empty lines array');
      }
      return client.adminCreateDraftOrder(args);
    case 'convert_draft_order':
      return client.adminConvertDraftOrder(requireNonEmptyString(args, 'draft_id'));
    case 'generate_vietqr':
      return client.adminCreateOrderVietQr(requireNonEmptyString(args, 'order_id'));
    case 'list_cod_reconciliations':
      return client.adminListCodReconciliations(parseBoundedLimit(args.limit, 50));
    case 'check_cod_risk':
      return client.adminEvaluateCodRisk(requireNonEmptyString(args, 'email'));
    case 'list_products':
      return client.adminListProducts({ limit: parseBoundedLimit(args.limit, 25) });
    case 'list_workflows':
      return client.adminListWorkflowRuns(parseBoundedLimit(args.limit, 25));
    case 'get_vn_sea_catalog':
      return client.adminGetVnSeaCatalog();
    case 'list_marketplace_channels':
      return client.adminListMarketplaceChannels();
    case 'push_marketplace_inventory':
      return client.adminPushMarketplaceInventory(requireNonEmptyString(args, 'channel'));
    case 'list_ui_widgets':
      return client.adminListUiWidgets(
        typeof args.slot === 'string' && args.slot.trim() ? args.slot.trim() : undefined
      );
    default:
      throw new Error(`Unknown MCP tool: ${toolName}`);
  }
}

export async function handleJsonRpcRequest(client, req) {
  const id = req?.id ?? null;
  const method = req?.method;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: '@ferqora/mcp-server', version: '1.0.0' },
      },
    };
  }
  if (method === 'notifications/initialized') {
    return null;
  }
  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: FERQORA_MCP_TOOLS },
    };
  }
  if (method === 'tools/call') {
    const toolName = req?.params?.name;
    const args = req?.params?.arguments ?? {};
    try {
      const data = await executeMcpTool(client, toolName, args);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          isError: false,
        },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: err instanceof Error ? err.message : String(err),
            },
          ],
          isError: true,
        },
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${String(method)}` },
  };
}

function startStdioServer() {
  const baseUrl = (process.env.FERQORA_API_URL ?? 'http://127.0.0.1:8080/api/v1').replace(/\/+$/, '');
  const bearerToken = process.env.FERQORA_STAFF_TOKEN ?? '';
  const client = new FerqoraClient({
    baseUrl,
    ...(bearerToken ? { bearerToken } : {}),
  });

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed);
      const response = await handleJsonRpcRequest(client, parsed);
      if (response) {
        process.stdout.write(`${JSON.stringify(response)}\n`);
      }
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: err instanceof Error ? err.message : 'Parse error' },
        })}\n`
      );
    }
  });
}

const isMainEntry =
  Boolean(process.argv[1]) &&
  fs.realpathSync(path.resolve(process.argv[1])) ===
    fs.realpathSync(fileURLToPath(import.meta.url));

if (isMainEntry) {
  startStdioServer();
}
