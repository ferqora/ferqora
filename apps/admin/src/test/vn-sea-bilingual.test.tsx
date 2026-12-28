import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../features/auth/AuthContext';
import { AdminI18nProvider } from '../features/i18n/AdminI18nContext';
import { ToastProvider } from '../components/ToastContext';
import { AppRouter } from '../routes/AppRouter';

function seedAuthSession() {
  window.sessionStorage.setItem(
    'ferqora.admin.session.v1',
    JSON.stringify({
      accessToken: 'adm_live_tok_vn',
      user: {
        user_id: '00000000-0000-0000-0000-000000000001',
        email: 'owner@shop.vn',
        full_name: 'Chủ Shop VN',
        store_id: '00000000-0000-0000-0000-000000000002',
        store_slug: 'shop-vn',
        store_name: 'Shop Việt Nam',
        store_currency: 'VND',
        role_slug: 'owner',
        permissions: [
          'store.read',
          'store.manage',
          'orders.read',
          'orders.write',
          'catalog.read',
          'inventory.read',
          'customers.read',
          'payments.manage',
        ],
        mfa_verified: true,
        is_platform_admin: true,
      },
    })
  );
}

describe('Bilingual EN/VI Admin, Simple Mode & VN/SEA Commerce Hub', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    vi.restoreAllMocks();
    seedAuthSession();
  });

  it('loads real server preferences (vi-VN + Simple Mode), switches EN/VI, and renders VN/SEA Hub', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/admin/auth/me')) {
        return new Response(
          JSON.stringify({
            user_id: '00000000-0000-0000-0000-000000000001',
            email: 'owner@shop.vn',
            full_name: 'Chủ Shop VN',
            store_id: '00000000-0000-0000-0000-000000000002',
            store_slug: 'shop-vn',
            store_name: 'Shop Việt Nam',
            store_currency: 'VND',
            role_slug: 'owner',
            permissions: ['store.read', 'store.manage', 'orders.read', 'orders.write', 'catalog.read', 'payments.manage'],
            mfa_verified: true,
            is_platform_admin: true,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/admin/preferences/ui')) {
        return new Response(
          JSON.stringify({
            store_id: '00000000-0000-0000-0000-000000000002',
            admin_locale: 'vi-VN',
            storefront_default_locale: 'vi-VN',
            simple_mode: true,
            active_country_packs: ['VN', 'SG'],
            cod_risk_return_threshold: 2,
            updated_at: '2026-12-21T16:00:00Z',
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/admin/vn-sea/catalog')) {
        return new Response(
          JSON.stringify({
            preferences: {
              store_id: '00000000-0000-0000-0000-000000000002',
              admin_locale: 'vi-VN',
              storefront_default_locale: 'vi-VN',
              simple_mode: true,
              active_country_packs: ['VN', 'SG'],
              cod_risk_return_threshold: 2,
              updated_at: '2026-12-21T16:00:00Z',
            },
            country_packs: [
              {
                country_code: 'VN',
                name_en: 'Vietnam',
                name_vi: 'Việt Nam',
                default_currency: 'VND',
                default_locale: 'vi-VN',
                standard_tax_label: 'VAT 8% / 10%',
                standard_tax_bps: 800,
                payment_methods: ['cod', 'vietqr', 'vnpay_v1'],
                shipping_carriers: ['ghn', 'ghtk'],
                messaging_channels: ['zalo_zns'],
                cod_prevalent: true,
              },
            ],
            vn_provinces: [{ code: 'VN-SG', name_vi: 'TP. Hồ Chí Minh', name_en: 'Ho Chi Minh City', ghn_province_id: 202, region: 'south' }],
            vn_banks: [{ bin: '970422', short_name: 'MB', full_name: 'MB Bank' }],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/admin/payments/vietqr/config')) {
        return new Response(JSON.stringify({ config: null, banks: [{ bin: '970422', short_name: 'MB', full_name: 'MB Bank' }] }), { status: 200 });
      }
      if (url.includes('/admin/cod/reconciliations')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      if (url.endsWith('/admin/shipping/carriers')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      if (url.endsWith('/admin/notifications/zalo-zns/config')) {
        return new Response(JSON.stringify({ config: null }), { status: 200 });
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });

    render(
      <MemoryRouter initialEntries={['/settings/vn-sea']}>
        <ToastProvider>
          <AuthProvider>
            <AdminI18nProvider>
              <AppRouter />
            </AdminI18nProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    );

    expect(
      await screen.findByText('Trung tâm Vận hành Việt Nam & Đông Nam Á')
    ).toBeInTheDocument();
    // Simple Mode hides Enterprise v2.0
    expect(screen.queryByText('Doanh nghiệp v2.0')).not.toBeInTheDocument();

    // Switch language 1-click from VI -> EN
    await user.click(screen.getByTestId('admin-locale-toggle'));
    expect(await screen.findByText('Vietnam & SEA Commerce Hub')).toBeInTheDocument();

    // Switch Simple Mode -> Advanced Mode
    await user.click(screen.getByTestId('admin-mode-toggle'));
    expect(await screen.findByText('Enterprise v2.0')).toBeInTheDocument();
  });
});
