import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Globe, Menu, PackageSearch, Palette, Search, ShoppingBag, User, X } from 'lucide-react';
import { STOREFRONT_THEME_PRESETS } from '@ferqora/sdk';
import { useStorefront } from '../features/theme/ThemeContext';
import { useI18n } from '../features/i18n/I18nContext';
import { useFx } from '../features/fx/FxContext';
import { useCart } from '../features/cart/CartContext';
import { useCustomerAuth } from '../features/customer/CustomerAuthContext';
import { CartDrawer } from './CartDrawer';

export function StorefrontShell(): React.JSX.Element {
  const { theme, categories, previewPreset, setPreviewPreset } = useStorefront();
  const {
    locale,
    direction,
    localeOptions,
    languageSwitcherEnabled,
    setLocale,
    t,
    localizePath,
  } = useI18n();
  const {
    baseCurrency,
    displayCurrency,
    displayConversionEnabled,
    allowedDisplayCurrencies,
    setDisplayCurrency,
  } = useFx();
  const { itemCount, openDrawer } = useCart();
  const { customer } = useCustomerAuth();
  const isVi = locale.startsWith('vi');
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    setMobileMenuOpen(false);
    navigate(localizePath(q ? `/search?q=${encodeURIComponent(q)}` : '/search'));
  };

  const brandInitial = (theme.brandName.trim()[0] ?? 'F').toUpperCase();

  return (
    <div dir={direction} data-locale={locale} data-theme-preset={theme.preset}>
      <a href="#main-content" className="sf-skip-link">
        {t('nav.skip')}
      </a>

      {/* Interactive Theme Preview Switcher Bar: Shown ONLY when ?preview_theme= is active */}
      {previewPreset ? (
        <div className="sf-preview-bar" role="region" aria-label="Theme preview switcher" data-testid="theme-preview-bar">
          <div className="sf-container sf-preview-bar-inner">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Palette size={14} aria-hidden="true" />
              <span>
                Previewing <strong>{theme.preset.toUpperCase()}</strong> theme preset
              </span>
            </div>
            <div className="sf-preview-pills" role="group" aria-label="Switch preview theme">
              {STOREFRONT_THEME_PRESETS.map((p) => (
                <button
                  key={p.presetId}
                  type="button"
                  className={`sf-preview-pill ${previewPreset === p.presetId ? 'active' : ''}`}
                  onClick={() => setPreviewPreset(p.presetId)}
                >
                  {p.shortName} {p.isDefault ? '(Default)' : ''}
                </button>
              ))}
              <button
                type="button"
                className="sf-preview-pill"
                onClick={() => setPreviewPreset(null)}
                aria-label="Exit theme preview"
              >
                Exit Preview
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {theme.announcement.enabled ? (
        <div className="sf-announcement" role="region" aria-label="Store announcement">
          {theme.announcement.text}
        </div>
      ) : null}

      <header className="sf-header">
        <div className="sf-container sf-header-top">
          <div className="sf-header-brand">
            <button
              type="button"
              className="sf-icon-btn sf-menu-toggle"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              {mobileMenuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
            </button>

            <Link to={localizePath('/')} className="sf-brand" aria-label={`${theme.brandName} Home`}>
              <span className="sf-brand-mark" aria-hidden="true">
                {brandInitial}
              </span>
              <span className="sf-brand-name">{theme.brandName}</span>
            </Link>
          </div>

          <form
            className="sf-header-search"
            role="search"
            aria-label="Search products"
            onSubmit={handleSearchSubmit}
          >
            <Search size={16} className="sf-header-search-icon" aria-hidden="true" />
            <label htmlFor="sf-header-search-input" className="sf-sr-only">
              {t('nav.searchLabel')}
            </label>
            <input
              id="sf-header-search-input"
              type="search"
              placeholder={t('nav.searchPlaceholder')}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </form>

          <div className="sf-header-actions">
            {languageSwitcherEnabled && localeOptions.length > 1 ? (
              <div className="sf-header-switcher">
                <Globe size={15} color="var(--sf-text-secondary)" aria-hidden="true" />
                <label htmlFor="sf-locale-switcher" className="sf-sr-only">
                  {t('nav.language')}
                </label>
                <select
                  id="sf-locale-switcher"
                  data-testid="language-switcher"
                  aria-label={t('nav.language')}
                  className="sf-select sf-header-select"
                  value={locale}
                  onChange={(e) => setLocale(e.target.value)}
                >
                  {localeOptions.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.nativeName}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {displayConversionEnabled && allowedDisplayCurrencies.length > 1 ? (
              <div className="sf-header-switcher">
                <label htmlFor="sf-display-currency-switcher" className="sf-sr-only">
                  Display Currency (Indicative Estimate Only)
                </label>
                <select
                  id="sf-display-currency-switcher"
                  data-testid="display-currency-switcher"
                  aria-label="Display Currency (Indicative Estimate Only)"
                  className="sf-select sf-mono sf-header-select sf-header-select-currency"
                  value={displayCurrency}
                  onChange={(e) => setDisplayCurrency(e.target.value)}
                >
                  {allowedDisplayCurrencies.map((code) => (
                    <option key={code} value={code}>
                      {code === baseCurrency ? `${code} (Payable)` : `${code} (Est.)`}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <Link
              to={localizePath('/orders/lookup')}
              className="sf-icon-btn sf-header-lookup-desktop"
              aria-label="Guest order lookup"
              title={t('nav.trackOrder')}
            >
              <PackageSearch size={18} aria-hidden="true" />
            </Link>

            <Link
              to={localizePath(customer ? '/account' : '/login')}
              className="sf-icon-btn"
              aria-label={customer ? 'Customer account' : 'Sign in'}
              title={customer ? customer.first_name || customer.email : isVi ? 'Đăng nhập / Tài khoản' : 'Sign in / Account'}
              data-testid="header-account-link"
              style={{ gap: 6, paddingInline: customer ? 10 : undefined, width: customer ? 'auto' : undefined }}
            >
              <User size={18} aria-hidden="true" />
              {customer ? (
                <span style={{ fontSize: 13, fontWeight: 600 }}>
                  {customer.first_name || customer.email.split('@')[0]}
                </span>
              ) : null}
            </Link>

            <button
              type="button"
              className="sf-icon-btn sf-cart-btn"
              onClick={openDrawer}
              aria-label={`Open cart, ${itemCount} items`}
              data-testid="header-cart-btn"
            >
              <ShoppingBag size={18} aria-hidden="true" />
              {itemCount > 0 ? (
                <span className="sf-cart-badge sf-tabular" data-testid="cart-badge">
                  {itemCount}
                </span>
              ) : null}
            </button>
          </div>
        </div>

        <div className="sf-nav-bar">
          <div className="sf-container sf-nav-bar-inner">
            <nav className="sf-nav-desktop" aria-label="Primary navigation">
              <div className="sf-nav-links-primary">
                <NavLink to={localizePath('/products')} className="sf-nav-link">
                  {t('nav.shopAll')}
                </NavLink>
                {categories.slice(0, 5).map((cat) => (
                  <NavLink
                    key={cat.id}
                    to={localizePath(`/categories/${encodeURIComponent(cat.handle)}`)}
                    className="sf-nav-link"
                  >
                    {cat.name}
                  </NavLink>
                ))}
              </div>
            </nav>
          </div>
        </div>

        {mobileMenuOpen ? (
          <nav className="sf-mobile-nav" aria-label="Mobile navigation">
            <form onSubmit={handleSearchSubmit} className="sf-mobile-search-form">
              <label htmlFor="sf-mobile-search" className="sf-sr-only">
                Search catalog
              </label>
              <input
                id="sf-mobile-search"
                type="search"
                className="sf-input"
                placeholder={t('nav.searchPlaceholder')}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              <button type="submit" className="sf-btn sf-btn-primary">
                Search
              </button>
            </form>
            <Link to={localizePath('/products')} className="sf-nav-link" onClick={() => setMobileMenuOpen(false)}>
              {t('nav.shopAll')}
            </Link>
            {categories.map((cat) => (
              <Link
                key={cat.id}
                to={localizePath(`/categories/${encodeURIComponent(cat.handle)}`)}
                className="sf-nav-link"
                onClick={() => setMobileMenuOpen(false)}
              >
                {cat.name}
              </Link>
            ))}
            <Link to={localizePath('/cart')} className="sf-nav-link" onClick={() => setMobileMenuOpen(false)}>
              Shopping Cart ({itemCount})
            </Link>
            <Link to={localizePath('/orders/lookup')} className="sf-nav-link" onClick={() => setMobileMenuOpen(false)}>
              {t('nav.trackOrder')}
            </Link>
            <Link
              to={localizePath(customer ? '/account' : '/login')}
              className="sf-nav-link"
              onClick={() => setMobileMenuOpen(false)}
            >
              {customer
                ? `${isVi ? 'Tài khoản' : 'Account'} (${customer.first_name || customer.email})`
                : isVi
                  ? 'Đăng nhập / Đăng ký'
                  : 'Sign In / Register'}
            </Link>
            {(languageSwitcherEnabled && localeOptions.length > 1) ||
            (displayConversionEnabled && allowedDisplayCurrencies.length > 1) ? (
              <div className="sf-mobile-switchers">
                {languageSwitcherEnabled && localeOptions.length > 1 ? (
                  <label className="sf-mobile-switcher-field">
                    <span>{t('nav.language')}</span>
                    <select
                      aria-label={`${t('nav.language')} (Mobile)`}
                      className="sf-select"
                      value={locale}
                      onChange={(e) => setLocale(e.target.value)}
                    >
                      {localeOptions.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.nativeName}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {displayConversionEnabled && allowedDisplayCurrencies.length > 1 ? (
                  <label className="sf-mobile-switcher-field">
                    <span>Currency</span>
                    <select
                      aria-label="Display Currency (Mobile)"
                      className="sf-select sf-mono"
                      value={displayCurrency}
                      onChange={(e) => setDisplayCurrency(e.target.value)}
                    >
                      {allowedDisplayCurrencies.map((code) => (
                        <option key={code} value={code}>
                          {code === baseCurrency ? `${code} (Payable)` : `${code} (Est.)`}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
            ) : null}
          </nav>
        ) : null}
      </header>

      <main id="main-content" className="sf-main">
        <div className="sf-container">
          <Outlet />
        </div>
      </main>

      <footer className="sf-footer">
        <div className="sf-container">
          <div className="sf-footer-grid">
            <div>
              <div className="sf-brand" style={{ marginBottom: 12 }}>
                <span className="sf-brand-mark" aria-hidden="true">
                  {brandInitial}
                </span>
                <span>{theme.brandName}</span>
              </div>
              <p style={{ margin: 0, maxWidth: '38ch', lineHeight: 1.6 }}>{theme.footer.tagline}</p>
            </div>

            <div>
              <strong style={{ color: 'var(--sf-text-primary)' }}>{t('footer.shop')}</strong>
              <div className="sf-footer-links">
                <Link to={localizePath('/products')}>{t('footer.allProducts')}</Link>
                <Link to={localizePath('/search')}>{t('footer.searchCatalog')}</Link>
                {categories.slice(0, 4).map((cat) => (
                  <Link key={cat.id} to={localizePath(`/categories/${encodeURIComponent(cat.handle)}`)}>
                    {cat.name}
                  </Link>
                ))}
              </div>
            </div>

            <div>
              <strong style={{ color: 'var(--sf-text-primary)' }}>{t('footer.customerCare')}</strong>
              <div className="sf-footer-links">
                <Link to={localizePath(customer ? '/account' : '/login')}>
                  {customer ? (isVi ? 'Tài khoản của tôi' : 'My Account') : isVi ? 'Đăng nhập / Đăng ký' : 'Sign In / Register'}
                </Link>
                <Link to={localizePath('/cart')}>{t('nav.cart')}</Link>
                <Link to={localizePath('/orders/lookup')}>{t('footer.guestLookup')}</Link>
                <Link to={localizePath('/pages/shipping-policy')}>{isVi ? 'Chính sách giao hàng' : 'Shipping Policy'}</Link>
                <Link to={localizePath('/pages/returns-policy')}>{isVi ? 'Đổi trả & Hoàn tiền' : 'Returns Policy'}</Link>
                <Link to={localizePath('/pages/about')}>{isVi ? 'Về chúng tôi' : 'About Us'}</Link>
                <Link to={localizePath('/privacy')}>{t('footer.privacy')}</Link>
              </div>
            </div>

            {(import.meta.env.DEV || import.meta.env.VITE_ENABLE_THEME_PREVIEW === 'true') && (
              <div>
                <strong style={{ color: 'var(--sf-text-primary)' }}>Storefront Themes</strong>
                <div className="sf-footer-links">
                  {STOREFRONT_THEME_PRESETS.map((p) => (
                    <button
                      key={p.presetId}
                      type="button"
                      onClick={() => setPreviewPreset(p.presetId)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: 0,
                        textAlign: 'left',
                        cursor: 'pointer',
                        color: theme.preset === p.presetId ? 'var(--sf-text-primary)' : 'inherit',
                        fontWeight: theme.preset === p.presetId ? 650 : 400,
                      }}
                    >
                      {p.shortName} - {p.category}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="sf-footer-bottom">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <svg
                width="15"
                height="15"
                viewBox="0 0 64 64"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
                style={{ flexShrink: 0 }}
              >
                <path
                  d="M18 6 H46 L58 18 V38 H51 V21 L43 13 H21 L13 21 V43 L21 51 H37 V58 H18 L6 46 V18 L18 6 Z"
                  fill="currentColor"
                />
                <path
                  d="M22 20 H44 V26.5 H29 V31 H40 V37.5 H29 V45 H22 V20 Z"
                  fill="currentColor"
                />
                <path
                  d="M41.5 41.5 L47 36 L58 47 L52.5 52.5 L47 47 L41.5 52.5 L36 47 L41.5 41.5 Z"
                  fill="#047857"
                />
              </svg>
              <span>© {new Date().getFullYear()} {theme.footer.copyright}. Powered by FERQORA Open Commerce.</span>
            </span>
            {(import.meta.env.DEV || import.meta.env.VITE_ENABLE_THEME_PREVIEW === 'true') && (
              <span className="sf-mono" style={{ fontSize: 12 }}>
                Theme: {theme.themeId} ({theme.preset}) v{theme.themeVersion}
                {theme.isSystemDefault ? ' (default)' : ` r${theme.revision}`}
              </span>
            )}
          </div>
        </div>
      </footer>

      <CartDrawer />
    </div>
  );
}
