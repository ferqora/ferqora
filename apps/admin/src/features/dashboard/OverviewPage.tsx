import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  DollarSign,
  PackageCheck,
  Palette,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Tag,
} from 'lucide-react';
import type { AdminAnalyticsOverviewResponse, AdminOnboardingStatusView } from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useAdminI18n } from '../i18n/AdminI18nContext';
import { extractApiError, type FormattedApiError } from '../../lib/sdk';
import { formatDateTime, formatMoney } from '../../lib/money';
import {
  Badge,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  ResponsiveTable,
  StatusBadge,
} from '../../components/ui';

type DateRangeKey = 'today' | '7d' | '30d' | '90d' | 'custom';

export const OverviewPage: React.FC = () => {
  const { client, user } = useAuth();
  const { locale } = useAdminI18n();
  const isVi = locale === 'vi-VN';
  const [range, setRange] = useState<DateRangeKey>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<AdminAnalyticsOverviewResponse | null>(null);
  const [onboarding, setOnboarding] = useState<AdminOnboardingStatusView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FormattedApiError | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let params: { range?: 'today' | '7d' | '30d' | '90d'; from?: string; to?: string } = {
        range: range === 'custom' ? '30d' : range,
      };
      if (range === 'custom' && customFrom && customTo) {
        const fromDate = new Date(customFrom);
        const toDate = new Date(`${customTo}T23:59:59.999Z`);
        if (!Number.isNaN(fromDate.getTime()) && !Number.isNaN(toDate.getTime()) && fromDate <= toDate) {
          params = { from: fromDate.toISOString(), to: toDate.toISOString() };
        }
      }
      const res = await client.adminGetAnalyticsOverview(params);
      setData(res);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client, range, customFrom, customTo]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (typeof (client as { adminGetOnboardingStatus?: unknown }).adminGetOnboardingStatus !== 'function') {
      return;
    }
    let cancelled = false;
    void client
      .adminGetOnboardingStatus()
      .then((res) => {
        if (!cancelled) setOnboarding(res);
      })
      .catch(() => {
        // Non-blocking setup banner
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

  const currency = data?.currency ?? user?.store_currency ?? 'USD';
  const series = data?.daily_series ?? [];
  const maxDailyRev = Math.max(1, ...series.map((p) => p.gross_revenue_minor));
  const chartWidth = Math.max(520, series.length * 44 + 48);
  const chartHeight = 200;
  const chartTop = 18;
  const chartBottom = 162;
  const chartInnerH = chartBottom - chartTop;

  const linePoints = series
    .map((pt, idx) => {
      const x =
        series.length === 1
          ? chartWidth / 2
          : 28 + (idx / Math.max(1, series.length - 1)) * (chartWidth - 56);
      const y = chartBottom - Math.round((pt.gross_revenue_minor / maxDailyRev) * (chartInnerH - 8));
      return { x, y, pt };
    });

  const polylineStr = linePoints.map((p) => `${p.x},${p.y}`).join(' ');
  const areaStr =
    linePoints.length > 0
      ? `M ${linePoints[0].x} ${chartBottom} ` +
        linePoints.map((p) => `L ${p.x} ${p.y}`).join(' ') +
        ` L ${linePoints[linePoints.length - 1].x} ${chartBottom} Z`
      : '';

  const totalAlerts = (data?.low_stock_count ?? 0) + (data?.out_of_stock_count ?? 0);

  return (
    <div className="stack-lg">
      <PageHeader
        title={isVi ? 'Tổng quan vận hành' : 'Operations Overview'}
        subtitle={
          user
            ? isVi
              ? `${user.store_name} — Số liệu bán hàng trực tiếp từ máy chủ (${currency})`
              : `${user.store_name} — Live server-aggregated commerce telemetry (${currency})`
            : isVi
              ? 'Hiệu suất & vận hành cửa hàng'
              : 'Store performance & operations'
        }
        actions={
          <div className="row">
            <div className="segmented-control" role="group" aria-label="Analytics time range">
              {(['today', '7d', '30d', '90d', 'custom'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`segmented-btn ${range === r ? 'active' : ''}`}
                  onClick={() => setRange(r)}
                >
                  {r === 'today'
                    ? isVi
                      ? 'Hôm nay'
                      : 'Today'
                    : r === 'custom'
                      ? isVi
                        ? 'Tùy chọn'
                        : 'Custom'
                      : r.toUpperCase()}
                </button>
              ))}
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              <RefreshCw size={14} aria-hidden="true" />
              {isVi ? 'Làm mới' : 'Refresh'}
            </button>
          </div>
        }
      />

      {range === 'custom' && (
        <div className="card">
          <div className="row">
            <div className="field" style={{ minWidth: 200 }}>
              <label className="field-label" htmlFor="ov-from">
                From (UTC)
              </label>
              <input
                id="ov-from"
                type="date"
                className="input"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
            </div>
            <div className="field" style={{ minWidth: 200 }}>
              <label className="field-label" htmlFor="ov-to">
                To (UTC)
              </label>
              <input
                id="ov-to"
                type="date"
                className="input"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ alignSelf: 'flex-end' }}
              disabled={!customFrom || !customTo}
              onClick={() => void load()}
            >
              Apply Range
            </button>
          </div>
        </div>
      )}

      <ErrorBanner error={error} onRetry={() => void load()} />

      {onboarding && !onboarding.is_complete && !onboarding.dismissed_at && (
        <section className="banner banner-info row-between" data-testid="overview-onboarding-banner">
          <div className="row" style={{ gap: 12 }}>
            <span
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: 'var(--brand-tint)',
                color: 'var(--brand-accent)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
              aria-hidden="true"
            >
              <Sparkles size={17} />
            </span>
            <div>
              <strong>
                Store Launch Checklist: {onboarding.completed_steps}/{onboarding.total_steps} steps complete ({onboarding.percent_complete}%)
              </strong>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                Choose a storefront theme, load demo catalog data, or finish configuring payments and shipping.
              </div>
            </div>
          </div>
          <div className="row">
            <Link to="/themes" className="btn btn-secondary btn-sm">
              <Palette size={14} aria-hidden="true" />
              Choose Theme
            </Link>
            <Link to="/onboarding" className="btn btn-primary btn-sm">
              Continue Setup
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}

      {loading && !data ? (
        <LoadingSkeleton rows={6} />
      ) : data ? (
        <>
          {/* Actionable next-step pill strip */}
          <div className="action-strip" aria-label="Quick operational queues">
            <Link to="/fulfillment" className="action-pill-card">
              <PackageCheck size={15} color="var(--brand-accent)" aria-hidden="true" />
              <span>
                <strong className="num">{data.fulfillment_breakdown.unfulfilled}</strong> order(s) to fulfill
              </span>
            </Link>
            <Link to="/inventory" className="action-pill-card">
              <AlertTriangle
                size={15}
                color={totalAlerts > 0 ? '#B98900' : 'var(--brand-accent)'}
                aria-hidden="true"
              />
              <span>
                <strong className="num">{totalAlerts}</strong> stock alert(s)
              </span>
            </Link>
            <Link to="/promotions" className="action-pill-card">
              <Tag size={15} color="var(--brand-accent)" aria-hidden="true" />
              <span>
                <strong className="num">{data.active_promotions_count}</strong> active promotion(s)
              </span>
            </Link>
            <Link to="/themes" className="action-pill-card">
              <Palette size={15} color="var(--brand-accent)" aria-hidden="true" />
              <span>Customize storefront theme</span>
            </Link>
          </div>

          <section className="kpi-grid" aria-label="Store key performance metrics">
            <div className="card kpi-card">
              <div className="kpi-label">
                <span>Gross Revenue</span>
                <DollarSign size={14} color="var(--text-secondary)" aria-hidden="true" />
              </div>
              <div className="kpi-value">{formatMoney(data.gross_revenue_minor, currency)}</div>
              <div className="kpi-meta num">
                Net: {formatMoney(data.net_revenue_minor, currency)} &bull; Refunded:{' '}
                {formatMoney(data.refunded_minor, currency)}
              </div>
            </div>
            <div className="card kpi-card">
              <div className="kpi-label">
                <span>Orders</span>
                <ShoppingBag size={14} color="var(--text-secondary)" aria-hidden="true" />
              </div>
              <div className="kpi-value">{data.order_count}</div>
              <div className="kpi-meta num">
                AOV: {formatMoney(data.average_order_value_minor, currency)}
              </div>
            </div>
            <div className="card kpi-card">
              <div className="kpi-label">
                <span>Fulfillment Queue</span>
                <PackageCheck size={14} color="var(--text-secondary)" aria-hidden="true" />
              </div>
              <div className="kpi-value">{data.fulfillment_breakdown.unfulfilled}</div>
              <div className="kpi-meta">
                {data.fulfillment_breakdown.partially_fulfilled} partial &bull;{' '}
                {data.fulfillment_breakdown.fulfilled} fulfilled
              </div>
            </div>
            <div className="card kpi-card">
              <div className="kpi-label">
                <span>Inventory &amp; Promotions</span>
                <Boxes size={14} color="var(--text-secondary)" aria-hidden="true" />
              </div>
              <div className="kpi-value">{totalAlerts} Alerts</div>
              <div className="kpi-meta">
                {data.out_of_stock_count} out of stock &bull; {data.active_promotions_count} active
                promos
              </div>
            </div>
          </section>

          <div className="grid-main-aside">
            <section className="card" aria-label="Daily revenue chart">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Total Sales Over Time ({data.range.toUpperCase()})</h2>
                  <p className="field-hint">Daily gross revenue trend in {currency}</p>
                </div>
                <span className="badge badge-neutral mono">{currency}</span>
              </div>
              {series.length === 0 ? (
                <EmptyState
                  title="No orders recorded in this window"
                  description="Completed storefront checkouts and confirmed orders will automatically populate your daily revenue chart, or you can load sample data in Setup Guide."
                  action={
                    <div className="row" style={{ justifyContent: 'center' }}>
                      <Link to="/products/new" className="btn btn-primary btn-sm">
                        Create First Product
                      </Link>
                      <Link to="/onboarding" className="btn btn-secondary btn-sm">
                        Open Setup Guide
                      </Link>
                    </div>
                  }
                />
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <svg
                    role="img"
                    aria-label="Daily gross revenue trend chart"
                    viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                    style={{ width: '100%', height: 200, display: 'block' }}
                  >
                    <defs>
                      <linearGradient id="ferqoraSalesGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#047857" stopOpacity="0.24" />
                        <stop offset="100%" stopColor="#047857" stopOpacity="0.01" />
                      </linearGradient>
                    </defs>

                    {[0, 0.33, 0.66, 1].map((frac, i) => {
                      const gy = chartBottom - Math.round(frac * (chartInnerH - 8));
                      return (
                        <line
                          key={i}
                          x1={20}
                          x2={chartWidth - 20}
                          y1={gy}
                          y2={gy}
                          stroke="#E8E8E8"
                          strokeDasharray={i === 0 ? undefined : '3 3'}
                        />
                      );
                    })}

                    {areaStr && <path d={areaStr} fill="url(#ferqoraSalesGrad)" />}
                    {polylineStr && (
                      <polyline
                        fill="none"
                        stroke="#047857"
                        strokeWidth={2.4}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={polylineStr}
                      />
                    )}

                    {linePoints.map(({ x, y, pt }, idx) => {
                      const showLabel =
                        linePoints.length <= 10 ||
                        idx === 0 ||
                        idx === linePoints.length - 1 ||
                        idx % Math.ceil(linePoints.length / 8) === 0;
                      return (
                        <g key={pt.date}>
                          <circle cx={x} cy={y} r={3.8} fill="#FFFFFF" stroke="#047857" strokeWidth={2}>
                            <title>
                              {pt.date}: {formatMoney(pt.gross_revenue_minor, currency)} (
                              {pt.order_count} orders)
                            </title>
                          </circle>
                          {showLabel && (
                            <text
                              x={x}
                              y={184}
                              textAnchor="middle"
                              fontSize="10"
                              fill="#5C5F62"
                            >
                              {pt.date.slice(5)}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </section>

            <section className="card" aria-label="Payment and fulfillment status breakdown">
              <div className="card-header">
                <h2 className="card-title">Order Status Breakdown</h2>
                <Link to="/orders" className="btn btn-ghost btn-sm">
                  Orders
                </Link>
              </div>
              <div className="stack-sm">
                <div className="row-between" style={{ padding: '6px 0', borderBottom: '1px solid #F1F1F1' }}>
                  <span>Paid</span>
                  <Badge variant="success" dot>{data.payment_breakdown.paid}</Badge>
                </div>
                <div className="row-between" style={{ padding: '6px 0', borderBottom: '1px solid #F1F1F1' }}>
                  <span>Pending / Authorized</span>
                  <Badge variant="warning" dot>{data.payment_breakdown.pending}</Badge>
                </div>
                <div className="row-between" style={{ padding: '6px 0', borderBottom: '1px solid #F1F1F1' }}>
                  <span>Partially Refunded</span>
                  <Badge variant="warning" dot>{data.payment_breakdown.partially_refunded}</Badge>
                </div>
                <div className="row-between" style={{ padding: '6px 0', borderBottom: '1px solid #F1F1F1' }}>
                  <span>Refunded</span>
                  <Badge variant="neutral" dot>{data.payment_breakdown.refunded}</Badge>
                </div>
                <div className="row-between" style={{ padding: '6px 0' }}>
                  <span>Failed / Voided</span>
                  <Badge variant="danger" dot>{data.payment_breakdown.failed}</Badge>
                </div>
              </div>
            </section>
          </div>

          <div className="grid-2">
            <section className="card card-flush" aria-label="Recent orders">
              <div className="card-header" style={{ padding: '14px 18px 0' }}>
                <h2 className="card-title">Recent Orders</h2>
                <Link to="/orders" className="btn btn-ghost btn-sm">
                  View all orders
                </Link>
              </div>
              <div style={{ padding: data.recent_orders.length === 0 ? '0 18px 18px' : '8px 0 0' }}>
                <ResponsiveTable
                  rows={data.recent_orders}
                  rowKey={(o) => o.id}
                  emptyTitle="No orders yet"
                  emptyDescription="Orders placed through Storefront Checkout will appear here with real-time payment and fulfillment status."
                  columns={[
                    {
                      key: 'order',
                      header: 'Order',
                      render: (o) => (
                        <Link to={`/orders/${o.id}`} className="mono" style={{ fontWeight: 650 }}>
                          {o.order_number}
                        </Link>
                      ),
                    },
                    {
                      key: 'payment',
                      header: 'Payment',
                      render: (o) => <StatusBadge status={o.payment_status} />,
                    },
                    {
                      key: 'fulfillment',
                      header: 'Fulfillment',
                      render: (o) => <StatusBadge status={o.fulfillment_status} />,
                    },
                    {
                      key: 'total',
                      header: 'Total',
                      align: 'right',
                      render: (o) => (
                        <span className="num" style={{ fontWeight: 650 }}>
                          {formatMoney(o.total_minor, o.currency)}
                        </span>
                      ),
                    },
                  ]}
                />
              </div>
            </section>

            <section className="card card-flush" aria-label="Inventory alerts">
              <div className="card-header" style={{ padding: '14px 18px 0' }}>
                <h2 className="card-title">Low Stock &amp; Out-of-Stock Alerts</h2>
                <Link to="/inventory" className="btn btn-ghost btn-sm">
                  Manage inventory
                </Link>
              </div>
              <div style={{ padding: data.low_stock_alerts.length === 0 ? '0 18px 18px' : '8px 0 0' }}>
                <ResponsiveTable
                  rows={data.low_stock_alerts}
                  rowKey={(a) => a.balance_id}
                  emptyTitle="Inventory levels healthy"
                  emptyDescription="No SKU balances are at or below their low-stock threshold."
                  columns={[
                    {
                      key: 'sku',
                      header: 'SKU',
                      render: (a) => (
                        <div>
                          <div className="mono" style={{ fontWeight: 600 }}>
                            {a.sku}
                          </div>
                          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                            {a.product_title}
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: 'loc',
                      header: 'Location',
                      render: (a) => <span className="mono">{a.location_code}</span>,
                    },
                    {
                      key: 'avail',
                      header: 'Available',
                      align: 'right',
                      render: (a) => (
                        <Badge variant={a.available <= 0 ? 'danger' : 'warning'} dot>
                          {a.available} / {a.on_hand}
                        </Badge>
                      ),
                    },
                  ]}
                />
              </div>
            </section>
          </div>

          <section className="card card-flush" aria-label="Recent audit activity">
            <div className="card-header" style={{ padding: '14px 18px 0' }}>
              <h2 className="card-title">Recent Administrative Activity</h2>
              <Link to="/activity" className="btn btn-ghost btn-sm">
                Full activity log
              </Link>
            </div>
            <div style={{ padding: data.recent_activity.length === 0 ? '0 18px 18px' : '8px 0 0' }}>
              <ResponsiveTable
                rows={data.recent_activity}
                rowKey={(e) => e.id}
                emptyTitle="No activity recorded"
                emptyDescription="Security, financial, catalog, and configuration events appear here."
                columns={[
                  { key: 'action', header: 'Action', render: (e) => <span className="mono">{e.action}</span> },
                  {
                    key: 'target',
                    header: 'Resource',
                    render: (e) => (
                      <span>
                        {e.target_type} <span className="mono">({e.target_id.slice(0, 8)})</span>
                      </span>
                    ),
                  },
                  {
                    key: 'time',
                    header: 'Timestamp',
                    render: (e) => <span className="num">{formatDateTime(e.occurred_at)}</span>,
                  },
                ]}
              />
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
};
