import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../features/auth/AuthContext';
import { ToastProvider } from '../components/ToastContext';
import { AppRouter } from '../routes/AppRouter';

describe('Admin Core Commerce Suite Workspaces', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  function installAdminMock() {
    window.sessionStorage.setItem('ferqora.admin.session.v1', 'adm_tok_suite_1');
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const json = (payload: unknown) =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });

      if (url.includes('/admin/auth/me')) {
        return json({
          session_id: 'sess-mp',
          user_id: 'usr-mp',
          email: 'owner@ferqora.app',
          full_name: 'Owner Admin',
          store_id: 'st-mp',
          store_slug: 'kova-studio',
          store_name: 'KOVA Studio',
          store_currency: 'USD',
          role_slug: 'owner',
          permissions: ['store.read', 'store.manage', 'customers.read', 'customers.write'],
          mfa_verified: true,
          step_up_verified_until: new Date(Date.now() + 3600_000).toISOString(),
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        });
      }
      if (url.endsWith('/admin/sales-channels')) {
        return json({
          items: [
            {
              id: 'ch-1',
              code: 'web-default',
              name: 'Online Storefront',
              channel_type: 'web_storefront',
              default_currency: 'USD',
              active: true,
              product_count: 8,
              created_at: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.endsWith('/admin/api-keys')) {
        return json({
          items: [
            {
              id: 'ak-1',
              name: 'Primary Storefront Key',
              key_prefix: 'pk_live_1234',
              key_type: 'storefront_public',
              scopes: [],
              created_at: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.endsWith('/admin/users')) {
        return json({
          items: [
            {
              id: 'usr-mp',
              email: 'owner@ferqora.app',
              full_name: 'Owner Admin',
              status: 'active',
              membership_active: true,
              role_id: 'role-owner',
              role_code: 'owner',
              role_name: 'Store Owner',
              created_at: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.endsWith('/admin/roles')) {
        return json({
          items: [
            {
              id: 'role-owner',
              code: 'owner',
              name: 'Store Owner',
              is_system: true,
              permissions: ['store.read', 'store.manage'],
            },
          ],
        });
      }
      if (url.endsWith('/admin/invites')) {
        return json({ items: [] });
      }
      if (url.endsWith('/admin/auth/sessions')) {
        return json({ items: [] });
      }
      if (url.endsWith('/admin/content/pages')) {
        return json({
          items: [
            {
              id: 'cms-1',
              handle: 'about',
              title: 'About KOVA Studio',
              body_html: '<p>Architectural everyday goods.</p>',
              status: 'published',
              updated_at: new Date().toISOString(),
            },
          ],
        });
      }
      return json({ items: [] });
    });
  }

  function renderAdmin(path: string) {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <AuthProvider>
            <AppRouter />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    );
  }

  it('renders Sales Channels & API Keys (/settings/sales-channels)', async () => {
    installAdminMock();
    renderAdmin('/settings/sales-channels');

    await waitFor(
      () => {
        expect(screen.getByTestId('sales-channels-api-keys-page')).toBeInTheDocument();
        expect(screen.getAllByText('Online Storefront').length).toBeGreaterThan(0);
      },
      { timeout: 5000 }
    );
  }, 15_000);

  it('renders Team, RBAC Roles & Active Sessions (/settings/team)', async () => {
    installAdminMock();
    renderAdmin('/settings/team');

    await waitFor(
      () => {
        expect(screen.getByTestId('team-rbac-page')).toBeInTheDocument();
        expect(screen.getAllByText('owner@ferqora.app').length).toBeGreaterThan(0);
      },
      { timeout: 5000 }
    );
  }, 15_000);

  it('renders Storefront Content & Policy Pages (/content)', async () => {
    installAdminMock();
    renderAdmin('/content');

    await waitFor(
      () => {
        expect(screen.getByTestId('cms-pages-page')).toBeInTheDocument();
        expect(screen.getAllByText('About KOVA Studio').length).toBeGreaterThan(0);
      },
      { timeout: 5000 }
    );
  }, 15_000);
});
