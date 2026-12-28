import React, { Component, Suspense, lazy } from 'react';
import { BrowserRouter, Link, Route, Routes, useParams } from 'react-router-dom';
import { StorefrontProvider } from './features/theme/ThemeContext';
import { I18nProvider, useI18n } from './features/i18n/I18nContext';
import { FxProvider } from './features/fx/FxContext';
import { CartProvider } from './features/cart/CartContext';
import { CustomerAuthProvider } from './features/customer/CustomerAuthContext';
import { StorefrontShell } from './components/StorefrontShell';
import { EmptyState } from './components/States';

const HomePage = lazy(() => import('./pages/HomePage'));
const CatalogPage = lazy(() => import('./pages/CatalogPage'));
const SearchPage = lazy(() => import('./pages/SearchPage'));
const ProductDetailPage = lazy(() => import('./pages/ProductDetailPage'));
const CartPage = lazy(() => import('./pages/CartPage'));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage'));
const OrderConfirmationPage = lazy(() => import('./pages/OrderConfirmationPage'));
const GuestOrderLookupPage = lazy(() => import('./pages/GuestOrderLookupPage'));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage'));
const CustomerAuthPage = lazy(() => import('./pages/CustomerAuthPage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));
const CmsPage = lazy(() => import('./pages/CmsPage'));

const BCP47_LOCALE_SEGMENT_RE = /^[a-z]{2}(?:-[A-Z]{2})$/;

class StorefrontErrorBoundary extends Component<
  { readonly children: React.ReactNode },
  { readonly hasError: boolean }
> {
  public override state = { hasError: false };

  public static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  public override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="sf-card" style={{ maxWidth: 560, margin: '48px auto', textAlign: 'center' }}>
          <h2>Something went wrong</h2>
          <p style={{ color: 'var(--sf-text-secondary)' }}>
            An unexpected rendering error occurred. Reload the page to continue shopping.
          </p>
          <button
            type="button"
            className="sf-btn sf-btn-primary"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function RouteFallback(): React.JSX.Element {
  return (
    <div className="sf-card" aria-busy="true" aria-label="Loading page">
      <div className="sf-skeleton" style={{ height: 28, width: 220, marginBottom: 14 }} />
      <div className="sf-skeleton" style={{ height: 140, width: '100%' }} />
    </div>
  );
}

function NotFoundPage(): React.JSX.Element {
  const { t, localizePath } = useI18n();
  return (
    <EmptyState
      title={t('common.notFoundTitle')}
      description={t('common.notFoundDesc')}
      action={
        <Link to={localizePath('/')} className="sf-btn sf-btn-primary">
          {t('common.returnHome')}
        </Link>
      }
    />
  );
}

function LocaleGuardedHome(): React.JSX.Element {
  const { locale } = useParams<{ locale: string }>();
  const { enabledLocales } = useI18n();
  const isKnownLocale =
    Boolean(locale) &&
    (enabledLocales.some((l) => l.toLowerCase() === locale!.toLowerCase()) ||
      BCP47_LOCALE_SEGMENT_RE.test(locale!));
  if (!isKnownLocale) {
    return <NotFoundPage />;
  }
  return <HomePage />;
}

export function StorefrontRoutes(): React.JSX.Element {
  return (
    <StorefrontErrorBoundary>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route element={<StorefrontShell />}>
            <Route index element={<HomePage />} />
            <Route path="/products" element={<CatalogPage />} />
            <Route path="/categories/:handle" element={<CatalogPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/products/:handle" element={<ProductDetailPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/order-confirmation" element={<OrderConfirmationPage />} />
            <Route path="/orders/lookup" element={<GuestOrderLookupPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/login" element={<CustomerAuthPage mode="login" />} />
            <Route path="/register" element={<CustomerAuthPage mode="register" />} />
            <Route path="/forgot-password" element={<CustomerAuthPage mode="forgot" />} />
            <Route path="/reset-password" element={<CustomerAuthPage mode="reset" />} />
            <Route path="/account" element={<AccountPage />} />
            <Route path="/account/:tab" element={<AccountPage />} />
            <Route path="/pages/:handle" element={<CmsPage />} />

            {/* Locale-prefixed routes (/:locale/...) with strict locale validation */}
            <Route path="/:locale" element={<LocaleGuardedHome />} />
            <Route path="/:locale/products" element={<CatalogPage />} />
            <Route path="/:locale/categories/:handle" element={<CatalogPage />} />
            <Route path="/:locale/search" element={<SearchPage />} />
            <Route path="/:locale/products/:handle" element={<ProductDetailPage />} />
            <Route path="/:locale/cart" element={<CartPage />} />
            <Route path="/:locale/checkout" element={<CheckoutPage />} />
            <Route path="/:locale/order-confirmation" element={<OrderConfirmationPage />} />
            <Route path="/:locale/orders/lookup" element={<GuestOrderLookupPage />} />
            <Route path="/:locale/privacy" element={<PrivacyPage />} />
            <Route path="/:locale/login" element={<CustomerAuthPage mode="login" />} />
            <Route path="/:locale/register" element={<CustomerAuthPage mode="register" />} />
            <Route path="/:locale/forgot-password" element={<CustomerAuthPage mode="forgot" />} />
            <Route path="/:locale/reset-password" element={<CustomerAuthPage mode="reset" />} />
            <Route path="/:locale/account" element={<AccountPage />} />
            <Route path="/:locale/account/:tab" element={<AccountPage />} />
            <Route path="/:locale/pages/:handle" element={<CmsPage />} />

            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </StorefrontErrorBoundary>
  );
}

export default function App(): React.JSX.Element {
  return (
    <BrowserRouter>
      <StorefrontProvider>
        <I18nProvider>
          <FxProvider>
            <CartProvider>
              <CustomerAuthProvider>
                <StorefrontRoutes />
              </CustomerAuthProvider>
            </CartProvider>
          </FxProvider>
        </I18nProvider>
      </StorefrontProvider>
    </BrowserRouter>
  );
}
