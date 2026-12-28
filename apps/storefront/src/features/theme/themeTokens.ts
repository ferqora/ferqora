import {
  getThemePreset,
  isThemePresetId,
  type ThemeConfiguration,
  type ThemePresetId,
} from '@ferqora/sdk';
import { safeImageUrl, safeInternalPath } from '../../lib/safeText';

export interface ResolvedThemeTokens {
  readonly preset: ThemePresetId;
  readonly layout: {
    readonly headerStyle: 'minimal' | 'editorial' | 'compact' | 'organic';
    readonly heroStyle: 'split' | 'lookbook' | 'dark-bento' | 'framed';
    readonly cardAspect: '4/5' | '3/4' | '1/1';
  };
  readonly colors: {
    readonly bgCanvas: string;
    readonly bgSurface: string;
    readonly bgSurfaceMuted: string;
    readonly borderSubtle: string;
    readonly textPrimary: string;
    readonly textSecondary: string;
    readonly brandPrimary: string;
    readonly brandPrimaryHover: string;
    readonly textOnBrand: string;
    readonly accentWarm: string;
  };
  readonly typography: {
    readonly headingFont: string;
    readonly bodyFont: string;
    readonly monoFont: string;
  };
  readonly radii: {
    readonly card: string;
    readonly button: string;
    readonly input: string;
  };
  readonly announcement: {
    readonly enabled: boolean;
    readonly text: string;
  };
  readonly hero: {
    readonly eyebrow: string;
    readonly heading: string;
    readonly subheading: string;
    readonly ctaLabel: string;
    readonly ctaHref: string;
    readonly secondaryCtaLabel: string;
    readonly secondaryCtaHref: string;
    readonly imageUrl: string | null;
  };
  readonly editorial: {
    readonly eyebrow: string;
    readonly heading: string;
    readonly body: string;
    readonly ctaLabel: string;
    readonly ctaHref: string;
    readonly imageUrl: string | null;
  };
  readonly richText: {
    readonly heading: string;
    readonly body: string;
  };
  readonly footer: {
    readonly tagline: string;
    readonly copyright: string;
  };
  readonly components: {
    readonly quickAdd: boolean;
    readonly freeShippingThresholdMinor: number;
  };
  readonly brandName: string;
  readonly isSystemDefault: boolean;
  readonly themeId: string;
  readonly themeVersion: string;
  readonly revision: number;
}

const DAWN_SPEC = getThemePreset('dawn');

export function resolvePresetTokens(
  presetId: ThemePresetId,
  brandNameOverride?: string
): ResolvedThemeTokens {
  const spec = getThemePreset(presetId);
  return {
    preset: spec.presetId,
    layout: {
      headerStyle: spec.layout.header_style,
      heroStyle: spec.layout.hero_style,
      cardAspect: spec.layout.card_aspect,
    },
    colors: {
      bgCanvas: spec.tokens.colors.bg_canvas,
      bgSurface: spec.tokens.colors.bg_surface,
      bgSurfaceMuted: spec.tokens.colors.bg_surface_muted,
      borderSubtle: spec.tokens.colors.border_subtle,
      textPrimary: spec.tokens.colors.text_primary,
      textSecondary: spec.tokens.colors.text_secondary,
      brandPrimary: spec.tokens.colors.brand_primary,
      brandPrimaryHover: spec.tokens.colors.brand_primary_hover,
      textOnBrand: spec.tokens.colors.text_on_brand,
      accentWarm: spec.tokens.colors.accent_warm,
    },
    typography: {
      headingFont: spec.tokens.typography.heading_font,
      bodyFont: spec.tokens.typography.body_font,
      monoFont: spec.tokens.typography.mono_font,
    },
    radii: {
      card: spec.tokens.radii.card,
      button: spec.tokens.radii.button,
      input: spec.tokens.radii.input,
    },
    announcement: {
      enabled: spec.sections.announcement_bar.enabled,
      text: spec.sections.announcement_bar.text,
    },
    hero: {
      eyebrow: spec.sections.hero.eyebrow,
      heading: spec.sections.hero.heading,
      subheading: spec.sections.hero.subheading,
      ctaLabel: spec.sections.hero.cta_label,
      ctaHref: spec.sections.hero.cta_href,
      secondaryCtaLabel: spec.sections.hero.secondary_cta_label,
      secondaryCtaHref: spec.sections.hero.secondary_cta_href,
      imageUrl: safeImageUrl(spec.sections.hero.image_url),
    },
    editorial: {
      eyebrow: spec.sections.editorial_banner.eyebrow,
      heading: spec.sections.editorial_banner.heading,
      body: spec.sections.editorial_banner.body,
      ctaLabel: spec.sections.editorial_banner.cta_label,
      ctaHref: spec.sections.editorial_banner.cta_href,
      imageUrl: safeImageUrl(spec.sections.editorial_banner.image_url),
    },
    richText: {
      heading: spec.sections.rich_text.heading,
      body: spec.sections.rich_text.body,
    },
    footer: {
      tagline: spec.sections.footer_links.tagline,
      copyright: brandNameOverride || spec.sections.footer_links.copyright,
    },
    components: {
      quickAdd: spec.components.quick_add,
      freeShippingThresholdMinor: spec.components.free_shipping_threshold_minor,
    },
    brandName: brandNameOverride || 'FERQORA',
    isSystemDefault: spec.isDefault,
    themeId: spec.themeId,
    themeVersion: spec.themeVersion,
    revision: 0,
  };
}

export const SYSTEM_DEFAULT_THEME: ResolvedThemeTokens = {
  ...resolvePresetTokens('dawn', 'FERQORA'),
  themeId: 'ferqora-default',
  themeVersion: DAWN_SPEC.themeVersion,
  isSystemDefault: true,
};

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const SAFE_FONT_RE = /^[a-zA-Z0-9 ,'"_-]{1,120}$/;
const SAFE_RADIUS_RE = /^(\d{1,3}(px|rem)|9999px|0)$/;
const FORBIDDEN_SUBSTRINGS = ['<', '>', 'javascript:', 'expression(', 'url(', 'var(', ';', '{', '}'];

function asRecord(val: unknown): Record<string, unknown> {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return {};
}

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

export function sanitizeFontStack(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed || !SAFE_FONT_RE.test(trimmed)) return fallback;
  if (FORBIDDEN_SUBSTRINGS.some((bad) => lower.includes(bad))) return fallback;
  return trimmed;
}

export function sanitizeRadius(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return SAFE_RADIUS_RE.test(trimmed) ? trimmed : fallback;
}

export function sanitizeThemeText(raw: unknown, fallback: string, maxLen = 220): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed || trimmed.length > maxLen) return fallback;
  if (FORBIDDEN_SUBSTRINGS.some((bad) => lower.includes(bad))) return fallback;
  return trimmed;
}

function detectPresetId(theme: ThemeConfiguration): ThemePresetId {
  const layout = asRecord(theme.layout);
  const rawPreset = typeof layout['preset'] === 'string' ? layout['preset'].trim().toLowerCase() : '';
  if (isThemePresetId(rawPreset)) return rawPreset;
  const idLower = (theme.theme_id ?? '').trim().toLowerCase();
  if (idLower === 'ferqora-atelier') return 'atelier';
  if (idLower === 'ferqora-pulse') return 'pulse';
  if (idLower === 'ferqora-botanica') return 'botanica';
  return 'dawn';
}

/**
 * Strictly validates and maps a live `ThemeConfiguration` payload from `GET /api/v1/storefront/theme`
 * into allowlisted design tokens and declarative section content. Never evaluates scripts or raw CSS.
 */
export function resolveSafeTheme(
  theme: ThemeConfiguration | null | undefined,
  fallbackBrandName = SYSTEM_DEFAULT_THEME.brandName
): ResolvedThemeTokens {
  if (!theme) {
    return { ...SYSTEM_DEFAULT_THEME, brandName: fallbackBrandName };
  }

  const presetId = detectPresetId(theme);
  const base = resolvePresetTokens(presetId, fallbackBrandName);

  const tokens = asRecord(theme.tokens);
  const colors = asRecord(tokens['colors']);
  const typography = asRecord(tokens['typography']);
  const radii = asRecord(tokens['radii']);
  const sections = asRecord(theme.sections);
  const layout = asRecord(theme.layout);
  const components = asRecord(theme.components);
  const heroSec = asRecord(sections['hero']);
  const announceSec = asRecord(sections['announcement_bar']);
  const editorialSec = asRecord(sections['editorial_banner']);
  const richTextSec = asRecord(sections['rich_text']);
  const footerSec = asRecord(sections['footer_links'] ?? sections['footer']);

  const brandPrimary = sanitizeHexColor(
    colors['brand_primary'] ?? colors['primary'] ?? colors['accent'],
    base.colors.brandPrimary
  );

  const heroAsset = (theme.assets ?? []).find(
    (a) => a.asset_key === 'hero' || a.asset_key === 'hero_banner'
  );

  const announceEnabled =
    typeof announceSec['enabled'] === 'boolean'
      ? announceSec['enabled']
      : base.announcement.enabled;

  const rawCardAspect = layout['card_aspect'];
  const cardAspect: '4/5' | '3/4' | '1/1' =
    rawCardAspect === '3/4' || rawCardAspect === '1/1' || rawCardAspect === '4/5'
      ? rawCardAspect
      : base.layout.cardAspect;

  const rawThreshold = components['free_shipping_threshold_minor'];
  const freeShippingThresholdMinor =
    typeof rawThreshold === 'number' && Number.isFinite(rawThreshold) && rawThreshold >= 0
      ? Math.round(rawThreshold)
      : base.components.freeShippingThresholdMinor;

  const quickAdd =
    typeof components['quick_add'] === 'boolean'
      ? components['quick_add']
      : base.components.quickAdd;

  const explicitHeroImage =
    typeof heroSec['image_url'] === 'string'
      ? safeImageUrl(heroSec['image_url'])
      : heroAsset?.url
        ? safeImageUrl(heroAsset.url)
        : theme.is_system_default
          ? base.hero.imageUrl
          : null;

  return {
    preset: presetId,
    layout: {
      headerStyle: base.layout.headerStyle,
      heroStyle: base.layout.heroStyle,
      cardAspect,
    },
    colors: {
      bgCanvas: sanitizeHexColor(colors['bg_canvas'] ?? colors['background'], base.colors.bgCanvas),
      bgSurface: sanitizeHexColor(colors['bg_surface'] ?? colors['surface'], base.colors.bgSurface),
      bgSurfaceMuted: sanitizeHexColor(
        colors['bg_surface_muted'] ?? colors['surface_muted'],
        base.colors.bgSurfaceMuted
      ),
      borderSubtle: sanitizeHexColor(
        colors['border_subtle'] ?? colors['border'],
        base.colors.borderSubtle
      ),
      textPrimary: sanitizeHexColor(
        colors['text_primary'] ?? colors['foreground'],
        base.colors.textPrimary
      ),
      textSecondary: sanitizeHexColor(
        colors['text_secondary'] ?? colors['muted_foreground'],
        base.colors.textSecondary
      ),
      brandPrimary,
      brandPrimaryHover: sanitizeHexColor(
        colors['brand_primary_hover'] ?? colors['primary_hover'],
        brandPrimary === base.colors.brandPrimary ? base.colors.brandPrimaryHover : brandPrimary
      ),
      textOnBrand: sanitizeHexColor(
        colors['text_on_brand'] ?? colors['on_primary'],
        base.colors.textOnBrand
      ),
      accentWarm: sanitizeHexColor(colors['accent_warm'], base.colors.accentWarm),
    },
    typography: {
      headingFont: sanitizeFontStack(
        typography['heading_font'] ?? typography['font_display'],
        base.typography.headingFont
      ),
      bodyFont: sanitizeFontStack(
        typography['body_font'] ?? typography['font_sans'],
        base.typography.bodyFont
      ),
      monoFont: sanitizeFontStack(
        typography['mono_font'] ?? typography['font_mono'],
        base.typography.monoFont
      ),
    },
    radii: {
      card: sanitizeRadius(radii['card'] ?? radii['lg'], base.radii.card),
      button: sanitizeRadius(radii['button'] ?? radii['md'], base.radii.button),
      input: sanitizeRadius(radii['input'] ?? radii['md'], base.radii.input),
    },
    announcement: {
      enabled: announceEnabled,
      text: sanitizeThemeText(
        announceSec['text'] ?? announceSec['message'],
        base.announcement.text,
        180
      ),
    },
    hero: {
      eyebrow: sanitizeThemeText(heroSec['eyebrow'], base.hero.eyebrow, 80),
      heading: sanitizeThemeText(heroSec['heading'] ?? heroSec['title'], base.hero.heading, 160),
      subheading: sanitizeThemeText(
        heroSec['subheading'] ?? heroSec['subtitle'] ?? heroSec['description'],
        base.hero.subheading,
        260
      ),
      ctaLabel: sanitizeThemeText(heroSec['cta_label'], base.hero.ctaLabel, 48),
      ctaHref: safeInternalPath(
        typeof heroSec['cta_href'] === 'string' ? heroSec['cta_href'] : null,
        base.hero.ctaHref
      ),
      secondaryCtaLabel: sanitizeThemeText(
        heroSec['secondary_cta_label'],
        base.hero.secondaryCtaLabel,
        48
      ),
      secondaryCtaHref: safeInternalPath(
        typeof heroSec['secondary_cta_href'] === 'string' ? heroSec['secondary_cta_href'] : null,
        base.hero.secondaryCtaHref
      ),
      imageUrl: explicitHeroImage,
    },
    editorial: {
      eyebrow: sanitizeThemeText(editorialSec['eyebrow'], base.editorial.eyebrow, 80),
      heading: sanitizeThemeText(editorialSec['heading'], base.editorial.heading, 140),
      body: sanitizeThemeText(editorialSec['body'], base.editorial.body, 320),
      ctaLabel: sanitizeThemeText(editorialSec['cta_label'], base.editorial.ctaLabel, 48),
      ctaHref: safeInternalPath(
        typeof editorialSec['cta_href'] === 'string' ? editorialSec['cta_href'] : null,
        base.editorial.ctaHref
      ),
      imageUrl: safeImageUrl(
        typeof editorialSec['image_url'] === 'string'
          ? editorialSec['image_url']
          : base.editorial.imageUrl
      ),
    },
    richText: {
      heading: sanitizeThemeText(richTextSec['heading'], base.richText.heading, 120),
      body: sanitizeThemeText(richTextSec['body'], base.richText.body, 320),
    },
    footer: {
      tagline: sanitizeThemeText(footerSec['tagline'], base.footer.tagline, 200),
      copyright: sanitizeThemeText(footerSec['copyright'], fallbackBrandName, 100),
    },
    components: {
      quickAdd,
      freeShippingThresholdMinor,
    },
    brandName: sanitizeThemeText(theme.name, fallbackBrandName, 80),
    isSystemDefault: Boolean(theme.is_system_default),
    themeId: theme.theme_id || base.themeId,
    themeVersion: theme.theme_version || base.themeVersion,
    revision: theme.revision ?? 0,
  };
}

export function applyThemeCssVariables(tokens: ResolvedThemeTokens, target?: HTMLElement): void {
  const root = target ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!root) return;
  root.setAttribute('data-theme-preset', tokens.preset);
  root.style.setProperty('--sf-bg-canvas', tokens.colors.bgCanvas);
  root.style.setProperty('--sf-bg-surface', tokens.colors.bgSurface);
  root.style.setProperty('--sf-bg-surface-muted', tokens.colors.bgSurfaceMuted);
  root.style.setProperty('--sf-border-subtle', tokens.colors.borderSubtle);
  root.style.setProperty('--sf-text-primary', tokens.colors.textPrimary);
  root.style.setProperty('--sf-text-secondary', tokens.colors.textSecondary);
  root.style.setProperty('--sf-brand-primary', tokens.colors.brandPrimary);
  root.style.setProperty('--sf-brand-primary-hover', tokens.colors.brandPrimaryHover);
  root.style.setProperty('--sf-text-on-brand', tokens.colors.textOnBrand);
  root.style.setProperty('--sf-accent-warm', tokens.colors.accentWarm);
  root.style.setProperty('--sf-font-heading', tokens.typography.headingFont);
  root.style.setProperty('--sf-font-body', tokens.typography.bodyFont);
  root.style.setProperty('--sf-font-mono', tokens.typography.monoFont);
  root.style.setProperty('--sf-radius-card', tokens.radii.card);
  root.style.setProperty('--sf-radius-button', tokens.radii.button);
  root.style.setProperty('--sf-radius-input', tokens.radii.input);
  root.style.setProperty('--sf-card-aspect', tokens.layout.cardAspect);
}
