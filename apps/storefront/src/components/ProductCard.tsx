import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Download, Package, Plus } from 'lucide-react';
import type { Product } from '@ferqora/sdk';
import { PriceDisplay } from './PriceDisplay';
import { safeImageUrl } from '../lib/safeText';
import { computeDiscountPercent } from '../lib/money';
import { useCart } from '../features/cart/CartContext';
import { useI18n } from '../features/i18n/I18nContext';
import { useStorefront } from '../features/theme/ThemeContext';

export function ProductCard({
  product,
  locale = 'en-US',
}: {
  readonly product: Product;
  readonly locale?: string;
}): React.JSX.Element {
  const { theme } = useStorefront();
  const { localizePath } = useI18n();
  const { addItem, mutating } = useCart();
  const [quickAdded, setQuickAdded] = useState(false);

  const primaryVariant = product.variants[0];
  const primaryMedia = product.media?.[0];
  const secondaryMedia = product.media?.[1];
  const imageUrl = safeImageUrl(primaryMedia?.url);
  const secondaryImageUrl = safeImageUrl(secondaryMedia?.url);
  const allDigital =
    product.variants.length > 0 && product.variants.every((v) => !v.requires_shipping);
  const anySellable = product.variants.some((v) => v.available_for_sale);
  const discountPct = primaryVariant
    ? computeDiscountPercent(primaryVariant.price, primaryVariant.compare_at_price)
    : null;
  const canQuickAdd =
    theme.components.quickAdd &&
    product.variants.length === 1 &&
    Boolean(primaryVariant?.available_for_sale);

  const handleQuickAdd = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!primaryVariant || !primaryVariant.available_for_sale) return;
    const ok = await addItem(primaryVariant.id, 1, true);
    if (ok) {
      setQuickAdded(true);
      window.setTimeout(() => setQuickAdded(false), 1800);
    }
  };

  return (
    <article className="sf-product-card" data-testid={`product-card-${product.handle}`}>
      <div className="sf-product-media">
        <Link
          to={localizePath(`/products/${encodeURIComponent(product.handle)}`)}
          style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          aria-label={`View ${product.title}`}
        >
          {imageUrl ? (
            <>
              <img
                src={imageUrl}
                alt={primaryMedia?.alt_text || product.title}
                className="sf-media-primary"
                loading="lazy"
                width={primaryMedia?.width_px ?? undefined}
                height={primaryMedia?.height_px ?? undefined}
              />
              {secondaryImageUrl ? (
                <img
                  src={secondaryImageUrl}
                  alt={secondaryMedia?.alt_text || `${product.title} alternate view`}
                  className="sf-media-secondary"
                  loading="lazy"
                />
              ) : null}
            </>
          ) : (
            <div className="sf-product-placeholder">
              {allDigital ? (
                <Download size={32} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Package size={32} strokeWidth={1.5} aria-hidden="true" />
              )}
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                {allDigital ? 'Digital Edition' : product.variants[0]?.sku ?? product.handle}
              </span>
            </div>
          )}
        </Link>

        <div className="sf-media-badges">
          {discountPct ? (
            <span className="sf-badge sf-badge-sale">-{discountPct}%</span>
          ) : null}
          {allDigital ? (
            <span className="sf-badge sf-badge-brand">Instant Digital</span>
          ) : !anySellable ? (
            <span className="sf-badge sf-badge-danger">Sold out</span>
          ) : null}
        </div>

        {canQuickAdd ? (
          <div className="sf-quick-add-wrap">
            <button
              type="button"
              className="sf-quick-add-btn"
              disabled={mutating}
              onClick={(e) => void handleQuickAdd(e)}
              data-testid={`quick-add-${product.handle}`}
            >
              {quickAdded ? (
                <>
                  <Check size={14} aria-hidden="true" />
                  Added
                </>
              ) : (
                <>
                  <Plus size={14} aria-hidden="true" />
                  Quick Add
                </>
              )}
            </button>
          </div>
        ) : null}
      </div>

      <div className="sf-product-body">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {allDigital ? (
            <span className="sf-badge sf-badge-brand">Digital</span>
          ) : anySellable ? (
            <span className="sf-badge sf-badge-success">In stock</span>
          ) : (
            <span className="sf-badge sf-badge-danger">Out of stock</span>
          )}
          {product.variants.length > 1 ? (
            <span className="sf-badge sf-badge-neutral">{product.variants.length} options</span>
          ) : null}
        </div>

        <h3 className="sf-product-title">
          <Link to={localizePath(`/products/${encodeURIComponent(product.handle)}`)}>{product.title}</Link>
        </h3>

        {product.subtitle ? (
          <p className="sf-product-meta" style={{ margin: 0 }}>
            {product.subtitle}
          </p>
        ) : null}

        <div style={{ marginTop: 'auto', paddingTop: 6 }}>
          {primaryVariant ? (
            <PriceDisplay
              price={primaryVariant.price}
              compareAt={primaryVariant.compare_at_price}
              locale={locale}
            />
          ) : (
            <span className="sf-product-meta">Unavailable</span>
          )}
        </div>
      </div>
    </article>
  );
}
