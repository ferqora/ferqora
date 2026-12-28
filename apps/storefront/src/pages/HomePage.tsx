import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Download, Lock, ShieldCheck, Sparkles, Truck } from 'lucide-react';
import type { Category, Product } from '@ferqora/sdk';
import { useStorefront } from '../features/theme/ThemeContext';
import { useI18n } from '../features/i18n/I18nContext';
import { ProductCard } from '../components/ProductCard';
import { EmptyState, ErrorState, ProductGridSkeleton } from '../components/States';
import { formatStorefrontError } from '../lib/sdk';
import { safeImageUrl } from '../lib/safeText';
import { applySeoMetadata, buildWebSiteJsonLd } from '../lib/seo';

export default function HomePage(): React.JSX.Element {
  const { client, config, configReady, theme, homeSections, categories } = useStorefront();
  const { locale, localizePath } = useI18n();
  const isVi = locale.startsWith('vi');
  const [products, setProducts] = useState<readonly Product[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    applySeoMetadata({
      title: `${theme.brandName} — Online Storefront`,
      description: theme.hero.subheading,
      canonicalPath: '/',
      ogType: 'website',
      ogImage: theme.hero.imageUrl,
      jsonLd: buildWebSiteJsonLd(theme.brandName, origin, config.defaultLocale),
      locale,
      defaultLocale: config.defaultLocale,
    });
  }, [config.defaultLocale, locale, theme.brandName, theme.hero.imageUrl, theme.hero.subheading]);

  const loadFeatured = useCallback(async () => {
    if (!configReady) return;
    setLoading(true);
    setError(null);
    try {
      const page = await client.listProducts({
        limit: 12,
        sort: 'newest',
        locale,
        ...(selectedCategory ? { category: selectedCategory } : {}),
      });
      setProducts(page.items);
    } catch (err) {
      setError(formatStorefrontError(err).message);
    } finally {
      setLoading(false);
    }
  }, [client, configReady, locale, selectedCategory]);

  useEffect(() => {
    void loadFeatured();
  }, [loadFeatured]);

  const sectionsToRender = useMemo(
    () => (homeSections.length > 0 ? homeSections : [{ id: 'sec-hero', type: 'hero', enabled: true }, { id: 'sec-cat', type: 'category_grid', enabled: true }, { id: 'sec-feat', type: 'featured_products', enabled: true }]),
    [homeSections]
  );

  const renderSection = (secType: string, key: string): React.ReactNode => {
    switch (secType) {
      case 'hero':
        return (
          <section key={key} className="sf-hero" aria-label="Featured storefront banner" data-testid="storefront-hero">
            <div>
              <span className="sf-eyebrow">{theme.hero.eyebrow}</span>
              <h1>{theme.hero.heading}</h1>
              <p>{theme.hero.subheading}</p>
              <div className="sf-hero-actions">
                <Link to={localizePath(theme.hero.ctaHref)} className="sf-btn sf-btn-primary">
                  {theme.hero.ctaLabel}
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <Link to={localizePath(theme.hero.secondaryCtaHref)} className="sf-btn sf-btn-secondary">
                  {theme.hero.secondaryCtaLabel}
                </Link>
              </div>
            </div>

            <div className={`sf-hero-visual ${theme.hero.imageUrl ? '' : 'sf-hero-visual-padded'}`}>
              {theme.hero.imageUrl ? (
                <img
                  src={theme.hero.imageUrl}
                  alt={theme.hero.heading}
                  className="sf-hero-image"
                />
              ) : (
                <>
                  <div className="sf-trust-item">
                    <span className="sf-trust-icon" aria-hidden="true">
                      <ShieldCheck size={18} />
                    </span>
                    <div>
                      <strong>{isVi ? 'Giá minh bạch từ máy chủ' : 'Authoritative Server Pricing'}</strong>
                      <div style={{ color: 'var(--sf-text-secondary)', fontSize: 13 }}>
                        {isVi
                          ? 'Báo giá chính xác đến từng đồng, không phí ẩn khi thanh toán.'
                          : 'Exact minor-unit quotes verified at checkout with zero hidden markups.'}
                      </div>
                    </div>
                  </div>
                  <div className="sf-trust-item">
                    <span className="sf-trust-icon" aria-hidden="true">
                      <Truck size={18} />
                    </span>
                    <div>
                      <strong>Physical &amp; Instant Digital Goods</strong>
                      <div style={{ color: 'var(--sf-text-secondary)', fontSize: 13 }}>
                        Live regional shipping rates for parcels; instant fulfillment for digital editions.
                      </div>
                    </div>
                  </div>
                  <div className="sf-trust-item">
                    <span className="sf-trust-icon" aria-hidden="true">
                      <Lock size={18} />
                    </span>
                    <div>
                      <strong>Privacy-First Guest Checkout</strong>
                      <div style={{ color: 'var(--sf-text-secondary)', fontSize: 13 }}>
                        No account required — track orders anytime with a single-order cryptographic token.
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>
        );

      case 'category_grid':
        if (categories.length === 0) return null;
        return (
          <section key={key} className="sf-section" aria-labelledby="home-categories-heading">
            <div className="sf-section-header">
              <div>
                <h2 id="home-categories-heading">Browse Categories</h2>
                <p className="sf-section-subtitle">
                  Explore curated physical goods, everyday carry, and instant digital releases.
                </p>
              </div>
              <Link to={localizePath('/products')} className="sf-link-accent">
                {isVi ? 'Xem tất cả sản phẩm' : 'View all products'}
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
            <div className="sf-category-strip">
              {categories.map((cat) => {
                const rawImg = (cat as Category & { readonly image_url?: string | null }).image_url;
                const coverUrl = safeImageUrl(rawImg);
                return (
                  <Link
                    key={cat.id}
                    to={localizePath(`/categories/${encodeURIComponent(cat.handle)}`)}
                    className="sf-category-card"
                    data-testid={`category-card-${cat.handle}`}
                  >
                    {coverUrl ? (
                      <div className="sf-category-cover">
                        <img src={coverUrl} alt={cat.name} loading="lazy" />
                      </div>
                    ) : null}
                    <div className="sf-category-body">
                      <strong>{cat.name}</strong>
                      <span>{cat.description || (isVi ? 'Khám phá sản phẩm' : 'Explore curated items')}</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        );

      case 'featured_products':
      case 'product_grid':
        return (
          <section key={key} className="sf-section" aria-labelledby="home-featured-heading">
            <div className="sf-section-header">
              <div>
                <h2 id="home-featured-heading">Featured Products</h2>
                <p className="sf-section-subtitle">
                  Live warehouse availability and server-authoritative pricing.
                </p>
              </div>
              <Link to={localizePath('/products')} className="sf-link-accent">
                {isVi ? 'Xem toàn bộ danh mục' : 'Shop full catalog'}
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>

            {categories.length > 0 ? (
              <div className="sf-pill-group" style={{ marginBottom: 20 }} role="group" aria-label="Filter featured products">
                <button
                  type="button"
                  className={`sf-pill ${selectedCategory === '' ? 'sf-pill-active' : ''}`}
                  aria-pressed={selectedCategory === ''}
                  onClick={() => setSelectedCategory('')}
                >
                  All
                </button>
                {categories.slice(0, 5).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`sf-pill ${selectedCategory === cat.handle ? 'sf-pill-active' : ''}`}
                    aria-pressed={selectedCategory === cat.handle}
                    onClick={() => setSelectedCategory(cat.handle)}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            ) : null}

            {loading ? (
              <ProductGridSkeleton count={4} />
            ) : error ? (
              <ErrorState title="Could not load products" message={error} onRetry={() => void loadFeatured()} />
            ) : products.length === 0 ? (
              <EmptyState
                title="No published products yet"
                description="Once the store publishes active products, they will appear here automatically."
                action={
                  <Link to={localizePath('/orders/lookup')} className="sf-btn sf-btn-secondary">
                    <CheckCircle2 size={16} aria-hidden="true" />
                    {isVi ? 'Tra cứu đơn hàng' : 'Track an existing order'}
                  </Link>
                }
              />
            ) : (
              <div className="sf-product-grid" data-testid="featured-product-grid">
                {products.map((product) => (
                  <ProductCard key={product.id} product={product} locale={locale} />
                ))}
              </div>
            )}
          </section>
        );

      case 'editorial_banner':
        return (
          <section key={key} className="sf-section" aria-label="Brand story banner">
            <div className="sf-editorial-banner">
              {theme.editorial.imageUrl ? (
                <div className="sf-editorial-media">
                  <img src={theme.editorial.imageUrl} alt={theme.editorial.heading} loading="lazy" />
                </div>
              ) : null}
              <div className="sf-editorial-copy">
                <span className="sf-eyebrow" style={{ marginBottom: 0 }}>
                  {theme.editorial.eyebrow}
                </span>
                <h2 style={{ fontSize: 'clamp(22px, 2.8vw, 32px)' }}>{theme.editorial.heading}</h2>
                <p style={{ margin: 0, color: 'var(--sf-text-secondary)', lineHeight: 1.65 }}>
                  {theme.editorial.body}
                </p>
                <Link to={localizePath(theme.editorial.ctaHref)} className="sf-btn sf-btn-primary">
                  {theme.editorial.ctaLabel}
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </section>
        );

      case 'rich_text':
        return (
          <section key={key} className="sf-section" aria-label="Storefront guarantees">
            <div className="sf-section-header">
              <div>
                <h2>{theme.richText.heading}</h2>
                <p className="sf-section-subtitle">{theme.richText.body}</p>
              </div>
            </div>
            <div className="sf-values-grid">
              <div className="sf-value-card">
                <span className="sf-trust-icon" aria-hidden="true">
                  <ShieldCheck size={18} />
                </span>
                <strong>Server-Authoritative Pricing</strong>
                <span style={{ fontSize: 13.5, color: 'var(--sf-text-secondary)' }}>
                  Exact integer minor-unit totals verified on every checkout quote.
                </span>
              </div>
              <div className="sf-value-card">
                <span className="sf-trust-icon" aria-hidden="true">
                  <Truck size={18} />
                </span>
                <strong>Fast Regional Dispatch</strong>
                <span style={{ fontSize: 13.5, color: 'var(--sf-text-secondary)' }}>
                  Real-time multi-warehouse stock allocation and tracked parcel delivery.
                </span>
              </div>
              <div className="sf-value-card">
                <span className="sf-trust-icon" aria-hidden="true">
                  <Download size={18} />
                </span>
                <strong>Instant Digital Fulfillment</strong>
                <span style={{ fontSize: 13.5, color: 'var(--sf-text-secondary)' }}>
                  Digital guides and editions deliver immediately with zero shipping fees.
                </span>
              </div>
              <div className="sf-value-card">
                <span className="sf-trust-icon" aria-hidden="true">
                  <Sparkles size={18} />
                </span>
                <strong>Privacy-First Checkout</strong>
                <span style={{ fontSize: 13.5, color: 'var(--sf-text-secondary)' }}>
                  Shop smoothly as a guest with single-order cryptographic tracking tokens.
                </span>
              </div>
            </div>
          </section>
        );

      default:
        return null;
    }
  };

  return <div>{sectionsToRender.map((sec) => renderSection(sec.type, sec.id))}</div>;
}
