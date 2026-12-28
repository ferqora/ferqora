import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useWebI18n } from '../i18n';

export interface CodeTabItem {
  readonly id: string;
  readonly label: string;
  readonly filename: string;
  readonly code: string;
}

async function copyTextSafe(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fallback below for non-HTTPS origins or restricted headless clipboard permissions
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const CodeWindow: React.FC<{
  readonly tabs: readonly CodeTabItem[];
  readonly ariaLabel?: string;
}> = ({ tabs, ariaLabel = 'Code examples' }) => {
  const { dict } = useWebI18n();
  const [activeId, setActiveId] = useState(tabs[0]?.id ?? '');
  const [copied, setCopied] = useState(false);

  const active = tabs.find((t) => t.id === activeId) ?? tabs[0];
  if (!active) return null;

  const handleCopy = async () => {
    const ok = await copyTextSafe(active.code);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="fq-code-window">
      <div className="fq-code-bar">
        <div className="fq-code-tabs" role="tablist" aria-label={ariaLabel}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={tab.id === active.id}
              className={`fq-code-tab ${tab.id === active.id ? 'active' : ''}`}
              onClick={() => {
                setActiveId(tab.id);
                setCopied(false);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="fq-code-tab"
          onClick={() => void handleCopy()}
          aria-label={dict.common.copy}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
        >
          {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          <span>{copied ? dict.common.copied : dict.common.copy}</span>
        </button>
      </div>
      <div
        style={{
          padding: '8px 20px',
          borderBottom: '1px solid var(--fq-border-dark)',
          fontSize: '0.73rem',
          color: 'var(--fq-text-muted-dark)',
          fontFamily: 'var(--fq-font-mono)',
        }}
      >
        {active.filename}
      </div>
      <pre className="fq-code-body">
        <code>{active.code}</code>
      </pre>
    </div>
  );
};

export const TerminalCopyBar: React.FC<{ readonly command: string }> = ({ command }) => {
  const { dict } = useWebI18n();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyTextSafe(command);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="fq-terminal-copy">
      <span style={{ color: '#34D399', userSelect: 'none' }}>$</span>
      <code>{command}</code>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={dict.common.copy}
        style={{
          background: 'rgba(255,255,255,0.08)',
          border: '1px solid rgba(255,255,255,0.14)',
          borderRadius: 6,
          padding: '4px 8px',
          color: '#E7EFEA',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          fontSize: '0.72rem',
          cursor: 'pointer',
          flexShrink: 0,
        }}
      >
        {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
        <span>{copied ? dict.common.copied : dict.common.copy}</span>
      </button>
    </div>
  );
};
