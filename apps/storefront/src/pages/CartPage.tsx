import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ShoppingBag, Truck } from 'lucide-react';
import type { StorefrontShippingQuoteOption } from '@ferqora/sdk';
import { useCart } from '../features/cart/CartContext';
import { useI18n } from '../features/i18n/I18nContext';
import { useStorefront } from '../features/theme/ThemeContext';
import { CartLineItem } from '../components/CartLineItem';
import { PromotionCodeInput } from '../components/PromotionCodeInput';
import { EmptyState } from '../components/States';
import { formatMoney } from '../lib/money';
import { applySeoMetadata } from '../lib/seo';

export default function CartPage(): React.JSX.Element {
  const { client, theme } = useStorefront();
  const { locale, localizePath } = useI18n();
  const isVi = locale.startsWith('vi');
  const {
    cart,
    cartToken,
    loading,
    mutating,
    error,
    requiresShipping,
    updateLineQuantity,
    removeLine,
    applyCoupon,
    removeCoupon,
  } = useCart();

  const [estCountry, setEstCountry] = useState(isVi ? 'VN' : 'US');
  const [estQuotes, setEstQuotes] = useState<readonly StorefrontShippingQuoteOption[] | null>(null);
  const [estLoading, setEstLoading] = useState(false);
  const [estError, setEstError] = useState<string | null>(null);

  useEffect(() => {
    applySeoMetadata({
      title: `Shopping Cart | ${theme.brandName}`,
      description: 'Review your items and promotion codes before checkout.',
      canonicalPath: '/cart',
    });
  }, [theme.brandName]);

  const handleEstimateShipping = async () => {
    if (!cart || !requiresShipping) return;
    setEstLoading(true);
    setEstError(null);
    try {
      const res = await client.quoteShippingOptions(
        {
          cart_id: cart.id,
          shipping_address: {
            full_name: 'Estimator',
            line1: '100 Main St',
            city: estCountry === 'VN' ? 'Ho Chi Minh City' : 'New York',
            postal_code: estCountry === 'VN' ? '700000' : '10001',
            country_code: estCountry,
          },
        },
        cartToken ?? undefined
      );
      setEstQuotes(res.eligible_quotes ?? []);
    } catch (e) {
      setEstQuotes(null);
      setEstError(e instanceof Error ? e.message : 'Unable to estimate shipping for this country.');
    } finally {
      setEstLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="sf-card" aria-busy="true">
        <div className="sf-skeleton" style={{ height: 28, width: 220, marginBottom: 16 }} />
        <div className="sf-skeleton" style={{ height: 72, width: '100%' }} />
      </div>
    );
  }

  if (!cart || cart.lines.length === 0) {
    return (
      <div>
        <h1 style={{ fontSize: 'clamp(24px, 3vw, 32px)', marginBottom: 20 }}>
          {isVi ? 'Giỏ hàng' : 'Shopping Cart'}
        </h1>
        <EmptyState
          title={isVi ? 'Giỏ hàng của bạn đang trống' : 'Your shopping cart is empty'}
          description={
            isVi
              ? 'Khám phá danh mục sản phẩm để thêm hàng hóa vật lý hoặc sản phẩm số vào giỏ.'
              : 'Explore our catalog to discover physical goods and instant digital editions.'
          }
          action={
            <Link to={localizePath('/products')} className="sf-btn sf-btn-primary">
              <ShoppingBag size={16} aria-hidden="true" />
              {isVi ? 'Tiếp tục mua sắm' : 'Continue shopping'}
            </Link>
          }
        />
      </div>
    );
  }

  const netSubtotalMinor = Math.max(0, cart.subtotal.amount_minor - cart.discount_total.amount_minor);

  return (
    <div>
      <nav className="sf-breadcrumbs" aria-label="Breadcrumb">
        <Link to={localizePath('/')}>{isVi ? 'Trang chủ' : 'Home'}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{isVi ? 'Giỏ hàng' : 'Shopping Cart'}</span>
      </nav>

      <h1 style={{ fontSize: 'clamp(24px, 3vw, 32px)', marginBottom: 22 }}>
        {isVi ? 'Giỏ hàng' : 'Shopping Cart'}
      </h1>

      {error ? (
        <div className="sf-alert sf-alert-error" role="alert" style={{ marginBottom: 18 }}>
          {error}
        </div>
      ) : null}

      <div className="sf-split-layout">
        <section className="sf-card" aria-label="Cart items">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {cart.lines.map((line) => (
              <CartLineItem
                key={line.id}
                line={line}
                locale={locale}
                disabled={mutating}
                onUpdateQty={(id, nextQty) => void updateLineQuantity(id, nextQty)}
                onRemove={(id) => void removeLine(id)}
              />
            ))}
          </div>

          <div style={{ marginTop: 18, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <Link to={localizePath('/products')} className="sf-btn sf-btn-secondary">
              {isVi ? 'Tiếp tục mua sắm' : 'Continue shopping'}
            </Link>
            <span className="sf-badge sf-badge-neutral">
              {requiresShipping
                ? isVi
                  ? 'Có sản phẩm cần giao vận'
                  : 'Contains shippable items'
                : isVi
                  ? 'Chỉ gồm sản phẩm số · Không cần giao hàng'
                  : 'Digital-only cart · No shipping required'}
            </span>
          </div>
        </section>

        <aside className="sf-card" aria-label="Cart summary" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h2 style={{ fontSize: 19 }}>{isVi ? 'Tóm tắt đơn hàng' : 'Order Summary'}</h2>

          <PromotionCodeInput
            appliedCode={cart.coupon_code}
            disabled={mutating}
            onApply={applyCoupon}
            onRemove={removeCoupon}
          />

          {requiresShipping && (
            <div
              style={{
                padding: 12,
                borderRadius: 8,
                border: '1px solid var(--sf-border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
              data-testid="cart-shipping-estimator"
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
                <Truck size={14} aria-hidden="true" />
                <span>{isVi ? 'Ước tính phí vận chuyển' : 'Estimate Shipping'}</span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <select
                  className="sf-select"
                  aria-label={isVi ? 'Quốc gia giao hàng' : 'Shipping country'}
                  value={estCountry}
                  onChange={(e) => setEstCountry(e.target.value)}
                  style={{ flex: 1 }}
                >
                  <option value="US">United States (US)</option>
                  <option value="VN">Vietnam (VN)</option>
                  <option value="SG">Singapore (SG)</option>
                  <option value="GB">United Kingdom (GB)</option>
                  <option value="DE">Germany (DE)</option>
                  <option value="JP">Japan (JP)</option>
                  <option value="AU">Australia (AU)</option>
                  <option value="CA">Canada (CA)</option>
                </select>
                <button
                  type="button"
                  className="sf-btn sf-btn-secondary sf-btn-sm"
                  disabled={estLoading}
                  onClick={() => void handleEstimateShipping()}
                >
                  {estLoading ? '...' : isVi ? 'Tính phí' : 'Estimate'}
                </button>
              </div>
              {estError && (
                <div style={{ fontSize: 12, color: 'var(--sf-danger-text)' }}>{estError}</div>
              )}
              {estQuotes && estQuotes.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                  {estQuotes.map((q) => (
                    <div key={`${q.method_code}-${q.rate_id}`} style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>{q.method_name}</span>
                      <strong className="sf-tabular">{formatMoney(q.effective_amount, locale)}</strong>
                    </div>
                  ))}
                </div>
              )}
              {estQuotes && estQuotes.length === 0 && (
                <div style={{ fontSize: 12, color: 'var(--sf-text-secondary)' }}>
                  {isVi ? 'Chưa có phương thức giao hàng cho quốc gia này.' : 'No shipping methods configured for this destination.'}
                </div>
              )}
            </div>
          )}

          <div>
            <div className="sf-summary-row">
              <span>{isVi ? 'Tạm tính' : 'Subtotal'}</span>
              <span className="sf-tabular" style={{ fontWeight: 600 }} data-testid="cart-subtotal">
                {formatMoney(cart.subtotal, locale)}
              </span>
            </div>
            {cart.discount_total.amount_minor > 0 ? (
              <div className="sf-summary-row" style={{ color: 'var(--sf-success-text)' }}>
                <span>Discount{cart.coupon_code ? ` (${cart.coupon_code})` : ''}</span>
                <span className="sf-tabular" style={{ fontWeight: 600 }} data-testid="cart-discount">
                  -{formatMoney(cart.discount_total, locale)}
                </span>
              </div>
            ) : null}
            <div className="sf-summary-row">
              <span>Shipping</span>
              <span style={{ color: 'var(--sf-text-secondary)' }}>
                {requiresShipping ? 'Calculated at checkout' : 'Free (Digital)'}
              </span>
            </div>
            <div className="sf-summary-row">
              <span>Taxes</span>
              <span style={{ color: 'var(--sf-text-secondary)' }}>Calculated at checkout</span>
            </div>
            <div className="sf-summary-row sf-summary-total">
              <span>Estimated Pre-Tax Total</span>
              <span className="sf-tabular" data-testid="cart-estimated-total">
                {formatMoney({ amount_minor: netSubtotalMinor, currency: cart.currency }, locale)}
              </span>
            </div>
          </div>

          <Link
            to={localizePath('/checkout')}
            className="sf-btn sf-btn-primary sf-btn-full"
            data-testid="cart-proceed-checkout"
          >
            {isVi ? 'Tiến hành thanh toán' : 'Proceed to Checkout'}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </aside>
      </div>
    </div>
  );
}
