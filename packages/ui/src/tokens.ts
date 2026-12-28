export interface FerqoraSemanticTokens {
  readonly bg_canvas: string;
  readonly bg_surface: string;
  readonly bg_sidebar: string;
  readonly bg_topbar: string;
  readonly border_subtle: string;
  readonly text_primary: string;
  readonly text_secondary: string;
  readonly brand_primary: string;
  readonly brand_primary_hover: string;
  readonly brand_accent: string;
  readonly brand_accent_hover: string;
  readonly text_on_brand: string;
  readonly status_success_bg: string;
  readonly status_success_text: string;
  readonly status_warning_bg: string;
  readonly status_warning_text: string;
  readonly status_danger_bg: string;
  readonly status_danger_text: string;
  readonly status_danger_solid: string;
  readonly text_on_danger: string;
}

export interface FerqoraTypographyTokens {
  readonly font_sans: string;
  readonly font_display: string;
  readonly font_mono: string;
  readonly numeric_variant: string;
}

export interface FerqoraDesignTokens {
  readonly version: string;
  readonly semantic: FerqoraSemanticTokens;
  readonly semantic_dark: FerqoraSemanticTokens;
  readonly typography: FerqoraTypographyTokens;
}

export const DEFAULT_FERQORA_LIGHT_SEMANTIC: FerqoraSemanticTokens = {
  bg_canvas: '#F6F8F7',
  bg_surface: '#FFFFFF',
  bg_sidebar: '#EDF1EF',
  bg_topbar: '#0B1215',
  border_subtle: '#DCE4E0',
  text_primary: '#0B1215',
  text_secondary: '#4B5563',
  brand_primary: '#047857',
  brand_primary_hover: '#065F46',
  brand_accent: '#047857',
  brand_accent_hover: '#065F46',
  text_on_brand: '#FFFFFF',
  status_success_bg: '#ECFDF5',
  status_success_text: '#065F46',
  status_warning_bg: '#FFFBEB',
  status_warning_text: '#92400E',
  status_danger_bg: '#FEF2F2',
  status_danger_text: '#991B1B',
  status_danger_solid: '#B91C1C',
  text_on_danger: '#FFFFFF',
};

export const DEFAULT_FERQORA_DARK_SEMANTIC: FerqoraSemanticTokens = {
  bg_canvas: '#080D0F',
  bg_surface: '#10181B',
  bg_sidebar: '#0B1215',
  bg_topbar: '#060A0C',
  border_subtle: '#1E2C30',
  text_primary: '#F1F5F3',
  text_secondary: '#94A39D',
  brand_primary: '#10B981',
  brand_primary_hover: '#34D399',
  brand_accent: '#34D399',
  brand_accent_hover: '#6EE7B7',
  text_on_brand: '#052E16',
  status_success_bg: '#064E3B',
  status_success_text: '#A7F3D0',
  status_warning_bg: '#451A03',
  status_warning_text: '#FDE68A',
  status_danger_bg: '#450A0A',
  status_danger_text: '#FECACA',
  status_danger_solid: '#DC2626',
  text_on_danger: '#FFFFFF',
};

export const DEFAULT_FERQORA_TOKENS: FerqoraDesignTokens = {
  version: '2.1.0',
  semantic: DEFAULT_FERQORA_LIGHT_SEMANTIC,
  semantic_dark: DEFAULT_FERQORA_DARK_SEMANTIC,
  typography: {
    font_sans:
      "'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, sans-serif",
    font_display:
      "'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', 'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    font_mono:
      "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
    numeric_variant: 'tabular-nums',
  },
};

/** Converts semantic & typography tokens into CSS custom properties (`--fq-*`). */
export function tokensToCssVariables(
  tokens: FerqoraDesignTokens = DEFAULT_FERQORA_TOKENS,
  mode: 'light' | 'dark' = 'light'
): Record<string, string> {
  const vars: Record<string, string> = {};
  const palette = mode === 'dark' ? tokens.semantic_dark : tokens.semantic;
  for (const [key, value] of Object.entries(palette)) {
    vars[`--fq-${key.replace(/_/g, '-')}`] = value;
  }
  vars['--fq-font-sans'] = tokens.typography.font_sans;
  vars['--fq-font-display'] = tokens.typography.font_display;
  vars['--fq-font-mono'] = tokens.typography.font_mono;
  return vars;
}

export function renderTokensCssBlock(
  selector = ':root',
  tokens: FerqoraDesignTokens = DEFAULT_FERQORA_TOKENS,
  mode: 'light' | 'dark' = 'light'
): string {
  const entries = Object.entries(tokensToCssVariables(tokens, mode))
    .map(([k, v]) => `  ${k}: ${v};`)
    .join('\n');
  return `${selector} {\n${entries}\n}`;
}

export function renderThemeCssBundle(
  tokens: FerqoraDesignTokens = DEFAULT_FERQORA_TOKENS
): string {
  return [
    renderTokensCssBlock(':root', tokens, 'light'),
    renderTokensCssBlock('[data-theme="dark"]', tokens, 'dark'),
  ].join('\n\n');
}

function relativeLuminance(hex: string): number {
  const raw = hex.replace('#', '').trim();
  const clean =
    raw.length === 3 ? raw.split('').map((ch) => `${ch}${ch}`).join('') : raw;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const linearize = (c: number) =>
    c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** Computes exact WCAG 2.1/2.2 contrast ratio between two 6-digit hex colors. */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}
