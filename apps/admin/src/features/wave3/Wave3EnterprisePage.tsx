import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Download, Layers, Plus, RefreshCw, Shield, Store } from 'lucide-react';
import { Badge, PageHeader, ResponsiveTable, StatusBadge } from '../../components/ui';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/ToastContext';
import { formatMoney, parseMoneyToMinor } from '../../lib/money';

type EntTab = 'overview' | 'b2b' | 'bundles' | 'pos' | 'security';

export const Wave3EnterprisePage: React.FC = () => {
  const { client, user, ensureStepUp } = useAuth();
  const { pushToast } = useToast();
  const currency = user?.store_currency ?? 'USD';

  const [tab, setTab] = useState<EntTab>('overview');
  const [orgs, setOrgs] = useState<readonly Record<string, unknown>[]>([]);
  const [quotes, setQuotes] = useState<readonly Record<string, unknown>[]>([]);
  const [bundles, setBundles] = useState<readonly Record<string, unknown>[]>([]);
  const [registers, setRegisters] = useState<readonly Record<string, unknown>[]>([]);
  const [shifts, setShifts] = useState<readonly Record<string, unknown>[]>([]);
  const [siemNdjson, setSiemNdjson] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Create B2B Org form
  const [orgSlug, setOrgSlug] = useState('');
  const [orgName, setOrgName] = useState('');
  const [orgTaxId, setOrgTaxId] = useState('');
  const [orgTerms, setOrgTerms] = useState('net_30');
  const [orgCreditInput, setOrgCreditInput] = useState('5000.00');

  // Create SSO Provider form
  const [ssoSlug, setSsoSlug] = useState('okta-corp');
  const [ssoIssuer, setSsoIssuer] = useState('');
  const [ssoClientId, setSsoClientId] = useState('');
  const [ssoSecret, setSsoSecret] = useState('');

  // Create SIEM Sink form
  const [siemKind, setSiemKind] = useState<'datadog' | 'splunk' | 's3' | 'webhook'>('webhook');
  const [siemUrl, setSiemUrl] = useState('');

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [orgsRes, bundlesRes, ndjson, quotesRes, regRes, shiftRes] = await Promise.all([
        client.adminListB2bOrganizations(),
        client.adminListBundles(),
        client.adminExportSiemAuditNdjson(),
        typeof client.adminListB2bQuotes === 'function'
          ? client.adminListB2bQuotes().catch(() => ({ items: [] }))
          : Promise.resolve({ items: [] }),
        typeof client.adminListPosRegisters === 'function'
          ? client.adminListPosRegisters().catch(() => ({ items: [] }))
          : Promise.resolve({ items: [] }),
        typeof client.adminListPosShifts === 'function'
          ? client.adminListPosShifts().catch(() => ({ items: [] }))
          : Promise.resolve({ items: [] }),
      ]);
      setOrgs(orgsRes.items ?? []);
      setBundles(bundlesRes.items ?? []);
      setSiemNdjson(ndjson);
      setQuotes(quotesRes.items ?? []);
      setRegisters(regRes.items ?? []);
      setShifts(shiftRes.items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load Enterprise v2.0 status');
    }
  }, [client]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const siemEventsCount = siemNdjson
    .split('\n')
    .filter((l) => l.trim().length > 0).length;

  const onCreateB2bOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    const creditMinor = parseMoneyToMinor(orgCreditInput, currency);
    if (creditMinor === null) return;
    setError(null);
    try {
      await client.adminCreateB2bOrganization({
        slug: orgSlug.trim().toLowerCase(),
        name: orgName.trim(),
        tax_id: orgTaxId.trim() || null,
        payment_terms: orgTerms,
        credit_limit_minor: creditMinor,
        currency,
      });
      setOrgSlug('');
      setOrgName('');
      setOrgTaxId('');
      pushToast('B2B corporate organization created.', 'success');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create B2B organization');
    }
  };

  const onSaveSso = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await ensureStepUp('configuring Enterprise OIDC SSO provider');
    if (!ok) return;
    setError(null);
    try {
      await client.adminUpsertSsoProvider('true', {
        slug: ssoSlug.trim().toLowerCase(),
        display_name: ssoSlug.trim(),
        protocol: 'oidc',
        issuer_url: ssoIssuer.trim(),
        client_id: ssoClientId.trim(),
        client_secret: ssoSecret.trim(),
        enabled: true,
      });
      setSsoSecret('');
      pushToast('Enterprise OIDC SSO provider configured.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to configure SSO provider');
    }
  };

  const onSaveSiem = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await ensureStepUp('configuring SIEM audit sink');
    if (!ok) return;
    setError(null);
    try {
      await client.adminUpsertSiemSink('true', siemKind, {
        endpoint_url: siemUrl.trim(),
        enabled: true,
      });
      pushToast(`SIEM sink (${siemKind}) configured.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to configure SIEM sink');
    }
  };

  const downloadSiemNdjson = () => {
    const blob = new Blob([siemNdjson], { type: 'application/x-ndjson' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ferqora-siem-audit-${new Date().toISOString().slice(0, 10)}.ndjson`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="stack-lg" data-testid="wave3-enterprise-page">
      <PageHeader
        title="Enterprise v2.0 Workspace"
        subtitle="B2B organizations & quotes, composite bundles, POS registers/shifts, OIDC SSO/SCIM, and SIEM audit export."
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
            ['b2b', `B2B Orgs (${orgs.length}) & Quotes (${quotes.length})`],
            ['bundles', `Bundles (${bundles.length})`],
            ['pos', `POS Registers (${registers.length}) & Shifts (${shifts.length})`],
            ['security', 'SSO, SCIM & SIEM'],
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
            <h2 className="card-title">B2B Organizations</h2>
            <p className="text-sm">
              Active corporate buyer orgs: <strong>{orgs.length}</strong> (Quotes: <strong>{quotes.length}</strong>)
            </p>
          </section>
          <section className="card">
            <h2 className="card-title">Composite Bundles &amp; Kits</h2>
            <p className="text-sm">
              Configured BOM bundles: <strong>{bundles.length}</strong>
            </p>
          </section>
          <section className="card">
            <h2 className="card-title">SIEM Audit Stream</h2>
            <p className="text-sm">
              Recent scrubbed NDJSON events: <strong>{siemEventsCount}</strong>
            </p>
          </section>
          <section className="card">
            <h2 className="card-title">POS Registers &amp; Shifts</h2>
            <p className="text-sm">
              Registers: <strong>{registers.length}</strong>, Shifts recorded: <strong>{shifts.length}</strong>
            </p>
          </section>
        </div>
      )}

      {tab === 'b2b' && (
        <div className="stack-md">
          <form className="card stack-md" onSubmit={onCreateB2bOrg}>
            <div className="row" style={{ gap: 8 }}>
              <Building2 size={18} aria-hidden="true" />
              <h2 className="card-title">Create B2B Corporate Organization</h2>
            </div>
            <div className="grid-2">
              <label className="field">
                <span className="field-label">Organization Slug</span>
                <input className="input mono" value={orgSlug} onChange={(e) => setOrgSlug(e.target.value)} placeholder="acme-vn" required />
              </label>
              <label className="field">
                <span className="field-label">Company Name</span>
                <input className="input" value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="Acme Enterprise Ltd" required />
              </label>
              <label className="field">
                <span className="field-label">Tax ID / MST</span>
                <input className="input mono" value={orgTaxId} onChange={(e) => setOrgTaxId(e.target.value)} placeholder="0101234567" />
              </label>
              <label className="field">
                <span className="field-label">Payment Terms</span>
                <select className="select" value={orgTerms} onChange={(e) => setOrgTerms(e.target.value)}>
                  <option value="net_0">Net 0 (Due on receipt)</option>
                  <option value="net_15">Net 15</option>
                  <option value="net_30">Net 30</option>
                  <option value="net_60">Net 60</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Credit Limit ({currency})</span>
                <input className="input mono" value={orgCreditInput} onChange={(e) => setOrgCreditInput(e.target.value)} required />
              </label>
            </div>
            <div>
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={14} aria-hidden="true" />
                Create B2B Organization
              </button>
            </div>
          </form>

          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 10 }}>Organizations ({orgs.length})</h3>
            <ResponsiveTable
              rows={orgs}
              rowKey={(o) => String(o.id)}
              emptyTitle="No B2B organizations yet"
              emptyDescription="Create corporate buyer accounts with credit limits and Net 15/30/60 terms."
              columns={[
                { key: 'name', header: 'Organization', render: (o) => <strong>{String(o.name ?? '')}</strong> },
                { key: 'slug', header: 'Slug', render: (o) => <code className="mono">{String(o.slug ?? '')}</code> },
                { key: 'terms', header: 'Terms', render: (o) => <Badge variant="neutral">{String(o.payment_terms ?? 'net_0')}</Badge> },
                {
                  key: 'credit',
                  header: 'Credit Used / Limit',
                  align: 'right',
                  render: (o) => (
                    <span className="num">
                      {formatMoney(Number(o.credit_used_minor ?? 0), String(o.currency ?? currency))} /{' '}
                      {formatMoney(Number(o.credit_limit_minor ?? 0), String(o.currency ?? currency))}
                    </span>
                  ),
                },
              ]}
            />
          </div>

          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 10 }}>B2B Quotes ({quotes.length})</h3>
            <ResponsiveTable
              rows={quotes}
              rowKey={(q) => String(q.id)}
              emptyTitle="No B2B quotes yet"
              emptyDescription="B2B contract quotes and their order conversion status appear here."
              columns={[
                { key: 'num', header: 'Quote #', render: (q) => <code className="mono">{String(q.quote_number ?? '')}</code> },
                { key: 'org', header: 'Organization', render: (q) => <span>{String(q.organization_name ?? '')}</span> },
                { key: 'st', header: 'Status', render: (q) => <StatusBadge status={String(q.status ?? 'draft')} /> },
                { key: 'tot', header: 'Total', align: 'right', render: (q) => <span className="num">{formatMoney(Number(q.total_minor ?? 0), currency)}</span> },
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'bundles' && (
        <div className="card stack-md">
          <div className="row" style={{ gap: 8 }}>
            <Layers size={18} aria-hidden="true" />
            <h2 className="card-title">Composite Product Bundles ({bundles.length})</h2>
          </div>
          <ResponsiveTable
            rows={bundles}
            rowKey={(b) => String(b.id)}
            emptyTitle="No composite bundles configured"
            emptyDescription="Composite BOM bundles reserve all child SKUs atomically at checkout."
            columns={[
              { key: 'id', header: 'Bundle ID', render: (b) => <code className="mono">{String(b.id ?? '').slice(0, 8)}</code> },
              { key: 'kind', header: 'Kind', render: (b) => <Badge variant="neutral">{String(b.bundle_kind ?? 'fixed_bundle')}</Badge> },
              { key: 'parent', header: 'Parent Product', render: (b) => <code className="mono">{String(b.parent_product_id ?? '').slice(0, 8)}</code> },
            ]}
          />
        </div>
      )}

      {tab === 'pos' && (
        <div className="grid-2">
          <div className="card stack-sm">
            <div className="row" style={{ gap: 8 }}>
              <Store size={16} aria-hidden="true" />
              <h2 className="card-title">POS Registers ({registers.length})</h2>
            </div>
            <ResponsiveTable
              rows={registers}
              rowKey={(r) => String(r.id)}
              emptyTitle="No POS registers"
              emptyDescription="Configured point-of-sale terminals appear here."
              columns={[
                { key: 'code', header: 'Code', render: (r) => <code className="mono">{String(r.code ?? '')}</code> },
                { key: 'name', header: 'Name', render: (r) => <strong>{String(r.name ?? '')}</strong> },
                { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.active ? 'active' : 'disabled'} /> },
              ]}
            />
          </div>
          <div className="card stack-sm">
            <h2 className="card-title">POS Shifts ({shifts.length})</h2>
            <ResponsiveTable
              rows={shifts}
              rowKey={(s) => String(s.id)}
              emptyTitle="No POS shifts recorded"
              emptyDescription="Open and closed cashier shifts appear here with cash reconciliation."
              columns={[
                { key: 'id', header: 'Shift', render: (s) => <code className="mono">{String(s.id ?? '').slice(0, 8)}</code> },
                { key: 'st', header: 'Status', render: (s) => <StatusBadge status={String(s.status ?? 'open')} /> },
                { key: 'open', header: 'Opening Cash', align: 'right', render: (s) => <span className="num">{formatMoney(Number(s.opening_cash_minor ?? 0), String(s.currency ?? currency))}</span> },
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'security' && (
        <div className="stack-md">
          <form className="card stack-md" onSubmit={onSaveSso}>
            <div className="row" style={{ gap: 8 }}>
              <Shield size={18} aria-hidden="true" />
              <h2 className="card-title">Enterprise OIDC SSO Provider (RFC 7636 PKCE)</h2>
            </div>
            <div className="grid-2">
              <label className="field">
                <span className="field-label">Provider Slug</span>
                <input className="input mono" value={ssoSlug} onChange={(e) => setSsoSlug(e.target.value)} required />
              </label>
              <label className="field">
                <span className="field-label">OIDC Issuer URL</span>
                <input className="input mono" value={ssoIssuer} onChange={(e) => setSsoIssuer(e.target.value)} placeholder="https://idp.company.com" required />
              </label>
              <label className="field">
                <span className="field-label">Client ID</span>
                <input className="input mono" value={ssoClientId} onChange={(e) => setSsoClientId(e.target.value)} required />
              </label>
              <label className="field">
                <span className="field-label">Client Secret (FQMF2 Encrypted)</span>
                <input type="password" className="input mono" value={ssoSecret} onChange={(e) => setSsoSecret(e.target.value)} required />
              </label>
            </div>
            <div>
              <button type="submit" className="btn btn-primary btn-sm">Save OIDC Provider (Step-Up MFA)</button>
            </div>
          </form>

          <form className="card stack-md" onSubmit={onSaveSiem}>
            <div className="row-between">
              <h2 className="card-title">SIEM Audit Stream ({siemEventsCount} events)</h2>
              <button type="button" className="btn btn-secondary btn-sm" onClick={downloadSiemNdjson}>
                <Download size={14} aria-hidden="true" />
                Download NDJSON
              </button>
            </div>
            <div className="grid-2">
              <label className="field">
                <span className="field-label">Sink Kind</span>
                <select className="select" value={siemKind} onChange={(e) => setSiemKind(e.target.value as typeof siemKind)}>
                  <option value="webhook">HTTPS Webhook</option>
                  <option value="datadog">Datadog Logs</option>
                  <option value="splunk">Splunk HEC</option>
                  <option value="s3">S3 Archive</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Endpoint URL</span>
                <input className="input mono" value={siemUrl} onChange={(e) => setSiemUrl(e.target.value)} placeholder="https://siem.company.com/ingest" required />
              </label>
            </div>
            <div>
              <button type="submit" className="btn btn-primary btn-sm">Save SIEM Sink (Step-Up MFA)</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
