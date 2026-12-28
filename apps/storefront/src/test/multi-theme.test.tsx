import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  buildThemeDraftPayloadFromPreset,
  STOREFRONT_THEME_PRESETS,
  type FerqoraClient,
  type ThemeConfiguration,
} from '@ferqora/sdk';
import {
  applyThemeCssVariables,
  resolvePresetTokens,
  resolveSafeTheme,
} from '../features/theme/themeTokens';
import { StorefrontProvider } from '../features/theme/ThemeContext';
import { I18nProvider } from '../features/i18n/I18nContext';
import { FxProvider } from '../features/fx/FxContext';
import { CartProvider } from '../features/cart/CartContext';
import { StorefrontRoutes } from '../App';

describe('FERQORA Storefront Multi-Theme Engine (4 Presets)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-theme-preset');
  });

  it('resolves all 4 theme presets with distinct palettes, radii, and card aspect ratios', () => {
    expect(STOREFRONT_THEME_PRESETS).toHaveLength(4);
    expect(STOREFRONT_THEME_PRESETS.filter((p) => p.isDefault)).toHaveLength(1);

    for (const preset of STOREFRONT_THEME_PRESETS) {
      const draft = buildThemeDraftPayloadFromPreset(preset);
      const serverPayload: ThemeConfiguration = {
        theme_id: draft.theme_id,
        name: draft.name,
        theme_version: draft.theme_version,
        compatibility_version: draft.compatibility_version,
        locale: draft.locale,
        revision: 1,
        etag: `etag-${preset.presetId}`,
        is_system_default: preset.isDefault,
        tokens: draft.config.tokens,
        sections: draft.config.sections,
        layout: draft.config.layout,
        navigation: draft.config.navigation,
        components: draft.config.components,
        assets: draft.config.assets,
        responsive: draft.config.responsive,
      };

      const resolved = resolveSafeTheme(serverPayload, 'KOVA Studio');
      expect(resolved.preset).toBe(preset.presetId);
      expect(resolved.colors.brandPrimary).toBe(preset.tokens.colors.brand_primary);
      expect(resolved.layout.cardAspect).toBe(preset.layout.card_aspect);

      const el = document.createElement('div');
      applyThemeCssVariables(resolved, el);
      expect(el.getAttribute('data-theme-preset')).toBe(preset.presetId);
      expect(el.style.getPropertyValue('--sf-brand-primary')).toBe(preset.tokens.colors.brand_primary);
    }

    const atelier = resolvePresetTokens('atelier');
    const pulse = resolvePresetTokens('pulse');
    const botanica = resolvePresetTokens('botanica');
    expect(atelier.radii.button).toBe('0px');
    expect(pulse.layout.cardAspect).toBe('1/1');
    expect(botanica.radii.button).toBe('9999px');
  });

  it('renders Section-Driven HomePage with editorial story and value guarantees', async () => {
    const fakeClient = {
      storefrontGetActiveThemeWithCache: async () => ({
        notModified: false as const,
        etag: 'etag-dawn',
        theme: {
          theme_id: 'ferqora-dawn',
          name: 'KOVA Studio & Goods',
          theme_version: '2.0.0',
          compatibility_version: '^1.0.0',
          locale: 'en-US',
          revision: 1,
          etag: 'etag-dawn',
          is_system_default: false,
          tokens: STOREFRONT_THEME_PRESETS[0].tokens,
          sections: STOREFRONT_THEME_PRESETS[0].sections,
          layout: STOREFRONT_THEME_PRESETS[0].layout,
          navigation: {},
          components: STOREFRONT_THEME_PRESETS[0].components,
          assets: [STOREFRONT_THEME_PRESETS[0].heroAsset],
          responsive: {},
        },
      }),
      listCategories: async () => ({
        items: [
          {
            id: 'cat-1',
            store_id: 'st-1',
            handle: 'workspace-audio',
            name: 'Workspace & Audio',
            description: 'Studio headphones & lighting',
            position: 0,
          },
        ],
        next_cursor: null,
        has_more: false,
      }),
      getStorefrontThemeLayout: async () => ({
        page_key: 'home',
        version: 1,
        etag: 'etag-home-1',
        published_at: new Date().toISOString(),
        sections: [
          { id: 'sec-hero', type: 'hero', enabled: true },
          { id: 'sec-categories', type: 'category_grid', enabled: true },
          { id: 'sec-featured', type: 'featured_products', enabled: true },
          { id: 'sec-editorial', type: 'editorial_banner', enabled: true },
          { id: 'sec-trust', type: 'rich_text', enabled: true },
        ],
      }),
      listProducts: async () => ({
        items: [],
        next_cursor: null,
        has_more: false,
      }),
      getStorefrontLocalization: async () => ({
        default_locale: 'en-US',
        enabled_locales: ['en-US'],
        language_switcher_enabled: false,
        default_currency: 'USD',
      }),
      getStorefrontFxConfig: async () => ({
        base_currency: 'USD',
        display_conversion_enabled: false,
        allowed_display_currencies: ['USD'],
        indicative_rates: [],
      }),
    } as unknown as FerqoraClient;

    render(
      <MemoryRouter initialEntries={['/']}>
        <StorefrontProvider
          initialConfig={{
            apiBaseUrl: 'https://api.test.local/api/v1',
            publishableKey: 'pk_test_multi_theme',
            defaultCurrency: 'USD',
            defaultLocale: 'en-US',
            storeName: 'KOVA Studio',
          }}
          clientOverride={fakeClient}
        >
          <I18nProvider>
            <FxProvider>
              <CartProvider>
                <StorefrontRoutes />
              </CartProvider>
            </FxProvider>
          </I18nProvider>
        </StorefrontProvider>
      </MemoryRouter>
    );

    expect(
      await screen.findByText('Quiet objects crafted for intentional living.')
    ).toBeInTheDocument();
    expect(screen.getByText('Honest materials, small-batch precision.')).toBeInTheDocument();
    expect(screen.getByText('Designed for effortless commerce')).toBeInTheDocument();
    expect(document.documentElement.getAttribute('data-theme-preset')).toBe('dawn');
  });
});
