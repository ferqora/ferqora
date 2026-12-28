import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Plus, RefreshCw, ShoppingBag, Trash2 } from 'lucide-react';
import type { DraftOrderView, Product } from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useAdminI18n } from '../i18n/AdminI18nContext';
import { useToast } from '../../components/ToastContext';
import { extractApiError, type FormattedApiError } from '../../lib/sdk';
import { formatDateTime, formatMoney, parseMoneyToMinor } from '../../lib/money';
import {
  Badge,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  ResponsiveTable,
  StatusBadge,
} from '../../components/ui';

export const DraftOrdersPage: React.FC = () => {
  const { client, user } = useAuth();
  const { t, locale } = useAdminI18n();
  const { pushToast } = useToast();

  const [drafts, setDrafts] = useState<readonly DraftOrderView[]>([]);
  const [products, setProducts] = useState<readonly Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<FormattedApiError | null>(null);

  const defaultCurrency = user?.store_currency ?? 'VND';
  const [salesChannel, setSalesChannel] = useState('zalo');
  const [paymentMethod, setPaymentMethod] = useState('vietqr');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shippingInput, setShippingInput] = useState('0');
  const [selectedVariantId, setSelectedVariantId] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitPriceInput, setUnitPriceInput] = useState(defaultCurrency === 'VND' ? '250000' : '25.00');
  const [draftLines, setDraftLines] = useState<
    { variant_id?: string; title: string; sku: string; quantity: number; unit_amount_minor: number }[]
  >([]);
  const [notes, setNotes] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [draftRes, prodRes] = await Promise.all([
        client.adminListDraftOrders(50),
        client.adminListProducts({ limit: 50 }).catch(() => ({ items: [] as Product[] })),
      ]);
      setDrafts(draftRes.items);
      setProducts(prodRes.items);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const onAddDraftLine = () => {
    const qty = Number.parseInt(quantity, 10);
    const unitMinor = parseMoneyToMinor(unitPriceInput, currency);
    if (!Number.isFinite(qty) || qty <= 0 || unitMinor === null) return;
    let resolvedTitle = customTitle.trim() || 'Quick Item';
    let resolvedSku = 'QUICK-01';
    if (selectedVariantId) {
      for (const p of products) {
        const found = (p.variants ?? []).find((v) => v.id === selectedVariantId);
        if (found) {
          resolvedTitle = `${p.title} (${found.title})`;
          resolvedSku = found.sku;
          break;
        }
      }
    }
    setDraftLines((prev) => [
      ...prev,
      {
        ...(selectedVariantId ? { variant_id: selectedVariantId } : {}),
        title: resolvedTitle,
        sku: resolvedSku,
        quantity: qty,
        unit_amount_minor: unitMinor,
      },
    ]);
    setSelectedVariantId('');
    setCustomTitle('');
    setQuantity('1');
  };

  const onCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number.parseInt(quantity, 10);
    const unitMinor = parseMoneyToMinor(unitPriceInput, currency);
    const shipMinor = parseMoneyToMinor(shippingInput || '0', currency) ?? 0;

    const linesToSubmit =
      draftLines.length > 0
        ? draftLines
        : Number.isFinite(qty) && qty > 0 && unitMinor !== null
          ? [
              {
                ...(selectedVariantId ? { variant_id: selectedVariantId } : {}),
                ...(!selectedVariantId
                  ? { title: customTitle.trim() || 'Quick Item', sku: 'QUICK-01' }
                  : {}),
                quantity: qty,
                unit_amount_minor: unitMinor,
              },
            ]
          : [];

    if (!customerEmail.trim() || linesToSubmit.length === 0) {
      setError(
        extractApiError(
          new Error(
            locale === 'vi-VN'
              ? 'Vui lòng nhập email khách hàng và ít nhất 1 sản phẩm hợp lệ.'
              : 'Please enter customer email and at least one valid line item.'
          )
        )
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const created = await client.adminCreateDraftOrder({
        sales_channel: salesChannel,
        payment_method: paymentMethod,
        currency,
        customer_email: customerEmail.trim(),
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        shipping_minor: shipMinor,
        notes: notes.trim(),
        lines: linesToSubmit,
      });
      pushToast(
        locale === 'vi-VN'
          ? `Đã tạo đơn nháp ${created.draft_number}`
          : `Created draft order ${created.draft_number}`,
        'success'
      );
      setCustomerEmail('');
      setCustomerName('');
      setCustomerPhone('');
      setCustomTitle('');
      setDraftLines([]);
      setNotes('');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const onDeleteDraft = async (draftId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await client.adminDeleteDraftOrder(draftId);
      pushToast(
        locale === 'vi-VN' ? 'Đã xóa đơn nháp.' : 'Draft order deleted.',
        'default'
      );
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const onConvert = async (draftId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const converted = await client.adminConvertDraftOrder(draftId);
      pushToast(
        locale === 'vi-VN'
          ? `Đã chốt đơn nháp ${converted.draft_number} thành đơn chính thức!`
          : `Converted draft ${converted.draft_number} into a live order!`,
        'success'
      );
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="stack-lg">
      <PageHeader
        title={t('draft.title')}
        subtitle={t('draft.subtitle')}
        actions={
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            <RefreshCw size={14} aria-hidden="true" />
            {locale === 'vi-VN' ? 'Tải lại' : 'Refresh'}
          </button>
        }
      />

      <ErrorBanner error={error} onRetry={() => void load()} />

      <form className="card stack" onSubmit={onCreate}>
        <div className="row" style={{ gap: 8 }}>
          <ShoppingBag size={18} aria-hidden="true" />
          <h2 style={{ fontSize: '1rem', fontWeight: 700 }}>{t('draft.createBtn')}</h2>
        </div>

        <div className="grid-3">
          <div className="field">
            <label htmlFor="draft-channel">{t('draft.channel')}</label>
            <select
              id="draft-channel"
              className="select"
              value={salesChannel}
              onChange={(e) => setSalesChannel(e.target.value)}
            >
              <option value="zalo">Zalo OA / Chat</option>
              <option value="facebook">Facebook Messenger</option>
              <option value="phone">{locale === 'vi-VN' ? 'Điện thoại' : 'Phone'}</option>
              <option value="chat">Web Chat</option>
              <option value="shopee">Shopee</option>
              <option value="tiktok">TikTok Shop</option>
              <option value="pos">POS</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="draft-payment">{t('draft.paymentMethod')}</label>
            <select
              id="draft-payment"
              className="select"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            >
              <option value="vietqr">VietQR (Chuyển khoản tự động)</option>
              <option value="cod">COD (Thu hộ tiền mặt)</option>
              <option value="vnpay">VNPay</option>
              <option value="bank_transfer">{locale === 'vi-VN' ? 'Chuyển khoản thủ công' : 'Bank Transfer'}</option>
              <option value="stripe">Stripe</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="draft-currency">{t('draft.currency')}</label>
            <select
              id="draft-currency"
              className="select"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              <option value="VND">VND (₫)</option>
              <option value="USD">USD ($)</option>
              <option value="SGD">SGD (S$)</option>
              <option value="THB">THB (฿)</option>
              <option value="IDR">IDR (Rp)</option>
              <option value="MYR">MYR (RM)</option>
            </select>
          </div>
        </div>

        <div className="grid-3">
          <div className="field">
            <label htmlFor="draft-name">{t('draft.customerName')}</label>
            <input
              id="draft-name"
              className="input"
              placeholder={locale === 'vi-VN' ? 'Nguyễn Văn A' : 'Jane Doe'}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="draft-phone">{t('draft.customerPhone')}</label>
            <input
              id="draft-phone"
              className="input"
              placeholder="0901234567"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="draft-email">{t('draft.customerEmail')} *</label>
            <input
              id="draft-email"
              type="email"
              className="input"
              required
              placeholder="khachhang@email.com"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
            />
          </div>
        </div>

        <div className="grid-3">
          <div className="field">
            <label htmlFor="draft-variant">{t('draft.product')}</label>
            <select
              id="draft-variant"
              className="select"
              value={selectedVariantId}
              onChange={(e) => setSelectedVariantId(e.target.value)}
            >
              <option value="">
                {locale === 'vi-VN' ? '-- Nhập tên sản phẩm nhanh --' : '-- Custom quick item --'}
              </option>
              {products.flatMap((p) =>
                (p.variants ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {p.title} ({v.sku})
                  </option>
                ))
              )}
            </select>
          </div>
          {!selectedVariantId && (
            <div className="field">
              <label htmlFor="draft-custom-title">{t('draft.customTitle')}</label>
              <input
                id="draft-custom-title"
                className="input"
                placeholder={locale === 'vi-VN' ? 'Áo sơ mi Linen Trắng (Size M)' : 'White Linen Shirt (M)'}
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
              />
            </div>
          )}
          <div className="field">
            <label htmlFor="draft-qty">{t('draft.qty')}</label>
            <input
              id="draft-qty"
              type="number"
              min={1}
              className="input"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="draft-price">{t('draft.unitPrice')} ({currency})</label>
            <input
              id="draft-price"
              className="input"
              value={unitPriceInput}
              onChange={(e) => setUnitPriceInput(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="draft-ship">{t('draft.shippingFee')} ({currency})</label>
            <input
              id="draft-ship"
              className="input"
              value={shippingInput}
              onChange={(e) => setShippingInput(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="draft-notes">{t('draft.notes')}</label>
            <input
              id="draft-notes"
              className="input"
              placeholder={locale === 'vi-VN' ? 'Giao giờ hành chính, gọi trước...' : 'Delivery instructions...'}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onAddDraftLine}>
            <Plus size={14} aria-hidden="true" />
            {locale === 'vi-VN' ? 'Thêm dòng sản phẩm' : 'Add Line Item'}
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            <Plus size={15} aria-hidden="true" />
            {t('draft.createBtn')}
          </button>
        </div>

        {draftLines.length > 0 && (
          <div className="stack-xs" style={{ paddingTop: 6 }}>
            <strong style={{ fontSize: '0.84rem' }}>
              {locale === 'vi-VN'
                ? `Danh sách sản phẩm trong đơn (${draftLines.length})`
                : `Queued Line Items (${draftLines.length})`}
            </strong>
            {draftLines.map((line, idx) => (
              <div
                key={`${line.sku}-${idx}`}
                className="row-between"
                style={{
                  padding: '6px 10px',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.84rem',
                }}
              >
                <span>
                  {line.title} (<code className="mono">{line.sku}</code>) x {line.quantity}
                </span>
                <div className="row" style={{ gap: 8 }}>
                  <span className="num">
                    {formatMoney(line.unit_amount_minor * line.quantity, currency)}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setDraftLines((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </form>

      <div className="card card-flush">
        {loading ? (
          <div style={{ padding: 16 }}>
            <LoadingSkeleton rows={4} />
          </div>
        ) : (
          <ResponsiveTable
            rows={drafts}
            rowKey={(d) => d.id}
            emptyTitle={t('draft.emptyTitle')}
            emptyDescription={t('draft.emptyDesc')}
            columns={[
              {
                key: 'number',
                header: locale === 'vi-VN' ? 'Mã đơn nháp' : 'Draft #',
                render: (d) => (
                  <div>
                    <div className="mono" style={{ fontWeight: 700 }}>{d.draft_number}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      {formatDateTime(d.created_at)}
                    </div>
                  </div>
                ),
              },
              {
                key: 'customer',
                header: locale === 'vi-VN' ? 'Khách hàng' : 'Customer',
                render: (d) => (
                  <div>
                    <div style={{ fontWeight: 600 }}>{d.customer_name || d.customer_email}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                      {d.customer_phone ? `${d.customer_phone} · ` : ''}{d.customer_email}
                    </div>
                  </div>
                ),
              },
              {
                key: 'channel',
                header: locale === 'vi-VN' ? 'Kênh / Thanh toán' : 'Channel / Payment',
                render: (d) => (
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <Badge variant="neutral">{d.sales_channel.toUpperCase()}</Badge>
                    <Badge variant="warning">{d.payment_method.toUpperCase()}</Badge>
                  </div>
                ),
              },
              {
                key: 'total',
                header: locale === 'vi-VN' ? 'Tổng tiền' : 'Total',
                align: 'right',
                render: (d) => (
                  <strong className="mono">{formatMoney(d.total_minor, d.currency)}</strong>
                ),
              },
              {
                key: 'status',
                header: locale === 'vi-VN' ? 'Trạng thái' : 'Status',
                render: (d) => <StatusBadge status={d.status} />,
              },
              {
                key: 'action',
                header: locale === 'vi-VN' ? 'Thao tác' : 'Action',
                align: 'right',
                render: (d) =>
                  d.converted_order_id ? (
                    <Link to={`/orders/${d.converted_order_id}`} className="btn btn-secondary btn-sm">
                      <CheckCircle2 size={14} aria-hidden="true" />
                      {t('draft.converted')}
                    </Link>
                  ) : (
                    <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={submitting || d.status !== 'open'}
                        onClick={() => void onConvert(d.id)}
                      >
                        {t('draft.convertBtn')}
                      </button>
                      {d.status === 'open' && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={submitting}
                          aria-label={`Delete draft ${d.draft_number}`}
                          onClick={() => void onDeleteDraft(d.id)}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ),
              },
            ]}
          />
        )}
      </div>
    </div>
  );
};
