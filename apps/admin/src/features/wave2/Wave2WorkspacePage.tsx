import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Gift, Plus, RefreshCw, Route as RouteIcon, Search, Upload } from 'lucide-react';
import type { BulkJobView, GiftCardView, InventoryRoutingPolicyView } from '@ferqora/sdk';
import { Badge, PageHeader, ResponsiveTable, StatusBadge } from '../../components/ui';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/ToastContext';
import { formatMoney, parseMoneyToMinor } from '../../lib/money';

type Wave2Tab = 'overview' | 'gift_cards' | 'routing' | 'bulk_jobs' | 'analytics' | 'adapters';

export const Wave2WorkspacePage: React.FC = () => {
  const { client, user, ensureStepUp } = useAuth();
  const { pushToast } = useToast();
  const currency = user?.store_currency ?? 'USD';

  const [tab, setTab] = useState<Wave2Tab>('overview');
  const [pageKey] = useState('home');
  const [sectionsCount, setSectionsCount] = useState<number>(0);
  const [routingPolicy, setRoutingPolicy] = useState<InventoryRoutingPolicyView | null>(null);
  const [giftCards, setGiftCards] = useState<readonly GiftCardView[]>([]);
  const [bulkJobs, setBulkJobs] = useState<readonly BulkJobView[]>([]);
  const [cohorts, setCohorts] = useState<readonly Record<string, unknown>[]>([]);
  const [funnel, setFunnel] = useState<readonly Record<string, unknown>[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Gift card issue form
  const [gcAmount, setGcAmount] = useState('50.00');
  const [gcCustomCode, setGcCustomCode] = useState('');
  const [issuedCode, setIssuedCode] = useState<string | null>(null);

  // Routing policy form
  const [routingStrategy, setRoutingStrategy] = useState<string>('fewest_splits');
  const [allowSplits, setAllowSplits] = useState(true);
  const [maxSplits, setMaxSplits] = useState(3);

  // Bulk job form
  const [bulkKind, setBulkKind] = useState<'catalog_import' | 'inventory_import' | 'customer_import' | 'catalog_export'>('catalog_import');
  const [bulkCsv, setBulkCsv] = useState('handle,title,sku,price_minor\n');

  // Adapter config form
  const [adapterKind, setAdapterKind] = useState<'vnpay' | 'momo' | 'zalopay' | 'paypal' | 'meilisearch'>('vnpay');
  const [adapterEnabled, setAdapterEnabled] = useState(true);
  const [adapterEndpoint, setAdapterEndpoint] = useState('');
  const [adapterPubId, setAdapterPubId] = useState('');
  const [adapterSecret, setAdapterSecret] = useState('');

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [layout, routing, gcRes, bjRes] = await Promise.all([
        client.adminGetThemeLayout(pageKey),
        client.adminGetRoutingPolicy(),
        client.adminListGiftCards(),
        client.adminListBulkJobs(),
      ]);
      setSectionsCount(layout.draft_sections.length);
      setRoutingPolicy(routing);
      setRoutingStrategy(routing.strategy);
      setAllowSplits(Boolean(routing.allow_split_shipments));
      setMaxSplits(routing.max_splits_per_order ?? 3);
      setGiftCards(gcRes.items ?? []);
      setBulkJobs(bjRes.items ?? []);

      if (typeof client.adminGetCohortAnalytics === 'function') {
        const [cRes, fRes] = await Promise.all([
          client.adminGetCohortAnalytics().catch(() => ({ items: [] })),
          client.adminGetFunnelAnalytics().catch(() => ({ items: [] })),
        ]);
        setCohorts(cRes.items ?? []);
        setFunnel(fRes.items ?? []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load Community v1.1 operations');
    }
  }, [client, pageKey]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const onIssueGiftCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const minor = parseMoneyToMinor(gcAmount, currency);
    if (minor === null || minor <= 0) return;
    const ok = await ensureStepUp('issuing a gift card');
    if (!ok) return;
    setError(null);
    try {
      const created = await client.adminIssueGiftCard({
        currency,
        initial_amount_minor: minor,
        code: gcCustomCode.trim() || undefined,
      });
      const custom = gcCustomCode.trim();
      setIssuedCode(custom ? custom.toUpperCase() : `****${created.last_four}`);
      setGcCustomCode('');
      pushToast('Gift card issued. Copy the one-time code now.', 'success');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue gift card');
    }
  };

  const onSaveRouting = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await client.adminUpsertRoutingPolicy({
        strategy: routingStrategy as 'fewest_splits' | 'nearest_region' | 'priority_order',
        allow_split_shipments: allowSplits,
        max_splits_per_order: maxSplits,
        prefer_single_location_when_possible: true,
      });
      pushToast('Inventory routing policy saved.', 'success');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save routing policy');
    }
  };

  const onCreateBulkJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await client.adminCreateBulkJob({
        job_kind: bulkKind,
        format: 'csv',
        input_payload: bulkCsv,
      });
      pushToast('Async bulk job queued for worker execution.', 'success');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create bulk job');
    }
  };

  const onSaveAdapter = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await ensureStepUp(`configuring ${adapterKind} adapter`);
    if (!ok) return;
    setError(null);
    try {
      await client.adminUpsertAdapterConfig('true', adapterKind, {
        enabled: adapterEnabled,
        endpoint_url: adapterEndpoint.trim() || undefined,
        public_identifier: adapterPubId.trim() || undefined,
        secret: adapterSecret.trim() || undefined,
      });
      setAdapterSecret('');
      pushToast(`Adapter "${adapterKind}" configuration saved (encrypted at rest).`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save adapter config');
    }
  };

  return (
    <div className="stack-lg" data-testid="wave2-workspace-page">
      <PageHeader
        title="Community v1.1 Operations"
        subtitle="Live gift cards, multi-warehouse inventory routing, async bulk jobs, cohort/funnel analytics, and payment/search adapters."
        actions={
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadAll()}>
            <RefreshCw size={14} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      <div className="tabs" role="tablist">
        {(
          [
            ['overview', 'Overview'],
            ['gift_cards', `Gift Cards (${giftCards.length})`],
            ['routing', 'Inventory Routing'],
            ['bulk_jobs', `Bulk Jobs (${bulkJobs.length})`],
            ['analytics', 'Cohorts & Funnel'],
            ['adapters', 'Gateways & Search'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" role="tab" className="tab-btn" aria-selected={tab === k} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="banner banner-danger">
          {error}
        </div>
      )}

      {tab === 'overview' && (
        <div className="grid-2">
          <section className="card">
            <h2 className="card-title">Visual Theme Layout Editor</h2>
            <p className="text-sm">
              Page <code>{pageKey}</code> draft sections: <strong>{sectionsCount}</strong>
            </p>
          </section>
          <section className="card">
            <h2 className="card-title">Inventory Routing Policy</h2>
            <p className="text-sm">
              Active strategy: <strong>{routingStrategy}</strong> (max splits: {routingPolicy?.max_splits_per_order ?? maxSplits})
            </p>
          </section>
          <section className="card">
            <h2 className="card-title">Gift Cards &amp; Store Credit</h2>
            <p className="text-sm">
              Issued gift cards: <strong>{giftCards.length}</strong>
            </p>
          </section>
          <section className="card">
            <h2 className="card-title">Bulk Import / Export Jobs</h2>
            <p className="text-sm">
              Recent batch jobs: <strong>{bulkJobs.length}</strong>
            </p>
          </section>
        </div>
      )}

      {tab === 'gift_cards' && (
        <div className="stack-md">
          <form className="card row" style={{ gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }} onSubmit={onIssueGiftCard}>
            <label className="field">
              <span className="field-label">Amount ({currency})</span>
              <input className="input mono" value={gcAmount} onChange={(e) => setGcAmount(e.target.value)} required />
            </label>
            <label className="field" style={{ flex: 1, minWidth: 200 }}>
              <span className="field-label">Custom Code (optional)</span>
              <input className="input mono" value={gcCustomCode} onChange={(e) => setGcCustomCode(e.target.value)} placeholder="AUTO-GENERATED IF EMPTY" />
            </label>
            <button type="submit" className="btn btn-primary btn-sm">
              <Gift size={14} aria-hidden="true" />
              Issue Gift Card (Step-Up MFA)
            </button>
          </form>
          {issuedCode && (
            <div className="banner banner-info">
              <strong>One-Time Gift Card Code:</strong> <code className="mono">{issuedCode}</code> (hashed via SHA-256 in database)
            </div>
          )}
          <div className="card">
            <ResponsiveTable
              rows={giftCards}
              rowKey={(g) => g.id}
              emptyTitle="No gift cards issued"
              emptyDescription="Issue gift cards above for storefront balance lookup and redemption."
              columns={[
                { key: 'id', header: 'Card', render: (g) => <code className="mono">****{g.last_four}</code> },
                { key: 'bal', header: 'Balance', align: 'right', render: (g) => <span className="num">{formatMoney(g.balance_minor, g.currency)}</span> },
                { key: 'init', header: 'Initial', align: 'right', render: (g) => <span className="num">{formatMoney(g.initial_amount_minor, g.currency)}</span> },
                { key: 'st', header: 'Status', render: (g) => <StatusBadge status={g.status} /> },
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'routing' && (
        <form className="card stack-md" onSubmit={onSaveRouting}>
          <div className="row" style={{ gap: 8 }}>
            <RouteIcon size={18} aria-hidden="true" />
            <h2 className="card-title">Multi-Warehouse Fulfillment Routing Policy</h2>
          </div>
          <div className="grid-2">
            <label className="field">
              <span className="field-label">Routing Strategy</span>
              <select className="select" value={routingStrategy} onChange={(e) => setRoutingStrategy(e.target.value)}>
                <option value="fewest_splits">fewest_splits (Minimize Parcels)</option>
                <option value="nearest_region">nearest_region (Lowest Transit Distance)</option>
                <option value="priority_order">priority_order (Strict Warehouse Priority)</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">Max Splits Per Order</span>
              <input type="number" min={1} max={10} className="input num" value={maxSplits} onChange={(e) => setMaxSplits(Number(e.target.value) || 1)} />
            </label>
          </div>
          <label className="row" style={{ gap: 8 }}>
            <input type="checkbox" checked={allowSplits} onChange={(e) => setAllowSplits(e.target.checked)} />
            Allow automatic multi-warehouse split shipments
          </label>
          <div>
            <button type="submit" className="btn btn-primary btn-sm">Save Routing Policy</button>
          </div>
        </form>
      )}

      {tab === 'bulk_jobs' && (
        <div className="stack-md">
          <form className="card stack-sm" onSubmit={onCreateBulkJob}>
            <div className="row" style={{ gap: 8 }}>
              <Upload size={16} aria-hidden="true" />
              <h2 className="card-title">Queue Async CSV Bulk Import Job</h2>
            </div>
            <label className="field" style={{ maxWidth: 280 }}>
              <span className="field-label">Job Kind</span>
              <select className="select" value={bulkKind} onChange={(e) => setBulkKind(e.target.value as typeof bulkKind)}>
                <option value="catalog_import">Catalog CSV Import</option>
                <option value="inventory_import">Inventory CSV Import</option>
                <option value="customer_import">Customers CSV Import</option>
                <option value="catalog_export">Catalog CSV Export</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">CSV Content</span>
              <textarea className="textarea mono" rows={4} value={bulkCsv} onChange={(e) => setBulkCsv(e.target.value)} required />
            </label>
            <div>
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={14} aria-hidden="true" />
                Queue Bulk Job
              </button>
            </div>
          </form>
          <div className="card">
            <ResponsiveTable
              rows={bulkJobs}
              rowKey={(j) => j.id}
              emptyTitle="No bulk jobs recorded"
              emptyDescription="Queued catalog, inventory, and customer CSV jobs appear here."
              columns={[
                { key: 'kind', header: 'Job Kind', render: (j) => <code className="mono">{j.job_kind}</code> },
                { key: 'status', header: 'Status', render: (j) => <StatusBadge status={j.status} /> },
                { key: 'rows', header: 'Processed / Total', align: 'right', render: (j) => <span className="num">{j.processed_rows} / {j.total_rows}</span> },
                { key: 'err', header: 'Failed', align: 'right', render: (j) => <Badge variant={j.failed_rows > 0 ? 'danger' : 'neutral'}>{j.failed_rows}</Badge> },
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'analytics' && (
        <div className="stack-md">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row" style={{ gap: 8 }}>
              <BarChart3 size={18} aria-hidden="true" />
              <h2 className="card-title">Cohort Retention &amp; Checkout Funnel</h2>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={async () => {
                await client.adminRefreshAnalytics();
                pushToast('Analytics aggregates refreshed from live orders.', 'success');
                await loadAll();
              }}
            >
              <RefreshCw size={14} aria-hidden="true" />
              Refresh Aggregates
            </button>
          </div>
          <div className="grid-2">
            <div className="card">
              <h3 className="card-title" style={{ marginBottom: 8 }}>Cohorts ({cohorts.length})</h3>
              <pre className="mono" style={{ fontSize: 12, overflowX: 'auto' }}>
                {cohorts.length > 0 ? JSON.stringify(cohorts.slice(0, 10), null, 2) : 'Click Refresh Aggregates to compute retention cohorts.'}
              </pre>
            </div>
            <div className="card">
              <h3 className="card-title" style={{ marginBottom: 8 }}>Checkout Funnel ({funnel.length})</h3>
              <pre className="mono" style={{ fontSize: 12, overflowX: 'auto' }}>
                {funnel.length > 0 ? JSON.stringify(funnel.slice(0, 10), null, 2) : 'Click Refresh Aggregates to compute funnel metrics.'}
              </pre>
            </div>
          </div>
        </div>
      )}

      {tab === 'adapters' && (
        <div className="stack-md">
          <form className="card stack-md" onSubmit={onSaveAdapter}>
            <h2 className="card-title">Payment Gateways &amp; Search Adapters (FQMF2 Encrypted)</h2>
            <div className="grid-2">
              <label className="field">
                <span className="field-label">Adapter</span>
                <select className="select" value={adapterKind} onChange={(e) => setAdapterKind(e.target.value as typeof adapterKind)}>
                  <option value="vnpay">VNPay Gateway</option>
                  <option value="momo">MoMo Wallet</option>
                  <option value="zalopay">ZaloPay Wallet</option>
                  <option value="paypal">PayPal Commerce</option>
                  <option value="meilisearch">Meilisearch Index</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Endpoint URL</span>
                <input className="input mono" value={adapterEndpoint} onChange={(e) => setAdapterEndpoint(e.target.value)} placeholder="https://..." />
              </label>
              <label className="field">
                <span className="field-label">Public Identifier (TMN / Partner Code / Index)</span>
                <input className="input mono" value={adapterPubId} onChange={(e) => setAdapterPubId(e.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">Secret Key / Hash Secret</span>
                <input type="password" className="input mono" value={adapterSecret} onChange={(e) => setAdapterSecret(e.target.value)} />
              </label>
            </div>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <label className="row" style={{ gap: 6 }}>
                <input type="checkbox" checked={adapterEnabled} onChange={(e) => setAdapterEnabled(e.target.checked)} />
                Enable adapter
              </label>
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    try {
                      const res = await client.adminSyncMeilisearch();
                      pushToast(`Synced ${res.indexed_documents} products to Meilisearch (${res.index_uid}).`, 'success');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Meilisearch sync failed');
                    }
                  }}
                >
                  <Search size={14} aria-hidden="true" />
                  Sync Meilisearch Index
                </button>
                <button type="submit" className="btn btn-primary btn-sm">Save Adapter (Step-Up MFA)</button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
