import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  Eye,
  Globe,
  History,
  Layers,
  Monitor,
  Palette,
  RefreshCw,
  Save,
  Smartphone,
  Sparkles,
  Tablet,
  Undo2,
} from 'lucide-react';
import {
  buildThemeDraftPayloadFromPreset,
  DEFAULT_HOME_LAYOUT_SECTIONS,
  getThemePreset,
  STOREFRONT_THEME_PRESETS,
  type AdminThemesListResponse,
  type StorefrontThemePresetSpec,
  type ThemeLayoutRevisionView,
  type ThemePresetId,
} from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/ToastContext';
import { extractApiError, type FormattedApiError } from '../../lib/sdk';
import { hasPermission } from '../../lib/permissions';
import {
  Badge,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  ResponsiveTable,
  StatusBadge,
} from '../../components/ui';

interface EditableSection {
  readonly id: string;
  readonly type: string;
  readonly label: string;
  readonly enabled: boolean;
}

const MiniThemeBrowser: React.FC<{
  preset: StorefrontThemePresetSpec;
  storeBrandName?: string;
  headline?: string;
  ctaLabel?: string;
  brandColorOverride?: string;
  announcementEnabled?: boolean;
  announcementText?: string;
  sections?: readonly EditableSection[];
  compact?: boolean;
}> = ({
  preset,
  storeBrandName = 'STORE',
  headline,
  ctaLabel,
  brandColorOverride,
  announcementEnabled = true,
  announcementText,
  sections,
  compact = false,
}) => {
  const c = preset.tokens.colors;
  const brand = brandColorOverride || c.brand_primary;
  const isPulse = preset.presetId === 'pulse';
  const heroBg = isPulse ? '#0B1220' : c.bg_surface_muted;
  const heroInk = isPulse ? '#FFFFFF' : c.text_primary;
  const heroSub = isPulse ? '#CBD5E1' : c.text_secondary;
  const activeSections = sections
    ? sections.filter((s) => s.enabled)
    : DEFAULT_HOME_LAYOUT_SECTIONS;

  return (
    <div
      className="theme-mini-browser"
      style={{
        background: c.bg_canvas,
        color: c.text_primary,
        fontFamily: preset.tokens.typography.body_font,
        minHeight: compact ? 156 : 360,
        padding: compact ? 10 : 16,
      }}
    >
      {announcementEnabled && (
        <div
          style={{
            background: isPulse ? brand : c.text_primary,
            color: '#FFFFFF',
            fontSize: compact ? 8 : 10,
            textAlign: 'center',
            padding: compact ? '3px 6px' : '5px 10px',
            borderRadius: 4,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {announcementText || preset.sections.announcement_bar.text}
        </div>
      )}

      <div
        className="theme-mini-chrome"
        style={{
          background: c.bg_surface,
          borderColor: c.border_subtle,
          color: c.text_primary,
        }}
      >
        <strong
          style={{
            fontFamily: preset.tokens.typography.heading_font,
            letterSpacing: preset.presetId === 'atelier' ? '0.08em' : '-0.02em',
            textTransform: preset.presetId === 'atelier' ? 'uppercase' : 'none',
          }}
        >
          {storeBrandName}
        </strong>
        <div style={{ display: 'flex', gap: 8, color: c.text_secondary }}>
          <span>Shop</span>
          <span>Collections</span>
          <span>Cart (2)</span>
        </div>
      </div>

      {activeSections.some((s) => s.type === 'hero') && (
        <div
          className="theme-mini-hero"
          style={{
            background: heroBg,
            color: heroInk,
            border: `1px solid ${isPulse ? '#1E293B' : c.border_subtle}`,
            borderRadius: preset.tokens.radii.card,
            padding: compact ? 10 : 18,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 4 : 8 }}>
            <span
              style={{
                fontSize: compact ? 7 : 9,
                fontWeight: 700,
                letterSpacing: '0.08em',
                color: isPulse ? '#93C5FD' : c.accent_warm,
              }}
            >
              {preset.sections.hero.eyebrow}
            </span>
            <div
              style={{
                fontFamily: preset.tokens.typography.heading_font,
                fontSize: compact ? 11.5 : 17,
                fontWeight: 700,
                lineHeight: 1.18,
              }}
            >
              {headline || preset.sections.hero.heading}
            </div>
            {!compact && (
              <div style={{ fontSize: 11, color: heroSub, lineHeight: 1.4 }}>
                {preset.sections.hero.subheading}
              </div>
            )}
            <div style={{ marginTop: 2 }}>
              <span
                style={{
                  display: 'inline-block',
                  background: brand,
                  color: c.text_on_brand,
                  fontSize: compact ? 8 : 10.5,
                  fontWeight: 600,
                  padding: compact ? '3px 8px' : '6px 12px',
                  borderRadius: preset.tokens.radii.button,
                }}
              >
                {ctaLabel || preset.sections.hero.cta_label}
              </span>
            </div>
          </div>

          <div
            style={{
              height: compact ? 74 : 138,
              borderRadius: preset.tokens.radii.card,
              background: isPulse
                ? 'linear-gradient(135deg, #1E293B 0%, #1D4ED8 100%)'
                : `linear-gradient(135deg, ${c.bg_surface} 0%, ${c.border_subtle} 100%)`,
              border: `1px solid ${isPulse ? '#334155' : c.border_subtle}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: compact ? 9 : 11,
              fontWeight: 600,
              color: isPulse ? '#E2E8F0' : c.text_secondary,
            }}
          >
            {preset.shortName} Hero
          </div>
        </div>
      )}

      {!compact && activeSections.some((s) => s.type === 'featured_products' || s.type === 'category_grid') && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 8,
            marginTop: 4,
          }}
        >
          {['Studio Headphones', 'Kyoto Carafe', 'Desk Lamp', 'Hinoki Candle'].map((title, idx) => (
            <div
              key={title}
              style={{
                background: c.bg_surface,
                border: `1px solid ${c.border_subtle}`,
                borderRadius: preset.tokens.radii.card,
                padding: 6,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div
                style={{
                  height: preset.layout.card_aspect === '1/1' ? 46 : 56,
                  borderRadius: 4,
                  background: c.bg_surface_muted,
                }}
              />
              <div style={{ fontSize: 9.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {title}
              </div>
              <div style={{ fontSize: 9, color: c.text_secondary, fontFamily: preset.tokens.typography.mono_font }}>
                ${[249, 88, 165, 42][idx]}.00
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const ThemesPage: React.FC = () => {
  const { client, user } = useAuth();
  const { pushToast } = useToast();
  const canWrite = hasPermission(user?.permissions, 'themes.write');

  const [data, setData] = useState<AdminThemesListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const [error, setError] = useState<FormattedApiError | null>(null);

  // Visual Customizer state
  const [customizerTab, setCustomizerTab] = useState<'tokens' | 'sections'>('tokens');
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [selectedPresetId, setSelectedPresetId] = useState<ThemePresetId>('dawn');
  const [themeSlug, setThemeSlug] = useState('ferqora-dawn');
  const [themeName, setThemeName] = useState('Dawn — Minimalist Commerce');
  const [themeVersion, setThemeVersion] = useState('2.0.0');
  const [brandColor, setBrandColor] = useState('#121212');
  const [announcementEnabled, setAnnouncementEnabled] = useState(true);
  const [announcementText, setAnnouncementText] = useState(
    STOREFRONT_THEME_PRESETS[0].sections.announcement_bar.text
  );
  const [heroHeadline, setHeroHeadline] = useState(STOREFRONT_THEME_PRESETS[0].sections.hero.heading);
  const [heroSubheading, setHeroSubheading] = useState(
    STOREFRONT_THEME_PRESETS[0].sections.hero.subheading
  );
  const [heroCta, setHeroCta] = useState(STOREFRONT_THEME_PRESETS[0].sections.hero.cta_label);

  // Wave 2 Visual Layout Section Editor state
  const [sections, setSections] = useState<EditableSection[]>([...DEFAULT_HOME_LAYOUT_SECTIONS]);
  const [revisions, setRevisions] = useState<readonly ThemeLayoutRevisionView[]>([]);
  const [layoutVersion, setLayoutVersion] = useState<number>(0);
  const [savingLayout, setSavingLayout] = useState(false);

  const selectedPreset = useMemo(() => getThemePreset(selectedPresetId), [selectedPresetId]);
  const storefrontBaseUrl = (import.meta.env.VITE_STOREFRONT_URL as string | undefined) ?? '/';

  const loadPresetIntoEditor = useCallback((preset: StorefrontThemePresetSpec) => {
    setSelectedPresetId(preset.presetId);
    setThemeSlug(preset.themeId);
    setThemeName(preset.name);
    setThemeVersion(preset.themeVersion);
    setBrandColor(preset.tokens.colors.brand_primary);
    setAnnouncementEnabled(preset.sections.announcement_bar.enabled);
    setAnnouncementText(preset.sections.announcement_bar.text);
    setHeroHeadline(preset.sections.hero.heading);
    setHeroSubheading(preset.sections.hero.subheading);
    setHeroCta(preset.sections.hero.cta_label);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await client.adminListThemes({ limit: 25 });
      setData(res);

      // Sync Wave 2 Home page section layout non-blockingly
      if (typeof client.adminGetThemeLayout === 'function') {
        try {
          const [layout, revs] = await Promise.all([
            client.adminGetThemeLayout('home'),
            client.adminListThemeLayoutRevisions('home'),
          ]);
          setLayoutVersion(layout.published_version);
          setRevisions(revs.items);
          if (Array.isArray(layout.draft_sections) && layout.draft_sections.length > 0) {
            const parsed: EditableSection[] = layout.draft_sections.map(
              (raw: Record<string, unknown>, idx: number) => {
              const type = typeof raw.type === 'string' ? raw.type : 'rich_text';
              const def = DEFAULT_HOME_LAYOUT_SECTIONS.find((d) => d.type === type);
              return {
                id: typeof raw.id === 'string' ? raw.id : `sec-${idx}`,
                type,
                label:
                  typeof raw.label === 'string'
                    ? raw.label
                    : def?.label ?? type.replace(/_/g, ' '),
                enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
              };
            });
            setSections(parsed);
          }
        } catch {
          // Optional Wave 2 layout endpoint fallback to default section ordering
        }
      }
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const activePreset = useMemo(() => {
    const active = data?.active_storefront_theme;
    const layoutObj = (active?.layout ?? {}) as Record<string, unknown>;
    const presetHint =
      typeof layoutObj.preset === 'string' ? layoutObj.preset : active?.theme_id ?? 'dawn';
    return getThemePreset(presetHint);
  }, [data]);

  const onActivatePreset = async (preset: StorefrontThemePresetSpec) => {
    setActivatingId(preset.presetId);
    setError(null);
    try {
      const payload = buildThemeDraftPayloadFromPreset(preset);
      const saved = await client.adminUpsertThemeDraft(payload);
      const id =
        typeof saved.id === 'string'
          ? saved.id
          : (await client.adminListThemes({ limit: 25 })).items.find(
              (item) => item.theme_id === preset.themeId
            )?.id;
      if (id) {
        await client.adminPublishTheme(id);
      }
      loadPresetIntoEditor(preset);
      pushToast(`Theme "${preset.shortName}" is now live on your storefront.`, 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setActivatingId(null);
    }
  };

  const onSaveDraft = async (e: React.FormEvent, publishImmediately = false) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const base = buildThemeDraftPayloadFromPreset(selectedPreset, {
        brandPrimary: brandColor.trim(),
        heroHeading: heroHeadline.trim(),
        heroSubheading: heroSubheading.trim(),
        heroCtaLabel: heroCta.trim(),
        announcementText: announcementText.trim(),
        announcementEnabled,
      });

      const saved = await client.adminUpsertThemeDraft({
        ...base,
        theme_id: themeSlug.trim(),
        name: themeName.trim(),
        theme_version: themeVersion.trim(),
      });

      if (publishImmediately) {
        const id =
          typeof saved.id === 'string'
            ? saved.id
            : (await client.adminListThemes({ limit: 25 })).items.find(
                (item) => item.theme_id === themeSlug.trim()
              )?.id;
        if (id) {
          await client.adminPublishTheme(id);
        }
        pushToast(`Theme "${themeName.trim()}" saved and published live.`, 'success');
      } else {
        pushToast('Theme draft validated and saved.', 'success');
      }
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    setSections((prev) => {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const toggleSection = (index: number) => {
    setSections((prev) =>
      prev.map((s, idx) => (idx === index ? { ...s, enabled: !s.enabled } : s))
    );
  };

  const onSaveAndPublishLayout = async (publish: boolean) => {
    setSavingLayout(true);
    setError(null);
    try {
      const payload = sections.map((s) => ({
        id: s.id,
        type: s.type,
        label: s.label,
        enabled: s.enabled,
      }));
      await client.adminSaveThemeLayoutDraft('home', payload);
      if (publish) {
        await client.adminPublishThemeLayout('home');
        pushToast('Home page section layout published live.', 'success');
      } else {
        pushToast('Home page section draft saved.', 'success');
      }
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSavingLayout(false);
    }
  };

  const onRollbackLayout = async (version: number) => {
    setSavingLayout(true);
    setError(null);
    try {
      await client.adminRollbackThemeLayout('home', version);
      pushToast(`Rolled back home layout to revision v${version}.`, 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSavingLayout(false);
    }
  };

  const previewWidth =
    previewViewport === 'mobile' ? 375 : previewViewport === 'tablet' ? 680 : 980;

  return (
    <div className="stack-lg" data-testid="admin-themes-page">
      <PageHeader
        title="Online Store & Themes"
        subtitle="Switch between 4 curated production-grade storefront presets, customize design tokens & page sections, and publish safely with ETag versioning."
        actions={
          <div className="row">
            <a
              href={storefrontBaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-sm"
            >
              <ExternalLink size={14} aria-hidden="true" />
              View Live Store
            </a>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              <RefreshCw size={14} aria-hidden="true" />
              Refresh
            </button>
          </div>
        }
      />

      <ErrorBanner error={error} onRetry={() => void load()} />

      {loading && !data ? (
        <LoadingSkeleton rows={6} />
      ) : data ? (
        <>
          {/* Current Live Theme Hero Card */}
          <section className="card theme-hero-card" aria-label="Active storefront theme">
            <div style={{ borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border-subtle)' }}>
              <MiniThemeBrowser preset={activePreset} storeBrandName={user?.store_name} compact />
            </div>

            <div className="stack-md">
              <div className="row-between">
                <div className="row" style={{ gap: 8 }}>
                  <Badge variant="success" dot>
                    Current Live Theme
                  </Badge>
                  <Badge variant="neutral">
                    {data.active_storefront_theme.is_system_default
                      ? 'System Default (Dawn)'
                      : `Custom Published · r${data.active_storefront_theme.revision}`}
                  </Badge>
                </div>
                <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                  ETag {data.active_storefront_theme.etag.slice(0, 16)}...
                </span>
              </div>

              <div>
                <h2 style={{ fontSize: '1.18rem', fontWeight: 700 }}>
                  {data.active_storefront_theme.name}
                </h2>
                <p style={{ color: 'var(--text-secondary)', marginTop: 4, fontSize: '0.84rem' }}>
                  Resolved cleanly via <code className="mono">GET /api/v1/storefront/theme</code> with
                  strict declarative token validation and zero arbitrary script execution.
                </p>
              </div>

              <div className="row" style={{ gap: 16, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                <span>
                  ID: <strong className="mono">{data.active_storefront_theme.theme_id}</strong>
                </span>
                <span>
                  Version: <strong className="mono">v{data.active_storefront_theme.theme_version}</strong>
                </span>
                <span>
                  Home Layout: <strong className="mono">v{layoutVersion}</strong>
                </span>
              </div>

              <div className="row">
                {canWrite && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      loadPresetIntoEditor(activePreset);
                      document.getElementById('visual-theme-customizer')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                  >
                    <Palette size={14} aria-hidden="true" />
                    Customize Current Theme
                  </button>
                )}
                <a
                  href={`${storefrontBaseUrl}?preview_theme=${activePreset.presetId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                >
                  <Eye size={14} aria-hidden="true" />
                  Preview Storefront
                </a>
              </div>
            </div>
          </section>

          {/* 4 Curated Theme Presets Library */}
          <section className="stack-md" aria-label="Curated storefront theme library">
            <div className="row-between">
              <div>
                <h2 style={{ fontSize: '1.06rem', fontWeight: 700 }}>
                  Theme Library — 1 Default + 3 Selectable Storefront Options
                </h2>
                <p className="field-hint">
                  Pick a production-ready preset to switch typography, palette, card framing, and hero composition in one click.
                </p>
              </div>
              <Badge variant="neutral">4 Production Themes</Badge>
            </div>

            <div className="theme-preset-grid" data-testid="theme-presets-grid">
              {STOREFRONT_THEME_PRESETS.map((preset) => {
                const isLive =
                  activePreset.presetId === preset.presetId ||
                  data.active_storefront_theme.theme_id === preset.themeId;
                const isBusy = activatingId === preset.presetId;

                return (
                  <article
                    key={preset.presetId}
                    className={`theme-preset-card ${isLive ? 'is-live' : ''}`}
                    data-testid={`theme-preset-card-${preset.presetId}`}
                  >
                    <MiniThemeBrowser preset={preset} storeBrandName={user?.store_name} compact />

                    <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
                      <div className="row-between">
                        <div>
                          <div className="row" style={{ gap: 6 }}>
                            <strong style={{ fontSize: '0.94rem' }}>{preset.name}</strong>
                            <Badge variant={preset.isDefault ? 'success' : 'neutral'}>
                              {preset.badge}
                            </Badge>
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                            {preset.category}
                          </div>
                        </div>

                        <div className="theme-swatch-row" aria-label={`${preset.shortName} palette swatches`}>
                          {preset.swatches.map((hex) => (
                            <span
                              key={hex}
                              className="theme-swatch-dot"
                              style={{ background: hex }}
                              title={hex}
                            />
                          ))}
                        </div>
                      </div>

                      <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                        {preset.description}
                      </p>

                      <div className="row-between" style={{ marginTop: 'auto', paddingTop: 6 }}>
                        <div className="row">
                          <a
                            href={`${storefrontBaseUrl}?preview_theme=${preset.presetId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary btn-sm"
                          >
                            <Eye size={13} aria-hidden="true" />
                            Preview
                          </a>
                          {canWrite && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => {
                                loadPresetIntoEditor(preset);
                                document
                                  .getElementById('visual-theme-customizer')
                                  ?.scrollIntoView({ behavior: 'smooth' });
                              }}
                            >
                              Customize
                            </button>
                          )}
                        </div>

                        {canWrite && (
                          <button
                            type="button"
                            className={`btn btn-sm ${isLive ? 'btn-secondary' : 'btn-primary'}`}
                            disabled={isBusy}
                            data-testid={`activate-theme-${preset.presetId}`}
                            onClick={() => void onActivatePreset(preset)}
                          >
                            {isLive ? (
                              <>
                                <Check size={13} aria-hidden="true" />
                                Active (Re-sync)
                              </>
                            ) : isBusy ? (
                              'Publishing...'
                            ) : (
                              <>
                                <Sparkles size={13} aria-hidden="true" />
                                Publish {preset.shortName}
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Split-Pane Visual Theme Customizer */}
          {canWrite && (
            <section id="visual-theme-customizer" className="stack-md" aria-label="Visual theme customizer">
              <div className="row-between">
                <div>
                  <h2 style={{ fontSize: '1.06rem', fontWeight: 700 }}>Visual Theme Customizer</h2>
                  <p className="field-hint">
                    Fine-tune brand colors, hero copy, announcement bar, and Online Store 2.0 page section order with live responsive preview.
                  </p>
                </div>
                <div className="segmented-control" role="group" aria-label="Preview viewport size">
                  <button
                    type="button"
                    className={`segmented-btn ${previewViewport === 'desktop' ? 'active' : ''}`}
                    onClick={() => setPreviewViewport('desktop')}
                  >
                    <Monitor size={13} aria-hidden="true" /> Desktop
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${previewViewport === 'tablet' ? 'active' : ''}`}
                    onClick={() => setPreviewViewport('tablet')}
                  >
                    <Tablet size={13} aria-hidden="true" /> Tablet
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${previewViewport === 'mobile' ? 'active' : ''}`}
                    onClick={() => setPreviewViewport('mobile')}
                  >
                    <Smartphone size={13} aria-hidden="true" /> Mobile
                  </button>
                </div>
              </div>

              <div className="customizer-layout">
                <div className="card stack-md">
                  <div className="tabs" role="tablist" style={{ marginBottom: 4 }}>
                    <button
                      type="button"
                      role="tab"
                      className="tab-btn"
                      aria-selected={customizerTab === 'tokens'}
                      onClick={() => setCustomizerTab('tokens')}
                    >
                      <Palette size={14} aria-hidden="true" style={{ marginRight: 6, verticalAlign: -2 }} />
                      Theme Settings
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className="tab-btn"
                      aria-selected={customizerTab === 'sections'}
                      onClick={() => setCustomizerTab('sections')}
                    >
                      <Layers size={14} aria-hidden="true" style={{ marginRight: 6, verticalAlign: -2 }} />
                      Page Sections
                    </button>
                  </div>

                  {customizerTab === 'tokens' ? (
                    <form className="stack-md" onSubmit={(e) => void onSaveDraft(e, false)}>
                      <div className="field">
                        <label className="field-label" htmlFor="th-preset">
                          Base Design Preset
                        </label>
                        <select
                          id="th-preset"
                          className="select"
                          value={selectedPresetId}
                          onChange={(e) => loadPresetIntoEditor(getThemePreset(e.target.value))}
                        >
                          {STOREFRONT_THEME_PRESETS.map((p) => (
                            <option key={p.presetId} value={p.presetId}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="field">
                        <label className="field-label" htmlFor="th-id">
                          Theme Identifier
                        </label>
                        <input
                          id="th-id"
                          className="input mono"
                          value={themeSlug}
                          onChange={(e) => setThemeSlug(e.target.value)}
                          required
                        />
                      </div>

                      <div className="grid-2">
                        <div className="field">
                          <label className="field-label" htmlFor="th-name">
                            Theme Name
                          </label>
                          <input
                            id="th-name"
                            className="input"
                            value={themeName}
                            onChange={(e) => setThemeName(e.target.value)}
                            required
                          />
                        </div>
                        <div className="field">
                          <label className="field-label" htmlFor="th-ver">
                            SemVer
                          </label>
                          <input
                            id="th-ver"
                            className="input mono"
                            value={themeVersion}
                            onChange={(e) => setThemeVersion(e.target.value)}
                            required
                          />
                        </div>
                      </div>

                      <div className="field">
                        <label className="field-label" htmlFor="th-color">
                          Brand Primary Color (Hex)
                        </label>
                        <div className="row" style={{ flexWrap: 'nowrap' }}>
                          <input
                            type="color"
                            aria-label="Pick brand primary color"
                            value={/^#[0-9a-fA-F]{6}$/.test(brandColor) ? brandColor : '#121212'}
                            onChange={(e) => setBrandColor(e.target.value.toUpperCase())}
                            style={{ width: 40, height: 34, padding: 2, borderRadius: 8, border: '1px solid var(--border-strong)', cursor: 'pointer' }}
                          />
                          <input
                            id="th-color"
                            className="input mono"
                            value={brandColor}
                            onChange={(e) => setBrandColor(e.target.value)}
                            required
                          />
                        </div>
                      </div>

                      <div className="field">
                        <label className="row" style={{ gap: 8, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={announcementEnabled}
                            onChange={(e) => setAnnouncementEnabled(e.target.checked)}
                          />
                          <span className="field-label">Show Announcement Bar</span>
                        </label>
                        {announcementEnabled && (
                          <input
                            aria-label="Announcement bar message"
                            className="input"
                            value={announcementText}
                            onChange={(e) => setAnnouncementText(e.target.value)}
                          />
                        )}
                      </div>

                      <div className="field">
                        <label className="field-label" htmlFor="th-hero">
                          Hero Headline
                        </label>
                        <input
                          id="th-hero"
                          className="input"
                          value={heroHeadline}
                          onChange={(e) => setHeroHeadline(e.target.value)}
                          required
                        />
                      </div>

                      <div className="field">
                        <label className="field-label" htmlFor="th-sub">
                          Hero Subheading
                        </label>
                        <textarea
                          id="th-sub"
                          className="textarea"
                          style={{ minHeight: 68 }}
                          value={heroSubheading}
                          onChange={(e) => setHeroSubheading(e.target.value)}
                        />
                      </div>

                      <div className="field">
                        <label className="field-label" htmlFor="th-cta">
                          Hero CTA Label
                        </label>
                        <input
                          id="th-cta"
                          className="input"
                          value={heroCta}
                          onChange={(e) => setHeroCta(e.target.value)}
                          required
                        />
                      </div>

                      <div className="row" style={{ paddingTop: 4 }}>
                        <button type="submit" className="btn btn-secondary" style={{ flex: 1 }} disabled={saving}>
                          <Save size={14} aria-hidden="true" />
                          {saving ? 'Saving...' : 'Save Draft'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ flex: 1 }}
                          disabled={saving}
                          onClick={(e) => void onSaveDraft(e, true)}
                        >
                          <Globe size={14} aria-hidden="true" />
                          Save &amp; Publish
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="stack-md">
                      <p className="field-hint">
                        Reorder or toggle Online Store 2.0 sections for the <code className="mono">home</code> page layout.
                      </p>
                      <div className="stack-sm">
                        {sections.map((sec, idx) => (
                          <div key={sec.id} className="section-sortable-row">
                            <label className="row" style={{ gap: 8, cursor: 'pointer', flex: 1 }}>
                              <input
                                type="checkbox"
                                checked={sec.enabled}
                                onChange={() => toggleSection(idx)}
                              />
                              <div>
                                <div style={{ fontWeight: 600, fontSize: '0.82rem' }}>{sec.label}</div>
                                <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                                  {sec.type}
                                </div>
                              </div>
                            </label>
                            <div className="row" style={{ gap: 4 }}>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                aria-label={`Move ${sec.label} up`}
                                disabled={idx === 0}
                                onClick={() => moveSection(idx, -1)}
                              >
                                <ArrowUp size={13} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                aria-label={`Move ${sec.label} down`}
                                disabled={idx === sections.length - 1}
                                onClick={() => moveSection(idx, 1)}
                              >
                                <ArrowDown size={13} aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="row">
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ flex: 1 }}
                          disabled={savingLayout}
                          onClick={() => void onSaveAndPublishLayout(false)}
                        >
                          Save Layout Draft
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ flex: 1 }}
                          disabled={savingLayout}
                          onClick={() => void onSaveAndPublishLayout(true)}
                        >
                          Publish Sections
                        </button>
                      </div>

                      {revisions.length > 0 && (
                        <div className="stack-xs" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
                          <div className="row" style={{ gap: 6, fontWeight: 650, fontSize: '0.8rem' }}>
                            <History size={14} aria-hidden="true" />
                            <span>Published Layout Revisions</span>
                          </div>
                          {revisions.slice(0, 4).map((rev) => (
                            <div key={rev.id} className="row-between" style={{ fontSize: '0.78rem' }}>
                              <span className="mono">
                                v{rev.version} · {rev.sections.length} sections
                              </span>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                disabled={savingLayout}
                                onClick={() => void onRollbackLayout(rev.version)}
                              >
                                <Undo2 size={12} aria-hidden="true" />
                                Rollback
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Live Preview Stage */}
                <div className="customizer-preview-stage" aria-label="Live theme preview">
                  <div className="row-between">
                    <span style={{ fontSize: '0.78rem', fontWeight: 650, color: '#4A4A4A' }}>
                      Live Preview · {selectedPreset.name} ({previewViewport})
                    </span>
                    <Badge variant="neutral">Interactive Mockup</Badge>
                  </div>
                  <div className="customizer-preview-frame" style={{ maxWidth: previewWidth }}>
                    <MiniThemeBrowser
                      preset={selectedPreset}
                      headline={heroHeadline}
                      ctaLabel={heroCta}
                      brandColorOverride={brandColor}
                      announcementEnabled={announcementEnabled}
                      announcementText={announcementText}
                      sections={sections}
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Registered Theme Instances Table */}
          <section className="card card-flush" aria-label="Registered store theme records">
            <div className="card-header" style={{ padding: '14px 18px 0' }}>
              <h2 className="card-title">Registered Store Themes ({data.items.length})</h2>
            </div>
            <div style={{ padding: data.items.length === 0 ? 16 : '8px 0 0' }}>
              <ResponsiveTable
                rows={data.items}
                rowKey={(t) => t.id}
                emptyTitle="Using genuine FERQORA System Default Theme (Dawn)"
                emptyDescription="Click Publish on any preset card above or save a custom theme draft to register store-specific themes."
                columns={[
                  {
                    key: 'name',
                    header: 'Theme',
                    render: (t) => (
                      <div>
                        <strong>{t.name}</strong>
                        <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                          {t.theme_id} &bull; v{t.theme_version}
                        </div>
                      </div>
                    ),
                  },
                  { key: 'role', header: 'State', render: (t) => <StatusBadge status={t.role} /> },
                  { key: 'rev', header: 'Rev', render: (t) => <span className="num">r{t.revision}</span> },
                  {
                    key: 'act',
                    header: 'Action',
                    align: 'right',
                    render: (t) =>
                      canWrite ? (
                        t.role === 'live' ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={async () => {
                              try {
                                await client.adminUnpublishTheme(t.id);
                                pushToast('Theme unpublished; storefront restored to system default.', 'success');
                                await load();
                              } catch (err) {
                                setError(extractApiError(err));
                              }
                            }}
                          >
                            <Undo2 size={14} aria-hidden="true" />
                            Unpublish
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={async () => {
                              try {
                                await client.adminPublishTheme(t.id);
                                pushToast(`Theme "${t.name}" published live.`, 'success');
                                await load();
                              } catch (err) {
                                setError(extractApiError(err));
                              }
                            }}
                          >
                            <Globe size={14} aria-hidden="true" />
                            Publish Live
                          </button>
                        )
                      ) : null,
                  },
                ]}
              />
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
};
