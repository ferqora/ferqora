import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { StorefrontProvider } from '../features/theme/ThemeContext';
import { I18nProvider } from '../features/i18n/I18nContext';
import { CartProvider } from '../features/cart/CartContext';
import { CustomerAuthProvider } from '../features/customer/CustomerAuthContext';
import { StorefrontRoutes } from '../App';

const TEST_CONFIG = {
  apiBaseUrl: 'https://api.test.local/api/v1',
  publishableKey: 'pk_test_customer_portal',
  defaultCurrency: 'USD' as const,
  defaultLocale: 'en-US',
  storeName: 'KOVA Studio',
};

describe('Storefront Customer Account Portal & CMS Pages', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  function installFetchMock() {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const json = (payload: unknown, status = 200) =>
        new Response(JSON.stringify(payload), {
          status,
          headers: { 'content-type': 'application/json' },
        });

      if (url.includes('/storefront/theme')) {
        return json({
          theme_id: 'dawn',
          name: 'Dawn',
          theme_version: '1.0.0',
          compatibility_version: '^1.0.0',
          locale: 'en-US',
          revision: 1,
          etag: 'e1',
          is_system_default: true,
          tokens: {},
          sections: {},
          layout: {},
          navigation: {},
          components: {},
          assets: [],
          responsive: {},
        });
      }
      if (url.includes('/storefront/localization')) {
        return json({
          store_id: 's1',
          default_locale: 'en-US',
          active_locale: 'en-US',
          direction: 'ltr',
          enabled_locales: ['en-US', 'vi-VN'],
          fallback_locale: 'en-US',
        });
      }
      if (url.includes('/storefront/vn-sea/bootstrap')) {
        return json({
          default_locale: 'en-US',
          supported_locales: ['en-US', 'vi-VN'],
          active_country_packs: ['VN'],
          vietqr_enabled: false,
          vn_provinces: [],
        });
      }
      if (url.includes('/storefront/auth/login') && method === 'POST') {
        return json({
          access_token: 'cust_tok_live_1',
          expires_at: new Date(Date.now() + 86400_000).toISOString(),
          customer: {
            id: 'cust-1',
            store_id: 's1',
            email: 'claire.nguyen@example.com',
            first_name: 'Claire',
            last_name: 'Nguyen',
            phone: '+14155550199',
            locale: 'en-US',
            status: 'active',
            tags: ['vip'],
            metadata: {},
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        });
      }
      if (url.endsWith('/storefront/customers/me') && method === 'GET') {
        return json({
          id: 'cust-1',
          store_id: 's1',
          email: 'claire.nguyen@example.com',
          first_name: 'Claire',
          last_name: 'Nguyen',
          phone: '+14155550199',
          locale: 'en-US',
          status: 'active',
          tags: ['vip'],
          metadata: {},
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }
      if (url.includes('/storefront/customers/me/addresses')) {
        return json({
          items: [
            {
              id: 'addr-1',
              customer_id: 'cust-1',
              label: 'Home',
              recipient_name: 'Claire Nguyen',
              line1: '101 Howard St',
              city: 'San Francisco',
              region_code: 'CA',
              postal_code: '94105',
              country_code: 'US',
              is_default_shipping: true,
              is_default_billing: true,
              created_at: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.includes('/storefront/customers/me/wishlist')) {
        return json({
          items: [
            {
              id: 'wl-1',
              product_id: 'prod-1',
              product_handle: 'kyoto-linen-shirt',
              product_title: 'Kyoto Linen Overshirt',
              created_at: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.includes('/storefront/customers/me/orders')) {
        return json({
          items: [
            {
              id: 'ord-1',
              order_number: 'FQ-2026-0001',
              store_id: 's1',
              order_status: 'confirmed',
              payment_status: 'paid',
              fulfillment_status: 'unfulfilled',
              return_status: 'none',
              currency: 'USD',
              subtotal: { amount_minor: 14500, currency: 'USD' },
              discount_total: { amount_minor: 0, currency: 'USD' },
              shipping_total: { amount_minor: 0, currency: 'USD' },
              tax_total: { amount_minor: 1160, currency: 'USD' },
              total: { amount_minor: 15660, currency: 'USD' },
              placed_at: new Date().toISOString(),
              lines: [],
            },
          ],
        });
      }
      if (url.includes('/storefront/customers/me/store-credit')) {
        return json({
          customer_id: 'cust-1',
          currency: 'USD',
          balance_minor: 2500,
          entries: [],
        });
      }
      if (url.includes('/storefront/pages/shipping-policy')) {
        return json({
          id: 'pg-1',
          handle: 'shipping-policy',
          title: 'Shipping & Delivery Policy',
          body_html: '<p>Standard delivery arrives in 2 to 4 business days.</p>',
          status: 'published',
        });
      }
      return json({ items: [] });
    });
  }

  function renderApp(initialPath: string) {
    return render(
      <MemoryRouter initialEntries={[initialPath]}>
        <StorefrontProvider initialConfig={TEST_CONFIG}>
          <I18nProvider>
            <CartProvider>
              <CustomerAuthProvider>
                <StorefrontRoutes />
              </CustomerAuthProvider>
            </CartProvider>
          </I18nProvider>
        </StorefrontProvider>
      </MemoryRouter>
    );
  }

  it('signs in a customer on /login and renders the full /account portal', async () => {
    installFetchMock();
    const user = userEvent.setup();
    renderApp('/login');

    await waitFor(() => {
      expect(screen.getByTestId('customer-auth-email')).toBeInTheDocument();
    });

    await user.type(screen.getByTestId('customer-auth-email'), 'claire.nguyen@example.com');
    await user.type(screen.getByTestId('customer-auth-password'), 'KovaCustomer!2026');
    await user.click(screen.getByTestId('customer-auth-submit'));

    await waitFor(
      () => {
        expect(screen.getByTestId('customer-account-page')).toBeInTheDocument();
        expect(screen.getByText('FQ-2026-0001')).toBeInTheDocument();
      },
      { timeout: 5000 }
    );
  }, 15_000);

  it('renders live CMS policy pages at /pages/:handle', async () => {
    installFetchMock();
    renderApp('/pages/shipping-policy');

    await waitFor(
      () => {
        expect(screen.getByRole('heading', { name: 'Shipping & Delivery Policy' })).toBeInTheDocument();
        expect(screen.getByText(/Standard delivery arrives in 2 to 4 business days/i)).toBeInTheDocument();
      },
      { timeout: 5000 }
    );
  }, 15_000);
});
