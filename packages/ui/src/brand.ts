export interface FerqoraBrandMetadata {
  readonly name: 'FERQORA';
  readonly direction: 'Sovereign Emerald';
  readonly markName: 'FQ Ledger Prism';
  readonly primaryHex: '#047857';
  readonly primaryHoverHex: '#065F46';
  readonly obsidianHex: '#0B1215';
  readonly darkSignalHex: '#10B981';
}

export const FERQORA_BRAND: FerqoraBrandMetadata = {
  name: 'FERQORA',
  direction: 'Sovereign Emerald',
  markName: 'FQ Ledger Prism',
  primaryHex: '#047857',
  primaryHoverHex: '#065F46',
  obsidianHex: '#0B1215',
  darkSignalHex: '#10B981',
};

export interface RenderFerqoraMarkOptions {
  readonly size?: number;
  readonly theme?: 'light' | 'dark' | 'mono';
  readonly label?: string;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Generates the canonical FERQORA "FQ Ledger Prism" inline SVG mark
 * for SSR, transactional emails, thermal labels, and web components.
 */
export function renderFerqoraMarkSvg(options: RenderFerqoraMarkOptions = {}): string {
  const rawSize = options.size ?? 32;
  const size = Number.isFinite(rawSize) && rawSize > 0 ? Math.round(rawSize) : 32;
  const theme = options.theme ?? 'light';
  const label = escapeXmlAttr(options.label ?? 'FERQORA');
  const primary =
    theme === 'mono' ? '#000000' : theme === 'dark' ? '#FFFFFF' : FERQORA_BRAND.obsidianHex;
  const seal =
    theme === 'mono'
      ? '#000000'
      : theme === 'dark'
        ? FERQORA_BRAND.darkSignalHex
        : FERQORA_BRAND.primaryHex;

  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${label}"><path d="M18 6 H46 L58 18 V38 H51 V21 L43 13 H21 L13 21 V43 L21 51 H37 V58 H18 L6 46 V18 L18 6 Z" fill="${primary}"/><path d="M22 20 H44 V26.5 H29 V31 H40 V37.5 H29 V45 H22 V20 Z" fill="${primary}"/><path d="M41.5 41.5 L47 36 L58 47 L52.5 52.5 L47 47 L41.5 52.5 L36 47 L41.5 41.5 Z" fill="${seal}"/></svg>`;
}
