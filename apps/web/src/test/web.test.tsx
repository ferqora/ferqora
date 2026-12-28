import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { EN_DICT } from '../i18n/en';
import { VI_DICT } from '../i18n/vi';

afterEach(() => {
  vi.restoreAllMocks();
});

function renderAt(initialRoute: string) {
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <AppRoutes />
    </MemoryRouter>
  );
}

describe('FERQORA Web Marketing Site: Bilingual EN/VI & Cloud Coming Soon', () => {
  it('renders English by default at "/" with verified open-source metrics and Cloud Coming Soon', () => {
    renderAt('/');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Effortless to launch. Engineered for scale. Built with Rust.'
    );
    expect(screen.getByText('383')).toBeInTheDocument();
    expect(screen.getByText('34.69 ms')).toBeInTheDocument();
    expect(screen.getByTestId('hero-live-demo-cta')).toBeInTheDocument();
    expect(screen.getByTestId('home-demo-strip')).toBeInTheDocument();
    expect(screen.getByText(/FERQORA CLOUD · COMING SOON/i)).toBeInTheDocument();
  });

  it('renders the Live Production Demo hub at /demo with Storefront, Customer Portal, and 1-Click Admin links', () => {
    renderAt('/demo');
    expect(screen.getByTestId('demo-hub-page')).toBeInTheDocument();
    expect(screen.getByTestId('launch-storefront-demo-btn')).toHaveAttribute(
      'href',
      'https://demo.ferqora.app'
    );
    expect(screen.getByTestId('launch-customer-login-demo-btn')).toHaveAttribute(
      'href',
      'https://demo.ferqora.app/login?demo=1'
    );
    expect(screen.getByTestId('launch-admin-demo-btn')).toHaveAttribute(
      'href',
      'https://demo.ferqora.app/admin/login?demo=1'
    );
  });

  it('renders Vietnamese at "/vi" and preserves route when switching language', async () => {
    const user = userEvent.setup();
    renderAt('/pricing');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Open-source $0 forever. Managed Cloud plans coming soon.'
    );

    await user.click(screen.getByRole('link', { name: 'VI' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Mã nguồn mở $0 mãi mãi. Các gói Cloud sắp ra mắt.'
    );
    expect(screen.getAllByText('Sắp ra mắt').length).toBeGreaterThanOrEqual(4);
  });

  it('filters real Rust workspace modules on /features', async () => {
    const user = userEvent.setup();
    renderAt('/features');
    expect(screen.getByText('ferqora-foundation')).toBeInTheDocument();
    expect(screen.getByText('ferqora-checkout')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Vietnam & SEA' }));
    expect(screen.getByText('ferqora-payment')).toBeInTheDocument();
    expect(screen.getByText('ferqora-shipping')).toBeInTheDocument();
    expect(screen.queryByText('ferqora-foundation')).not.toBeInTheDocument();
  });

  it('validates and submits Cloud Waitlist to the real /api/waitlist endpoint', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'created',
          reference_id: 'wl_abcdef123456',
          recorded_at: '2026-12-28T10:00:00.000Z',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const user = userEvent.setup();
    renderAt('/cloud');

    // Invalid email shows validation error without calling fetch
    await user.click(screen.getByRole('button', { name: 'Join Cloud Waitlist' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter a valid work email address.');
    expect(fetchSpy).not.toHaveBeenCalled();

    // Valid email posts to /api/waitlist
    await user.type(screen.getByLabelText(/Work email/i), 'cto@merchant.vn');
    await user.type(screen.getByLabelText(/Store or organization/i), 'Merchant VN');
    await user.click(screen.getByRole('button', { name: 'Join Cloud Waitlist' }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('wl_abcdef123456');
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/waitlist',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('maintains 100% key parity between EN and VI dictionaries', () => {
    function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
      return Object.entries(obj).flatMap(([k, v]) => {
        const key = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          return collectKeys(v as Record<string, unknown>, key);
        }
        return [key];
      });
    }
    expect(collectKeys(VI_DICT as unknown as Record<string, unknown>).sort()).toEqual(
      collectKeys(EN_DICT as unknown as Record<string, unknown>).sort()
    );
  });
});
