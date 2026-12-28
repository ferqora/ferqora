import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { STOREFRONT_THEME_PRESETS } from '@ferqora/sdk';
import { AuthProvider } from '../features/auth/AuthContext';
import { ToastProvider } from '../components/ToastContext';
import { AppRouter } from '../routes/AppRouter';

function mockAdminMe() {
  return {
    session_id: 'sess-th-1',
    user_id: 'usr-th-1',
    email: 'owner@ferqora.app',
    full_name: 'Owner Admin',
    store_id: 'st-th-1',
    store_slug: 'kova-studio',
    store_name: 'KOVA Studio & Goods',
    store_currency: 'USD',
    role_slug: 'owner',
    permissions: ['store.read', 'store.manage', 'themes.write'],
    mfa_verified: true,
    step_up_verified_until: new Date(Date.now() + 3600_000).toISOString(),
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
  };
}

describe('FERQORA Admin Themes Library, Visual Customizer & Demo Seeder', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders all 4 theme presets (Dawn default + 3 options) and publishes Pulse in 1 click', async () => {
    window.sessionStorage.setItem('ferqora.admin.session.v1', 'adm_tok_themes_1');

    let publishedThemeId = 'ferqora-dawn';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const json = (payload: unknown) =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });

      if (url.includes('/admin/auth/me')) return json(mockAdminMe());

      if (url.includes('/admin/themes/layouts/home/revisions')) {
        return json({ items: [] });
      }
      if (url.includes('/admin/themes/layouts/home')) {
        return json({
          id: 'lay-1',
          store_id: 'st-th-1',
          page_key: 'home',
          draft_sections: [
            { id: 'sec-hero', type: 'hero', label: 'Hero Banner', enabled: true },
            { id: 'sec-featured', type: 'featured_products', label: 'Featured Products', enabled: true },
          ],
          published_sections: null,
          published_version: 1,
          published_etag: 'etag-lay-1',
          draft_updated_at: new Date().toISOString(),
          published_at: new Date().toISOString(),
        });
      }
      if (url.includes('/admin/themes') && method === 'PUT') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { theme_id: string };
        return json({ id: 'th-pulse-uuid', theme_id: body.theme_id, role: 'draft' });
      }
      if (url.includes('/admin/themes/th-pulse-uuid/publish') && method === 'POST') {
        publishedThemeId = 'ferqora-pulse';
        return json({ theme_id: 'ferqora-pulse', role: 'live' });
      }
      if (url.includes('/admin/themes') && method === 'GET') {
        return json({
          items: [
            {
              id: 'th-dawn-uuid',
              theme_id: 'ferqora-dawn',
              name: 'Dawn — Minimalist Commerce',
              theme_version: '2.0.0',
              role: publishedThemeId === 'ferqora-dawn' ? 'live' : 'archived',
              revision: 1,
            },
          ],
          active_storefront_theme: {
            theme_id: publishedThemeId,
            name:
              publishedThemeId === 'ferqora-pulse'
                ? 'Pulse — Tech & Modern DTC'
                : 'Dawn — Minimalist Commerce',
            theme_version: '2.0.0',
            compatibility_version: '^1.0.0',
            locale: 'en-US',
            revision: 2,
            etag: 'etag-live-1234567890abcdef',
            is_system_default: false,
            tokens: {},
            sections: {},
            layout: { preset: publishedThemeId.replace('ferqora-', '') },
            navigation: {},
            components: {},
            assets: [],
            responsive: {},
          },
        });
      }
      return json({});
    });

    render(
      <MemoryRouter initialEntries={['/themes']}>
        <ToastProvider>
          <AuthProvider>
            <AppRouter />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    );

    expect(await screen.findByTestId('theme-presets-grid', {}, { timeout: 5000 })).toBeInTheDocument();
    for (const preset of STOREFRONT_THEME_PRESETS) {
      expect(screen.getByTestId(`theme-preset-card-${preset.presetId}`)).toBeInTheDocument();
    }

    fireEvent.click(screen.getByTestId('activate-theme-pulse'));

    await waitFor(() => {
      const calledPublish = fetchMock.mock.calls.some(([u, init]) =>
        String(u).includes('/admin/themes/th-pulse-uuid/publish') && init?.method === 'POST'
      );
      expect(calledPublish).toBe(true);
    });
  });

  it('allows selecting a theme and triggering 1-click demo store seeding from Onboarding', async () => {
    window.sessionStorage.setItem('ferqora.admin.session.v1', 'adm_tok_seed_1');

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const json = (payload: unknown) =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });

      if (url.includes('/admin/auth/me')) return json(mockAdminMe());

      if (url.endsWith('/admin/onboarding/seed-demo') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { theme_preset?: string };
        return json({
          store_id: 'st-th-1',
          active_theme_preset: body.theme_preset ?? 'dawn',
          categories_seeded: 5,
          products_seeded: 14,
          variants_seeded: 22,
          customers_seeded: 10,
          orders_seeded: 20,
          promotions_seeded: 3,
          themes_registered: 4,
          idempotent_replay: false,
        });
      }

      if (url.endsWith('/admin/onboarding') && method === 'GET') {
        return json({
          store_id: 'st-th-1',
          completed_steps: 4,
          total_steps: 6,
          percent_complete: 66,
          is_complete: false,
          dismissed_at: null,
          completed_at: null,
          steps: [],
        });
      }
      return json({});
    });

    render(
      <MemoryRouter initialEntries={['/onboarding']}>
        <ToastProvider>
          <AuthProvider>
            <AppRouter />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    );

    const botanicaOption = await screen.findByTestId('onboarding-theme-option-botanica', {}, { timeout: 5000 });
    fireEvent.click(botanicaOption);
    fireEvent.click(screen.getByTestId('onboarding-seed-demo-btn'));
    fireEvent.click(await screen.findByTestId('onboarding-confirm-seed-demo-btn'));

    await waitFor(() => {
      expect(screen.getByText(/14 products · 20 orders · 3 promos/)).toBeInTheDocument();
    });

    const seedCall = fetchMock.mock.calls.find(
      ([u, init]) => String(u).endsWith('/admin/onboarding/seed-demo') && init?.method === 'POST'
    );
    expect(seedCall).toBeDefined();
    expect(String(seedCall?.[1]?.body)).toContain('"theme_preset":"botanica"');
  });

  it('allows self-hosted operator to acknowledge compliance and activate all standard markets in MarketsPage', async () => {
    window.sessionStorage.setItem('ferqora.admin.session.v1', 'adm_tok_markets_1');
    const json = (payload: unknown) =>
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.includes('/admin/auth/me')) {
        return json(mockAdminMe());
      }
      if (url.includes('/admin/markets/platform-readiness') && method === 'GET') {
        return json({
          governance_mode: 'self_hosted',
          total_countries: 249,
          supported_count: 0,
          conditional_count: 0,
          pending_review_count: 249,
          blocked_count: 0,
          items: [],
        });
      }
      if (url.endsWith('/admin/markets/policy') && method === 'GET') {
        return json({ configured: false, policy: null });
      }
      if (url.includes('/admin/markets/product-restrictions')) {
        return json({ items: [] });
      }
      if (url.includes('/admin/markets/audits')) {
        return json({ items: [] });
      }
      if (url.endsWith('/admin/markets/self-hosted-activate') && method === 'POST') {
        return json({
          store_id: 'st-th-1',
          mode: 'all_non_sanctioned',
          governance_mode: 'self_hosted',
          total_target_countries: 243,
          activated_countries_count: 243,
          already_supported_count: 0,
          tax_jurisdictions_configured: 243,
          tax_rules_created: 486,
          fallback_shipping_created: true,
          default_tax_rate_bps: 0,
        });
      }
      return json({});
    });

    render(
      <MemoryRouter initialEntries={['/settings/markets']}>
        <ToastProvider>
          <AuthProvider>
            <AppRouter />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    );

    expect(await screen.findByTestId('self-hosted-activation-card')).toBeInTheDocument();
    const activateBtn = screen.getByTestId('self-hosted-activate-btn') as HTMLButtonElement;
    expect(activateBtn.disabled).toBe(true);

    fireEvent.click(screen.getByTestId('self-hosted-ack-checkbox'));
    expect(activateBtn.disabled).toBe(false);

    fireEvent.click(activateBtn);

    expect(await screen.findByTestId('self-hosted-activation-result')).toHaveTextContent('243 countries');
    const actCall = fetchMock.mock.calls.find(
      ([u, init]) => String(u).endsWith('/admin/markets/self-hosted-activate') && init?.method === 'POST'
    );
    expect(actCall).toBeDefined();
    expect(String(actCall?.[1]?.body)).toContain('"acknowledge_legal_responsibility":true');
  });
});
