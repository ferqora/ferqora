import React, { useCallback, useEffect, useState } from 'react';
import { Barcode, CreditCard, Minus, Plus, Printer, QrCode, ShoppingCart, Trash2 } from 'lucide-react';
import type { Product, VietQrIntentView } from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useAdminI18n } from '../i18n/AdminI18nContext';
import { useToast } from '../../components/ToastContext';
import { extractApiError, type FormattedApiError } from '../../lib/sdk';
import { formatMoney, parseMoneyToMinor } from '../../lib/money';
import { Badge, ErrorBanner, LoadingSkeleton, PageHeader } from '../../components/ui';

interface PosCartLine {
  readonly variantId: string;
  readonly sku: string;
  readonly title: string;
  readonly unitMinor: number;
  readonly quantity: number;
}

export const PosTerminalPage: React.FC = () => {
  const { client, user } = useAuth();
  const { locale, t } = useAdminI18n();
  const { pushToast } = useToast();

  const [products, setProducts] = useState<readonly Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<FormattedApiError | null>(null);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [cart, setCart] = useState<readonly PosCartLine[]>([]);
  const [customerEmail, setCustomerEmail] = useState('walkin@pos.local');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'vietqr' | 'split'>('split');
  const [cashTenderedStr, setCashTenderedStr] = useState('0');
  const [lastReceipt, setLastReceipt] = useState<{
    orderId: string;
    orderNumber: string;
    totalMinor: number;
    cashMinor: number;
    vietqrMinor: number;
    vietqr: VietQrIntentView | null;
    lines: readonly PosCartLine[];
    createdAt: string;
  } | null>(null);

  const currency = user?.store_currency ?? 'VND';
  const isVi = locale === 'vi-VN';

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await client.adminListProducts({ limit: 100 });
      setProducts(res.items);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const addProductToCart = (product: Product, variantIdx = 0) => {
    const v = product.variants[variantIdx];
    if (!v) return;
    const unitMinor = v.price.amount_minor ?? 0;
    setCart((prev) => {
      const existing = prev.find((l) => l.variantId === v.id);
      if (existing) {
        return prev.map((l) =>
          l.variantId === v.id ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [
        ...prev,
        {
          variantId: v.id,
          sku: v.sku,
          title: `${product.title}${v.title ? ` (${v.title})` : ''}`,
          unitMinor,
          quantity: 1,
        },
      ];
    });
  };

  const handleBarcodeScan = (e: React.FormEvent) => {
    e.preventDefault();
    const q = barcodeInput.trim().toLowerCase();
    if (!q) return;
    for (const p of products) {
      const vIdx = p.variants.findIndex(
        (v) => v.sku.toLowerCase() === q || (v.barcode ?? '').toLowerCase() === q
      );
      if (vIdx >= 0) {
        addProductToCart(p, vIdx);
        setBarcodeInput('');
        pushToast(isVi ? `Đã quét: ${p.title}` : `Scanned: ${p.title}`, 'success');
        return;
      }
    }
    pushToast(
      isVi ? `Không tìm thấy mã SKU/Barcode "${barcodeInput}"` : `SKU/Barcode "${barcodeInput}" not found`,
      'danger'
    );
  };

  const subtotalMinor = cart.reduce((acc, l) => acc + l.unitMinor * l.quantity, 0);
  const parsedCashMinor = parseMoneyToMinor(cashTenderedStr || '0', currency) ?? 0;
  const cashMinor =
    paymentMode === 'cash'
      ? subtotalMinor
      : paymentMode === 'vietqr'
        ? 0
        : Math.min(subtotalMinor, Math.max(0, parsedCashMinor));
  const vietqrMinor = Math.max(0, subtotalMinor - cashMinor);

  const updateCartQty = (variantId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((l) => (l.variantId === variantId ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0)
    );
  };

  const handleCheckoutPos = async () => {
    if (cart.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const draft = await client.adminCreateDraftOrder({
        sales_channel: 'pos',
        customer_email: customerEmail.trim() || 'walkin@pos.local',
        customer_phone: customerPhone.trim() || undefined,
        payment_method: vietqrMinor > 0 ? 'vietqr' : 'cod',
        currency,
        shipping_minor: 0,
        notes:
          paymentMode === 'split'
            ? `POS Split: Cash=${cashMinor}, VietQR=${vietqrMinor}`
            : `POS ${paymentMode}`,
        lines: cart.map((l) => ({
          variant_id: l.variantId,
          sku: l.sku,
          title: l.title,
          quantity: l.quantity,
          unit_amount_minor: l.unitMinor,
        })),
      });
      const converted = await client.adminConvertDraftOrder(draft.id);
      const orderId = converted.converted_order_id ?? draft.id;

      let vietqr: VietQrIntentView | null = null;
      if (vietqrMinor > 0 && currency === 'VND') {
        try {
          vietqr = await client.adminCreateOrderVietQr(orderId);
        } catch {
          // VietQR optional if store has not enabled bank transfer yet
        }
      }

      setLastReceipt({
        orderId,
        orderNumber: converted.draft_number,
        totalMinor: subtotalMinor,
        cashMinor,
        vietqrMinor,
        vietqr,
        lines: [...cart],
        createdAt: new Date().toISOString(),
      });
      setCart([]);
      setCashTenderedStr('0');
      pushToast(
        isVi ? 'Đã tạo đơn POS tại quầy thành công!' : 'POS counter sale completed!',
        'success'
      );
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const escapeHtml = (value: string): string =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const handlePrintK80 = () => {
    if (!lastReceipt) return;
    const win = window.open('', '_blank', 'width=360,height=640');
    if (!win) {
      pushToast(
        isVi
          ? 'Trình duyệt đã chặn cửa sổ in hóa đơn. Vui lòng cho phép pop-up.'
          : 'Browser blocked the receipt print window. Please allow pop-ups.',
        'danger'
      );
      return;
    }
    const linesHtml = lastReceipt.lines
      .map(
        (l) =>
          `<tr><td>${escapeHtml(l.title)}<br/><small>${escapeHtml(l.sku)} x${Number(l.quantity)}</small></td><td style="text-align:right">${escapeHtml(
            formatMoney(l.unitMinor * l.quantity, currency)
          )}</td></tr>`
      )
      .join('');
    const storeNameSafe = escapeHtml(user?.store_name ?? 'FERQORA POS');
    const orderNumSafe = escapeHtml(lastReceipt.orderNumber);
    const createdAtSafe = escapeHtml(new Date(lastReceipt.createdAt).toLocaleString());
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"/><title>K80 Receipt</title>
      <style>@page{size:80mm auto;margin:3mm}body{font-family:monospace;width:76mm;font-size:11px;margin:0 auto}table{width:100%;border-collapse:collapse}td{padding:3px 0;border-bottom:1px dashed #ccc}</style>
      </head><body>
      <div style="text-align:center"><strong>${storeNameSafe}</strong><br/>${orderNumSafe}<br/>${createdAtSafe}</div>
      <hr/><table>${linesHtml}</table>
      <p><strong>${isVi ? 'TỔNG CỘNG' : 'TOTAL'}: ${escapeHtml(formatMoney(lastReceipt.totalMinor, currency))}</strong><br/>
      ${isVi ? 'Tiền mặt' : 'Cash'}: ${escapeHtml(formatMoney(lastReceipt.cashMinor, currency))}<br/>
      VietQR: ${escapeHtml(formatMoney(lastReceipt.vietqrMinor, currency))}</p>
      <div style="text-align:center">${isVi ? 'Cảm ơn quý khách!' : 'Thank you!'}</div>
      </body></html>`);
    win.document.close();
    win.print();
  };

  return (
    <div className="stack-lg">
      <PageHeader
        title={t('pos.title')}
        subtitle={t('pos.subtitle')}
        actions={
          <Badge variant="neutral">
            {isVi ? 'Quầy POS Trực tiếp' : 'Live Counter POS'} • {currency}
          </Badge>
        }
      />

      <ErrorBanner error={error} />

      <div className="grid-2" style={{ alignItems: 'start', gap: 20 }}>
        <section className="card stack-md" aria-label={isVi ? 'Danh mục sản phẩm POS' : 'POS Product Catalog'}>
          <form onSubmit={handleBarcodeScan} className="row" style={{ gap: 10 }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <input
                className="input"
                aria-label={isVi ? 'Quét mã vạch hoặc SKU' : 'Scan barcode or SKU'}
                placeholder={
                  isVi
                    ? 'Quét mã vạch / nhập mã SKU rồi nhấn Enter...'
                    : 'Scan barcode or type SKU and press Enter...'
                }
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary">
              <Barcode size={14} aria-hidden="true" />
              {isVi ? 'Quét' : 'Scan'}
            </button>
          </form>

          {loading ? (
            <LoadingSkeleton rows={5} />
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))',
                gap: 12,
              }}
            >
              {products.flatMap((p) =>
                p.variants.map((v, vIdx) => (
                  <button
                    key={v.id}
                    type="button"
                    className="pos-product-tile"
                    onClick={() => addProductToCart(p, vIdx)}
                  >
                    <strong style={{ fontSize: '0.86rem', lineHeight: 1.35 }}>
                      {p.title}
                      {p.variants.length > 1 ? ` (${v.title})` : ''}
                    </strong>
                    <span className="muted mono" style={{ fontSize: '0.75rem' }}>
                      {v.sku}
                    </span>
                    <span className="mono" style={{ fontWeight: 700, color: 'var(--brand-primary)', marginTop: 'auto' }}>
                      {formatMoney(v.price.amount_minor ?? 0, v.price.currency ?? currency)}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </section>

        <section className="card stack-md" aria-label={isVi ? 'Giỏ hàng & Thanh toán tại quầy' : 'POS Cart & Checkout'}>
          <div className="row-between">
            <h3 className="row" style={{ gap: 8, fontSize: '0.96rem' }}>
              <ShoppingCart size={16} aria-hidden="true" />
              {isVi ? 'Giỏ hàng tại quầy' : 'Counter Cart'} ({cart.length})
            </h3>
            {cart.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setCart([])}
              >
                <Trash2 size={14} aria-hidden="true" />
                {isVi ? 'Xóa giỏ' : 'Clear'}
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <p className="muted">
              {isVi
                ? 'Chọn sản phẩm bên trái hoặc quét mã vạch để bắt đầu bán tại quầy.'
                : 'Tap products on the left or scan a barcode to start a counter sale.'}
            </p>
          ) : (
            <div className="stack-sm">
              {cart.map((l) => (
                <div key={l.variantId} className="row-between" style={{ padding: '6px 0', borderBottom: '1px solid var(--border-subtle)', gap: 8 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>{l.title}</div>
                    <div className="muted mono" style={{ fontSize: '0.74rem' }}>
                      {l.sku} • {formatMoney(l.unitMinor, currency)}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-label={`Decrease quantity for ${l.sku}`}
                      onClick={() => updateCartQty(l.variantId, -1)}
                    >
                      <Minus size={12} aria-hidden="true" />
                    </button>
                    <span className="mono" style={{ minWidth: 24, textAlign: 'center', fontWeight: 600 }}>
                      {l.quantity}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-label={`Increase quantity for ${l.sku}`}
                      onClick={() => updateCartQty(l.variantId, 1)}
                    >
                      <Plus size={12} aria-hidden="true" />
                    </button>
                  </div>
                  <strong className="mono" style={{ minWidth: 78, textAlign: 'right' }}>
                    {formatMoney(l.unitMinor * l.quantity, currency)}
                  </strong>
                </div>
              ))}
            </div>
          )}

          <div className="grid-2">
            <div className="field">
              <label className="label">{isVi ? 'Email khách' : 'Customer Email'}</label>
              <input
                className="input"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="label">{isVi ? 'SĐT (tùy chọn)' : 'Phone (optional)'}</label>
              <input
                className="input"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label className="label">{isVi ? 'Hình thức thanh toán' : 'Payment Method'}</label>
            <select
              className="select"
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as 'cash' | 'vietqr' | 'split')}
            >
              <option value="split">
                {isVi ? 'Hỗn hợp (Tiền mặt + VietQR)' : 'Split (Cash + VietQR)'}
              </option>
              <option value="cash">{isVi ? 'Tiền mặt 100%' : '100% Cash'}</option>
              <option value="vietqr">{isVi ? 'VietQR 100%' : '100% VietQR'}</option>
            </select>
          </div>

          {paymentMode === 'split' && (
            <div className="field">
              <label className="label">
                {isVi
                  ? `Tiền mặt khách đưa (${currency}, phần còn lại quét VietQR)`
                  : `Cash portion (${currency}, remainder via VietQR)`}
              </label>
              <input
                className="input mono"
                inputMode="decimal"
                value={cashTenderedStr}
                onChange={(e) => setCashTenderedStr(e.target.value)}
              />
            </div>
          )}

          <div
            className="stack-sm"
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-sm)',
              padding: '14px 16px',
            }}
          >
            <div className="row-between">
              <span>{isVi ? 'Tổng cộng:' : 'Total:'}</span>
              <strong className="mono" style={{ fontSize: '1.12rem' }}>
                {formatMoney(subtotalMinor, currency)}
              </strong>
            </div>
            <div className="row-between muted" style={{ fontSize: '0.82rem' }}>
              <span>{isVi ? 'Tiền mặt:' : 'Cash:'}</span>
              <span className="mono">{formatMoney(cashMinor, currency)}</span>
            </div>
            <div className="row-between muted" style={{ fontSize: '0.82rem' }}>
              <span>VietQR:</span>
              <span className="mono">{formatMoney(vietqrMinor, currency)}</span>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%', minHeight: 40 }}
            disabled={cart.length === 0 || submitting}
            onClick={() => void handleCheckoutPos()}
          >
            <CreditCard size={15} aria-hidden="true" />
            {submitting
              ? isVi
                ? 'Đang tạo đơn...'
                : 'Processing...'
              : isVi
                ? 'Hoàn tất & Tạo mã QR / Bill K80'
                : 'Complete Sale & Print K80 Receipt'}
          </button>

          {lastReceipt && (
            <div className="card stack-sm" style={{ border: '1px solid var(--brand-primary)' }}>
              <div className="row-between">
                <strong>
                  {isVi ? 'Hóa đơn gần nhất' : 'Last Receipt'}: {lastReceipt.orderNumber}
                </strong>
                <button type="button" className="btn btn-secondary btn-sm" onClick={handlePrintK80}>
                  <Printer size={14} aria-hidden="true" />
                  {isVi ? 'In Bill K80' : 'Print K80'}
                </button>
              </div>
              {lastReceipt.vietqr && (
                <div className="row" style={{ gap: 12, alignItems: 'center' }}>
                  <img
                    src={lastReceipt.vietqr.qr_image_url}
                    alt={`VietQR ${lastReceipt.vietqr.transfer_code}`}
                    style={{ width: 112, height: 112, borderRadius: 6, background: '#fff' }}
                  />
                  <div className="stack-sm" style={{ fontSize: '0.82rem' }}>
                    <span className="row" style={{ gap: 4 }}>
                      <QrCode size={14} aria-hidden="true" />
                      <strong>{lastReceipt.vietqr.transfer_code}</strong>
                    </span>
                    <span className="mono">
                      {formatMoney(lastReceipt.vietqr.amount_minor, lastReceipt.vietqr.currency)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
