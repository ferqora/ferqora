import React, { useEffect, useRef } from 'react';
import { AlertCircle, RefreshCw, X } from 'lucide-react';
import type { FormattedApiError } from '../lib/sdk';
import { useAdminI18n } from '../features/i18n/AdminI18nContext';

const ADMIN_TITLE_VI: Readonly<Record<string, string>> = {
  'Operations Overview': 'Tổng quan vận hành',
  'Store Setup Guide': 'Hướng dẫn thiết lập cửa hàng',
  'Store Launch Checklist': 'Danh sách kiểm tra mở cửa hàng',
  Orders: 'Đơn hàng',
  'Order Detail': 'Chi tiết đơn hàng',
  Products: 'Sản phẩm',
  'New Product': 'Thêm sản phẩm mới',
  'Edit Product': 'Chỉnh sửa sản phẩm',
  Categories: 'Danh mục sản phẩm',
  Inventory: 'Kho hàng & Tồn kho',
  Fulfillment: 'Giao hàng & Đóng gói',
  Returns: 'Trả hàng & Hoàn tiền',
  Customers: 'Khách hàng',
  Pricing: 'Bảng giá & Chiết khấu',
  Promotions: 'Khuyến mãi & Mã giảm giá',
  'Online Store & Themes': 'Website & Giao diện',
  'Installed Apps': 'Ứng dụng & Mở rộng',
  Webhooks: 'Webhooks tích hợp',
  'Store Settings': 'Cài đặt cửa hàng',
  'Email Notifications': 'Thông báo Email giao dịch',
  'Markets & Regional Access': 'Thị trường & Khu vực bán hàng',
  Localization: 'Đa ngôn ngữ & Bản địa hóa',
  'FX & Currency Conversion': 'Tỷ giá & Đa tiền tệ',
  Shipping: 'Cài đặt Vận chuyển',
  Taxes: 'Cài đặt Thuế',
  'Tax & Payment Architecture': 'Kiến trúc Thuế & Thanh toán toàn cầu',
  'Privacy & Data Governance': 'Quyền riêng tư & Dữ liệu cá nhân',
  'Global Market Readiness': 'Đánh giá Sẵn sàng Thị trường Toàn cầu',
  'Activity Log': 'Nhật ký hoạt động (Audit Log)',
  'Wave 2 Community v1.1 Operations': 'Vận hành mở rộng v1.1',
  'Community v1.1 Operations': 'Vận hành mở rộng v1.1',
  'Wave 3 Enterprise v2.0 Console': 'Quản trị Doanh nghiệp v2.0',
  'Enterprise v2.0 Workspace': 'Quản trị Doanh nghiệp v2.0',
};

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => {
  const { locale } = useAdminI18n();
  const displayTitle = locale === 'vi-VN' ? (ADMIN_TITLE_VI[title] ?? title) : title;
  return (
    <header className="page-header">
      <div>
        <h1 className="page-title">{displayTitle}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
};

export type BadgeVariant = 'success' | 'warning' | 'danger' | 'neutral';

export const Badge: React.FC<{
  variant?: BadgeVariant;
  dot?: boolean;
  children: React.ReactNode;
  'data-testid'?: string;
}> = ({ variant = 'neutral', dot = false, children, 'data-testid': testId }) => (
  <span className={`badge badge-${variant}`} data-testid={testId}>
    {dot && <span className="status-dot" aria-hidden="true" />}
    {children}
  </span>
);

export function statusVariant(status: string | null | undefined): BadgeVariant {
  const s = (status ?? '').toLowerCase();
  if (
    [
      'active',
      'paid',
      'confirmed',
      'completed',
      'fulfilled',
      'shipped',
      'delivered',
      'succeeded',
      'live',
      'published',
      'approved',
      'validated',
      'restock',
    ].includes(s)
  ) {
    return 'success';
  }
  if (
    [
      'pending',
      'draft',
      'retrying',
      'processing',
      'unfulfilled',
      'partially_fulfilled',
      'partially_refunded',
      'requested',
      'received',
      'inspected',
      'in_progress',
      'submitted',
      'paused',
      'authorized',
    ].includes(s)
  ) {
    return 'warning';
  }
  if (
    [
      'failed',
      'cancelled',
      'canceled',
      'revoked',
      'disabled',
      'dead_lettered',
      'rejected',
      'damaged',
      'scrap',
      'quarantine',
      'anonymized',
      'voided',
      'expired',
      'archived',
    ].includes(s)
  ) {
    return 'danger';
  }
  return 'neutral';
}

export const StatusBadge: React.FC<{ status: string | null | undefined }> = ({ status }) => (
  <Badge variant={statusVariant(status)} dot>
    {(status ?? 'unknown').replace(/_/g, ' ')}
  </Badge>
);

export const ErrorBanner: React.FC<{
  error: FormattedApiError | string | null;
  onRetry?: () => void;
}> = ({ error, onRetry }) => {
  if (!error) return null;
  const formatted: FormattedApiError =
    typeof error === 'string'
      ? {
          status: 0,
          code: 'ERROR',
          message: error,
          requestId: '',
          isStepUpRequired: false,
          isUnauthorized: false,
        }
      : error;

  return (
    <div className="banner banner-danger" role="alert">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
        <div>
          <div style={{ fontWeight: 700 }}>{formatted.code}</div>
          <div>{formatted.message}</div>
          {formatted.requestId && (
            <div className="mono" style={{ fontSize: '0.74rem', marginTop: 4, opacity: 0.85 }}>
              Request ID: {formatted.requestId}
            </div>
          )}
        </div>
      </div>
      {onRetry && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
          <RefreshCw size={14} aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="empty-state">
    <h3 style={{ fontSize: '0.98rem', fontWeight: 650 }}>{title}</h3>
    <p style={{ color: 'var(--text-secondary)', marginTop: 6, maxWidth: 460, marginInline: 'auto', fontSize: '0.84rem' }}>
      {description}
    </p>
    {action && <div style={{ marginTop: 14 }}>{action}</div>}
  </div>
);

export const LoadingSkeleton: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="stack-sm" aria-busy="true" aria-label="Loading content">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="skeleton" style={{ height: 42, width: '100%' }} />
    ))}
  </div>
);

export const Modal: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  size?: 'md' | 'lg';
  children: React.ReactNode;
}> = ({ open, title, onClose, size = 'md', children }) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    panelRef.current?.focus();
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`modal-panel ${size === 'lg' ? 'modal-panel-lg' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fq-modal-title"
        tabIndex={-1}
      >
        <div className="row-between" style={{ marginBottom: 16 }}>
          <h2 id="fq-modal-title" style={{ fontSize: '1.1rem', fontWeight: 700 }}>
            {title}
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

export interface TableColumn<T> {
  readonly key: string;
  readonly header: string;
  readonly render: (row: T) => React.ReactNode;
  readonly align?: 'left' | 'right';
}

export function ResponsiveTable<T>({
  columns,
  rows,
  rowKey,
  emptyTitle = 'No records found',
  emptyDescription = 'There are no items matching the current query.',
  emptyAction,
}: {
  columns: readonly TableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
}) {
  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />;
  }

  return (
    <>
      <div className="table-wrap desktop-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              {columns.map((col) => (
                <th key={col.key} style={{ textAlign: col.align ?? 'left' }}>
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((col) => (
                  <td key={col.key} style={{ textAlign: col.align ?? 'left' }}>
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mobile-card-list" aria-label="Records list">
        {rows.map((row) => (
          <div key={rowKey(row)} className="mobile-data-card">
            {columns.map((col) => (
              <div key={col.key} className="row-between" style={{ gap: 8 }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {col.header}
                </span>
                <div>{col.render(row)}</div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
