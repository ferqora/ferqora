import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, Edit3, QrCode, ShieldAlert } from 'lucide-react';
import type {
  AdminUiWidgetView,
  CustomerCodRiskView,
  OrderEditView,
  OrderExchangeView,
  VietQrIntentView,
} from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useAdminI18n } from '../i18n/AdminI18nContext';
import { useToast } from '../../components/ToastContext';
import { extractApiError, type FormattedApiError } from '../../lib/sdk';
import { formatDateTime, formatMoney, parseMoneyToMinor } from '../../lib/money';
import { Badge, ErrorBanner, Modal, StatusBadge } from '../../components/ui';

export const OrderPostOpsPanel: React.FC<{
  readonly orderId: string;
  readonly customerEmail: string;
  readonly currency: string;
  readonly onOrderMutated: () => Promise<void>;
}> = ({ orderId, customerEmail, currency, onOrderMutated }) => {
  const { client } = useAuth();
  const { t, locale } = useAdminI18n();
  const { pushToast } = useToast();

  const [edits, setEdits] = useState<readonly OrderEditView[]>([]);
  const [exchanges, setExchanges] = useState<readonly OrderExchangeView[]>([]);
  const [widgets, setWidgets] = useState<readonly AdminUiWidgetView[]>([]);
  const [codRisk, setCodRisk] = useState<CustomerCodRiskView | null>(null);
  const [vietqr, setVietqr] = useState<VietQrIntentView | null>(null);
  const [error, setError] = useState<FormattedApiError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editType, setEditType] = useState<'update_shipping' | 'discount_adjustment' | 'add_line'>('update_shipping');
  const [editDeltaInput, setEditDeltaInput] = useState(currency === 'VND' ? '30000' : '5.00');
  const [editReason, setEditReason] = useState('');
  const [addLineName, setAddLineName] = useState('');
  const [addLineSku, setAddLineSku] = useState('EXTRA-01');
  const [addLineQty, setAddLineQty] = useState('1');

  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [exReason, setExReason] = useState('');
  const [retSku, setRetSku] = useState('');
  const [retTitle, setRetTitle] = useState('');
  const [retPrice, setRetPrice] = useState(currency === 'VND' ? '250000' : '25.00');
  const [outSku, setOutSku] = useState('');
  const [outTitle, setOutTitle] = useState('');
  const [outPrice, setOutPrice] = useState(currency === 'VND' ? '280000' : '28.00');

  const loadPanels = useCallback(async () => {
    try {
      const [edRes, exRes, riskRes, wRes] = await Promise.all([
        client.adminListOrderEdits(orderId).catch(() => ({ items: [] as OrderEditView[] })),
        client.adminListOrderExchanges(orderId).catch(() => ({ items: [] as OrderExchangeView[] })),
        customerEmail
          ? client.adminEvaluateCodRisk(customerEmail).catch(() => null)
          : Promise.resolve(null),
        typeof client.adminListUiWidgets === 'function'
          ? client
              .adminListUiWidgets('order_detail_actions')
              .catch(() => ({ items: [] as AdminUiWidgetView[] }))
          : Promise.resolve({ items: [] as AdminUiWidgetView[] }),
      ]);
      setEdits(edRes.items);
      setExchanges(exRes.items);
      setCodRisk(riskRes);
      setWidgets(wRes.items);
    } catch {
      // ignore optional panel error
    }
  }, [client, customerEmail, orderId]);

  useEffect(() => {
    void loadPanels();
  }, [loadPanels]);

  const onGenerateVietQr = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const qr = await client.adminCreateOrderVietQr(orderId);
      setVietqr(qr);
      pushToast(
        locale === 'vi-VN'
          ? `Đã tạo mã VietQR: ${qr.transfer_code}`
          : `Generated VietQR code: ${qr.transfer_code}`,
        'success'
      );
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawSigned = editDeltaInput.trim();
    const isNeg = rawSigned.startsWith('-');
    const absMinor = parseMoneyToMinor(isNeg ? rawSigned.slice(1) : rawSigned, currency);
    if (absMinor === null) {
      setError(extractApiError(new Error('Invalid adjustment amount')));
      return;
    }
    const signedDelta = isNeg ? -absMinor : absMinor;

    setSubmitting(true);
    setError(null);
    try {
      await client.adminApplyOrderEdit(orderId, {
        edit_type: editType,
        reason: editReason.trim() || 'Merchant order adjustment',
        delta_minor: signedDelta,
        ...(editType === 'add_line'
          ? {
              add_sku: addLineSku.trim(),
              add_name: addLineName.trim() || 'Additional Item',
              add_quantity: Number.parseInt(addLineQty, 10) || 1,
              add_unit_amount_minor: absMinor,
            }
          : {}),
      });
      setEditOpen(false);
      setEditReason('');
      pushToast(
        locale === 'vi-VN' ? 'Đã cập nhật chỉnh sửa đơn hàng!' : 'Order edit applied cleanly!',
        'success'
      );
      await loadPanels();
      await onOrderMutated();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmitExchange = async (e: React.FormEvent) => {
    e.preventDefault();
    const rMinor = parseMoneyToMinor(retPrice, currency);
    const oMinor = parseMoneyToMinor(outPrice, currency);
    if (rMinor === null || oMinor === null) {
      setError(extractApiError(new Error('Invalid item price')));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await client.adminCreateOrderExchange(orderId, {
        reason: exReason.trim() || 'Size/color exchange',
        return_items: [
          {
            sku: retSku.trim() || 'RET-01',
            title: retTitle.trim() || 'Returned Item',
            quantity: 1,
            unit_amount_minor: rMinor,
          },
        ],
        outbound_items: [
          {
            sku: outSku.trim() || 'OUT-01',
            title: outTitle.trim() || 'Replacement Item',
            quantity: 1,
            unit_amount_minor: oMinor,
          },
        ],
      });
      setExchangeOpen(false);
      setExReason('');
      pushToast(
        locale === 'vi-VN'
          ? `Đã tạo phiếu đổi hàng ${created.exchange_number}`
          : `Created exchange ${created.exchange_number}`,
        'success'
      );
      await loadPanels();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="card stack">
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700 }}>
            {locale === 'vi-VN' ? 'Vận hành Sau Đặt Hàng & VietQR / COD' : 'Post-Order Workflows & VietQR / COD'}
          </h3>
          {codRisk && (
            <Badge
              variant={
                codRisk.risk_level === 'high'
                  ? 'danger'
                  : codRisk.risk_level === 'medium'
                    ? 'warning'
                    : 'success'
              }
              dot
            >
              <ShieldAlert size={12} aria-hidden="true" style={{ marginRight: 4 }} />
              {t('order.codRisk')}: {codRisk.risk_level.toUpperCase()} ({codRisk.cancelled_or_returned_orders}/{codRisk.total_orders})
            </Badge>
          )}
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setEditOpen(true)}
          >
            <Edit3 size={14} aria-hidden="true" />
            {t('order.editBtn')}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setExchangeOpen(true)}
          >
            <ArrowLeftRight size={14} aria-hidden="true" />
            {t('order.exchangeBtn')}
          </button>
          {currency === 'VND' && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={submitting}
              onClick={() => void onGenerateVietQr()}
            >
              <QrCode size={14} aria-hidden="true" />
              {t('order.vietqrBtn')}
            </button>
          )}
          {widgets
            .filter((w) => {
              const target = w.action_target.trim();
              return (
                target.startsWith('https://') ||
                (target.startsWith('/') && !target.startsWith('//'))
              );
            })
            .map((w) => (
              <a
                key={w.id}
                href={w.action_target.trim().replace('{order_id}', encodeURIComponent(orderId))}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
                title={locale === 'vi-VN' ? w.description_vi : w.description_en}
              >
                {locale === 'vi-VN' ? w.title_vi : w.title_en}
              </a>
            ))}
        </div>
      </div>

      <ErrorBanner error={error} />

      {codRisk?.recommend_prepay_vietqr && (
        <div className="banner banner-warning">
          {locale === 'vi-VN'
            ? `Cảnh báo rủi ro COD cao: Khách hàng đã hủy/hoàn ${codRisk.cancelled_or_returned_orders} đơn (ngưỡng ${codRisk.threshold}). Khuyến nghị yêu cầu chuyển khoản VietQR trước khi giao.`
            : `High COD risk: Customer has ${codRisk.cancelled_or_returned_orders} cancelled/returned orders (threshold ${codRisk.threshold}). Recommend VietQR prepayment.`}
        </div>
      )}

      {vietqr && (
        <div className="card" style={{ background: 'var(--bg-canvas)' }}>
          <div className="row" style={{ gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
            <img
              src={vietqr.qr_image_url}
              alt={`VietQR ${vietqr.transfer_code}`}
              style={{ width: 140, height: 140, borderRadius: 8, background: '#fff' }}
            />
            <div className="stack-sm">
              <strong>
                {locale === 'vi-VN' ? 'Mã VietQR Chuyển Khoản Tự Động' : 'Dynamic VietQR Transfer'}
              </strong>
              <div>
                {locale === 'vi-VN' ? 'Số tiền:' : 'Amount:'}{' '}
                <strong className="mono">{formatMoney(vietqr.amount_minor, vietqr.currency)}</strong>
              </div>
              <div>
                {locale === 'vi-VN' ? 'Nội dung CK:' : 'Transfer Memo:'}{' '}
                <code className="mono">{vietqr.transfer_code}</code>
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {vietqr.bank_bin} &bull; {vietqr.account_number} &bull; {vietqr.account_name}
              </div>
            </div>
          </div>
        </div>
      )}

      {edits.length > 0 && (
        <div className="stack-sm">
          <div style={{ fontWeight: 650, fontSize: '0.86rem' }}>{t('order.editsHeading')}</div>
          {edits.map((ed) => (
            <div key={ed.id} className="row-between" style={{ fontSize: '0.82rem', padding: '6px 0', borderBottom: '1px solid var(--border-subtle)' }}>
              <span>
                <Badge variant="neutral">{ed.edit_type}</Badge> {ed.reason} ({formatDateTime(ed.created_at)})
              </span>
              <strong className="mono">
                {ed.delta_minor >= 0 ? '+' : ''}
                {formatMoney(ed.delta_minor, ed.currency)} &rarr; {formatMoney(ed.new_total_minor, ed.currency)}
              </strong>
            </div>
          ))}
        </div>
      )}

      {exchanges.length > 0 && (
        <div className="stack-sm">
          <div style={{ fontWeight: 650, fontSize: '0.86rem' }}>{t('order.exchangesHeading')}</div>
          {exchanges.map((ex) => (
            <div key={ex.id} className="row-between" style={{ fontSize: '0.82rem', padding: '6px 0', borderBottom: '1px solid var(--border-subtle)' }}>
              <span>
                <strong className="mono">{ex.exchange_number}</strong> &bull; {ex.reason}{' '}
                <StatusBadge status={ex.status} />
              </span>
              <span className="mono">
                {ex.settlement_direction}: {formatMoney(ex.difference_minor, ex.currency)}
              </span>
            </div>
          ))}
        </div>
      )}

      <Modal open={editOpen} title={t('order.editBtn')} onClose={() => setEditOpen(false)}>
        <form className="stack" onSubmit={onSubmitEdit}>
          <div className="field">
            <label htmlFor="ed-type">{locale === 'vi-VN' ? 'Loại chỉnh sửa' : 'Edit Type'}</label>
            <select
              id="ed-type"
              className="select"
              value={editType}
              onChange={(e) => setEditType(e.target.value as 'update_shipping' | 'discount_adjustment' | 'add_line')}
            >
              <option value="update_shipping">{locale === 'vi-VN' ? 'Điều chỉnh phí ship' : 'Adjust Shipping Fee'}</option>
              <option value="discount_adjustment">{locale === 'vi-VN' ? 'Giảm giá bổ sung (nhập số âm)' : 'Discount Adjustment (negative)'}</option>
              <option value="add_line">{locale === 'vi-VN' ? 'Thêm sản phẩm vào đơn' : 'Add Item Line'}</option>
            </select>
          </div>
          {editType === 'add_line' && (
            <div className="grid-3">
              <div className="field">
                <label htmlFor="ed-sku">SKU</label>
                <input id="ed-sku" className="input" value={addLineSku} onChange={(e) => setAddLineSku(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="ed-name">{locale === 'vi-VN' ? 'Tên SP' : 'Item Name'}</label>
                <input id="ed-name" className="input" value={addLineName} onChange={(e) => setAddLineName(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="ed-qty">{locale === 'vi-VN' ? 'SL' : 'Qty'}</label>
                <input id="ed-qty" type="number" min={1} className="input" value={addLineQty} onChange={(e) => setAddLineQty(e.target.value)} />
              </div>
            </div>
          )}
          <div className="field">
            <label htmlFor="ed-delta">
              {locale === 'vi-VN' ? `Chênh lệch / Đơn giá (${currency})` : `Amount Delta / Unit Price (${currency})`}
            </label>
            <input id="ed-delta" className="input mono" value={editDeltaInput} onChange={(e) => setEditDeltaInput(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="ed-reason">{locale === 'vi-VN' ? 'Lý do' : 'Reason'}</label>
            <input id="ed-reason" className="input" value={editReason} onChange={(e) => setEditReason(e.target.value)} required />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setEditOpen(false)}>
              {locale === 'vi-VN' ? 'Đóng' : 'Cancel'}
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {locale === 'vi-VN' ? 'Áp dụng chỉnh sửa' : 'Apply Edit'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={exchangeOpen} title={t('order.exchangeBtn')} onClose={() => setExchangeOpen(false)}>
        <form className="stack" onSubmit={onSubmitExchange}>
          <div className="field">
            <label htmlFor="ex-reason">{locale === 'vi-VN' ? 'Lý do đổi hàng' : 'Exchange Reason'}</label>
            <input id="ex-reason" className="input" placeholder="Đổi từ Size M sang Size L" value={exReason} onChange={(e) => setExReason(e.target.value)} required />
          </div>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="ex-rsku">{locale === 'vi-VN' ? 'SKU trả về' : 'Return SKU'}</label>
              <input id="ex-rsku" className="input" value={retSku} onChange={(e) => setRetSku(e.target.value)} placeholder="SHIRT-M" required />
            </div>
            <div className="field">
              <label htmlFor="ex-rtitle">{locale === 'vi-VN' ? 'Tên SP trả về' : 'Return Item'}</label>
              <input id="ex-rtitle" className="input" value={retTitle} onChange={(e) => setRetTitle(e.target.value)} placeholder="Áo Size M" required />
            </div>
            <div className="field">
              <label htmlFor="ex-rprice">{locale === 'vi-VN' ? `Giá (${currency})` : `Price (${currency})`}</label>
              <input id="ex-rprice" className="input mono" value={retPrice} onChange={(e) => setRetPrice(e.target.value)} required />
            </div>
          </div>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="ex-osku">{locale === 'vi-VN' ? 'SKU gửi đổi' : 'Outbound SKU'}</label>
              <input id="ex-osku" className="input" value={outSku} onChange={(e) => setOutSku(e.target.value)} placeholder="SHIRT-L" required />
            </div>
            <div className="field">
              <label htmlFor="ex-otitle">{locale === 'vi-VN' ? 'Tên SP gửi đổi' : 'Outbound Item'}</label>
              <input id="ex-otitle" className="input" value={outTitle} onChange={(e) => setOutTitle(e.target.value)} placeholder="Áo Size L" required />
            </div>
            <div className="field">
              <label htmlFor="ex-oprice">{locale === 'vi-VN' ? `Giá (${currency})` : `Price (${currency})`}</label>
              <input id="ex-oprice" className="input mono" value={outPrice} onChange={(e) => setOutPrice(e.target.value)} required />
            </div>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setExchangeOpen(false)}>
              {locale === 'vi-VN' ? 'Đóng' : 'Cancel'}
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {t('order.exchangeBtn')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
