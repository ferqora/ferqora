import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CreditCard,
  Globe2,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  AdminPaymentProvidersResponse,
  PaymentProviderLifecycleState,
  StoreStripeConfigView,
  StripeMode,
  TaxCalculationAuditView,
  TaxJurisdictionConfigView,
  TaxJurisdictionStatus,
  TaxProviderConfigView,
  TaxProviderLifecycleState,
} from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/ToastContext';
import { Badge, LoadingSkeleton, Modal, PageHeader } from '../../components/ui';

const STATUS_OPTIONS: readonly TaxJurisdictionStatus[] = [
  'not_configured',
  'pending_review',
  'test_only',
  'approved_for_activation',
  'active',
  'blocked',
];

const REGIME_OPTIONS = [
  'vat',
  'sales_tax',
  'gst',
  'consumption_tax',
  'digital_services_tax',
  'zero_tax',
] as const;

const PAYMENT_LIFECYCLE_OPTIONS: readonly PaymentProviderLifecycleState[] = [
  'unconfigured',
  'test_only',
  'pending_review',
  'approved',
  'active',
  'suspended',
];

const TAX_PROVIDER_LIFECYCLE_OPTIONS: readonly TaxProviderLifecycleState[] = [
  'unconfigured',
  'test_only',
  'pending_review',
  'approved',
  'active',
  'suspended',
];

export const TaxPaymentsPage: React.FC = () => {
  const { client, ensureStepUp } = useAuth();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [jurisdictions, setJurisdictions] = useState<readonly TaxJurisdictionConfigView[]>([]);
  const [activeJurisdictions, setActiveJurisdictions] = useState(0);
  const [taxProviders, setTaxProviders] = useState<readonly TaxProviderConfigView[]>([]);
  const [paymentData, setPaymentData] = useState<AdminPaymentProvidersResponse | null>(null);
  const [taxAudits, setTaxAudits] = useState<readonly TaxCalculationAuditView[]>([]);
  const [stripeConfigs, setStripeConfigs] = useState<readonly StoreStripeConfigView[]>([]);

  // Stripe merchant config form
  const [stripeMode, setStripeMode] = useState<StripeMode>('test');
  const [stripeEnabled, setStripeEnabled] = useState(true);
  const [stripeAccountId, setStripeAccountId] = useState('');
  const [stripePk, setStripePk] = useState('');
  const [stripeSk, setStripeSk] = useState('');
  const [stripeWhsec, setStripeWhsec] = useState('');
  const [stripeCaptureMethod, setStripeCaptureMethod] = useState<'automatic' | 'manual'>('automatic');
  const [savingStripe, setSavingStripe] = useState(false);

  // Stripe secret rotation modal
  const [rotateMode, setRotateMode] = useState<StripeMode | null>(null);
  const [rotateSk, setRotateSk] = useState('');
  const [rotateWhsec, setRotateWhsec] = useState('');
  const [rotateGraceHours, setRotateGraceHours] = useState(24);

  // Payment provider upsert modal
  const [editPayProviderId, setEditPayProviderId] = useState<string | null>(null);
  const [payLifecycle, setPayLifecycle] = useState<PaymentProviderLifecycleState>('test_only');
  const [payAccountRef, setPayAccountRef] = useState('');
  const [payAccountCountry, setPayAccountCountry] = useState('US');
  const [paySettlementCurrency, setPaySettlementCurrency] = useState('USD');
  const [payMethodsCsv, setPayMethodsCsv] = useState('card');
  const [payCountriesCsv, setPayCountriesCsv] = useState('US');
  const [payCaptureMethod, setPayCaptureMethod] = useState('automatic');
  const [paySecret, setPaySecret] = useState('');
  const [savingPayProvider, setSavingPayProvider] = useState(false);

  // Tax provider upsert form
  const [taxProviderId, setTaxProviderId] = useState('ferqora_internal_tax_v1');
  const [taxProviderName, setTaxProviderName] = useState('FERQORA Internal Tax Engine');
  const [taxProviderLifecycle, setTaxProviderLifecycle] =
    useState<TaxProviderLifecycleState>('test_only');
  const [taxProviderCountriesCsv, setTaxProviderCountriesCsv] = useState('US,VN');
  const [savingTaxProvider, setSavingTaxProvider] = useState(false);

  // Jurisdiction editor form
  const [countryCode, setCountryCode] = useState('US');
  const [regionCode, setRegionCode] = useState('');
  const [jurisStatus, setJurisStatus] = useState<TaxJurisdictionStatus>('test_only');
  const [taxRegime, setTaxRegime] = useState<string>('sales_tax');
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [reverseCharge, setReverseCharge] = useState(false);
  const [savingJuris, setSavingJuris] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [jRes, tpRes, pRes, aRes, sRes] = await Promise.all([
        client.adminListTaxJurisdictions(),
        client.adminListTaxProviders(),
        client.adminListPaymentProviders(),
        client.adminListTaxAudits({ limit: 25 }),
        typeof client.adminListStripeConfigs === 'function'
          ? client.adminListStripeConfigs().catch(() => ({ items: [] as StoreStripeConfigView[] }))
          : Promise.resolve({ items: [] as StoreStripeConfigView[] }),
      ]);
      setJurisdictions(jRes.items ?? []);
      setActiveJurisdictions(jRes.active_jurisdictions_count ?? 0);
      setTaxProviders(tpRes.configured_providers ?? []);
      setPaymentData(pRes);
      setTaxAudits(aRes.items ?? []);
      setStripeConfigs(sRes.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load global tax & payment architecture');
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveStripe = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingStripe(true);
    setError(null);
    try {
      const stepUpOk = await ensureStepUp(`configuring Stripe (${stripeMode}) credentials`);
      if (!stepUpOk) return;
      await client.adminUpsertStripeConfig('true', {
        mode: stripeMode,
        enabled: stripeEnabled,
        stripe_account_id: stripeAccountId.trim(),
        publishable_key: stripePk.trim(),
        secret_key: stripeSk.trim(),
        webhook_secret: stripeWhsec.trim(),
        capture_method: stripeCaptureMethod,
      });
      setStripeSk('');
      setStripeWhsec('');
      pushToast(`Stripe (${stripeMode}) credentials encrypted and saved.`, 'success');
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save Stripe configuration';
      setError(msg);
      pushToast(msg, 'danger');
    } finally {
      setSavingStripe(false);
    }
  };

  const handleRotateStripe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rotateMode) return;
    setError(null);
    try {
      const stepUpOk = await ensureStepUp(`rotating Stripe (${rotateMode}) secrets`);
      if (!stepUpOk) return;
      await client.adminRotateStripeSecrets('true', {
        mode: rotateMode,
        ...(rotateSk.trim() ? { new_secret_key: rotateSk.trim() } : {}),
        ...(rotateWhsec.trim() ? { new_webhook_secret: rotateWhsec.trim() } : {}),
        webhook_grace_hours: rotateGraceHours,
      });
      setRotateMode(null);
      setRotateSk('');
      setRotateWhsec('');
      pushToast(`Stripe (${rotateMode}) secrets rotated with grace window.`, 'success');
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to rotate Stripe secrets';
      setError(msg);
      pushToast(msg, 'danger');
    }
  };

  const handleRevokeStripe = async (mode: StripeMode) => {
    setError(null);
    try {
      const stepUpOk = await ensureStepUp(`revoking Stripe (${mode}) configuration`);
      if (!stepUpOk) return;
      await client.adminRevokeStripeConfig('true', mode);
      pushToast(`Stripe (${mode}) configuration revoked.`, 'success');
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to revoke Stripe configuration';
      setError(msg);
      pushToast(msg, 'danger');
    }
  };

  const openPaymentProviderModal = (providerId: string) => {
    const existing = paymentData?.configured_providers.find((c) => c.provider_id === providerId);
    const descriptor = paymentData?.descriptors.find((d) => d.provider_id === providerId);
    setEditPayProviderId(providerId);
    setPayLifecycle(existing?.lifecycle_state ?? descriptor?.default_lifecycle_state ?? 'test_only');
    setPayAccountRef(existing?.account_reference ?? '');
    setPayAccountCountry(existing?.account_country_code ?? 'US');
    setPaySettlementCurrency(existing?.settlement_currency ?? 'USD');
    setPayMethodsCsv(
      (existing?.enabled_payment_methods ?? descriptor?.supported_payment_methods ?? ['card']).join(', ')
    );
    setPayCountriesCsv((existing?.allowed_countries ?? ['US']).join(', '));
    setPayCaptureMethod(existing?.capture_method ?? 'automatic');
    setPaySecret('');
  };

  const handleSavePaymentProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPayProviderId) return;
    setSavingPayProvider(true);
    setError(null);
    try {
      const stepUpOk = await ensureStepUp(`updating payment provider ${editPayProviderId}`);
      if (!stepUpOk) return;
      await client.adminUpsertPaymentProvider(
        editPayProviderId,
        {
          lifecycle_state: payLifecycle,
          account_reference: payAccountRef.trim() || null,
          account_country_code: payAccountCountry.trim().toUpperCase() || null,
          settlement_currency: paySettlementCurrency.trim().toUpperCase() || null,
          enabled_payment_methods: payMethodsCsv
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          allowed_countries: payCountriesCsv
            .split(',')
            .map((s) => s.trim().toUpperCase())
            .filter(Boolean),
          capture_method: payCaptureMethod,
          ...(paySecret.trim() ? { credentials_secret: paySecret.trim() } : {}),
        },
        'true'
      );
      setEditPayProviderId(null);
      pushToast(`Payment provider ${editPayProviderId} updated.`, 'success');
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update payment provider';
      setError(msg);
      pushToast(msg, 'danger');
    } finally {
      setSavingPayProvider(false);
    }
  };

  const handleSaveTaxProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTaxProvider(true);
    setError(null);
    try {
      const stepUpOk = await ensureStepUp(`configuring tax provider ${taxProviderId}`);
      if (!stepUpOk) return;
      await client.adminUpsertTaxProvider(
        taxProviderId.trim(),
        {
          display_name: taxProviderName.trim(),
          lifecycle_state: taxProviderLifecycle,
          supported_countries: taxProviderCountriesCsv
            .split(',')
            .map((s) => s.trim().toUpperCase())
            .filter(Boolean),
          fail_closed_on_outage: true,
        },
        'true'
      );
      pushToast(`Tax provider ${taxProviderId} saved.`, 'success');
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save tax provider';
      setError(msg);
      pushToast(msg, 'danger');
    } finally {
      setSavingTaxProvider(false);
    }
  };

  const handleSaveJurisdiction = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingJuris(true);
    setError(null);
    try {
      const stepUpOk = await ensureStepUp('Update tax jurisdiction governance');
      if (!stepUpOk) {
        setSavingJuris(false);
        return;
      }
      await client.adminUpsertTaxJurisdiction(
        countryCode.trim().toUpperCase(),
        {
          region_code: regionCode.trim().toUpperCase() || undefined,
          status: jurisStatus,
          tax_regime: taxRegime,
          tax_inclusive: taxInclusive,
          supports_b2b_reverse_charge: reverseCharge,
        },
        'true'
      );
      pushToast(`Saved tax governance for ${countryCode.trim().toUpperCase()}`, 'success');
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save jurisdiction governance';
      setError(msg);
      pushToast(msg, 'danger');
    } finally {
      setSavingJuris(false);
    }
  };

  if (loading) {
    return (
      <div className="stack-lg">
        <PageHeader
          title="Global Tax & Payment Architecture"
          subtitle="Provider-independent tax governance, capability matrices, and presentment/settlement controls."
        />
        <LoadingSkeleton rows={6} />
      </div>
    );
  }

  return (
    <div className="stack-lg" data-testid="tax-payments-architecture-page">
      <PageHeader
        title="Global Tax & Payment Architecture"
        subtitle="Stripe credentials, fail-closed jurisdiction tax governance, provider-independent payment capabilities, and zero-PII calculation audits."
        actions={
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadAll()}>
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      {error ? (
        <div className="card" role="alert" style={{ borderColor: 'var(--status-danger-solid)' }}>
          <div className="row" style={{ gap: 8, color: 'var(--status-danger-solid)' }}>
            <AlertTriangle size={18} aria-hidden="true" />
            <span>{error}</span>
          </div>
        </div>
      ) : null}

      {/* Governance Summary Banner */}
      <section className="card stack-md" data-testid="tax-payments-governance-summary">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div className="row" style={{ gap: 8 }}>
            <ShieldCheck size={18} aria-hidden="true" />
            <h2 style={{ fontSize: '1.05rem' }}>Activation &amp; Readiness Guardrails</h2>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <Badge variant={activeJurisdictions > 0 ? 'warning' : 'neutral'}>
              Active Tax Jurisdictions: {activeJurisdictions}
            </Badge>
            <Badge variant={(paymentData?.production_providers_active ?? 0) > 0 ? 'warning' : 'neutral'}>
              Production Payment Providers Active: {paymentData?.production_providers_active ?? 0}
            </Badge>
            <Badge variant="neutral">
              Capability Version: {paymentData?.capability_version ?? 'p5-12c-v1'}
            </Badge>
          </div>
        </div>
        <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
          Unconfigured tax jurisdictions fail closed with <code className="mono">TAX_CONFIGURATION_REQUIRED</code>.
          Promoting any tax jurisdiction or payment provider to <code className="mono">active</code> requires explicit
          owner authorization and specialist/external verification references.
        </p>
      </section>

      {/* BYO Stripe Merchant Configuration (Test & Live Modes) */}
      <section className="card stack-md" data-testid="stripe-merchant-config-section">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div className="row" style={{ gap: 8 }}>
            <KeyRound size={18} aria-hidden="true" />
            <h2 style={{ fontSize: '1.05rem' }}>Stripe Merchant Integration (AEAD Encrypted)</h2>
          </div>
          <Badge variant={stripeConfigs.some((c) => c.enabled) ? 'success' : 'neutral'}>
            Configured Modes: {stripeConfigs.length}
          </Badge>
        </div>

        {stripeConfigs.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Mode</th>
                  <th>Status</th>
                  <th>Account</th>
                  <th>Publishable Key</th>
                  <th>Capture</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {stripeConfigs.map((cfg) => (
                  <tr key={cfg.id} data-testid={`stripe-config-row-${cfg.mode}`}>
                    <td className="mono">{cfg.mode}</td>
                    <td>
                      <Badge variant={cfg.enabled ? 'success' : 'neutral'}>{cfg.status}</Badge>
                    </td>
                    <td className="mono">{cfg.stripe_account_id}</td>
                    <td className="mono">{cfg.publishable_key}</td>
                    <td className="mono">{cfg.capture_method}</td>
                    <td>
                      <div className="row" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setRotateMode(cfg.mode)}
                        >
                          Rotate Secrets
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => void handleRevokeStripe(cfg.mode)}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                          Revoke
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <form onSubmit={(e) => void handleSaveStripe(e)} className="grid-2" data-testid="stripe-config-form">
          <label className="field">
            <span className="field-label">Mode</span>
            <select
              className="select"
              value={stripeMode}
              onChange={(e) => setStripeMode(e.target.value as StripeMode)}
            >
              <option value="test">test (Sandbox)</option>
              <option value="live">live (Production)</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">Capture Method</span>
            <select
              className="select"
              value={stripeCaptureMethod}
              onChange={(e) => setStripeCaptureMethod(e.target.value as 'automatic' | 'manual')}
            >
              <option value="automatic">automatic</option>
              <option value="manual">manual (Auth then Capture)</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">Stripe Account ID</span>
            <input
              className="input mono"
              value={stripeAccountId}
              onChange={(e) => setStripeAccountId(e.target.value)}
              placeholder="acct_1234567890"
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Publishable Key</span>
            <input
              className="input mono"
              value={stripePk}
              onChange={(e) => setStripePk(e.target.value)}
              placeholder="pk_test_..."
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Secret Key (Encrypted at rest via FQMF2)</span>
            <input
              type="password"
              className="input mono"
              value={stripeSk}
              onChange={(e) => setStripeSk(e.target.value)}
              placeholder="sk_test_..."
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Webhook Signing Secret</span>
            <input
              type="password"
              className="input mono"
              value={stripeWhsec}
              onChange={(e) => setStripeWhsec(e.target.value)}
              placeholder="whsec_..."
              required
            />
          </label>
          <div className="row" style={{ gridColumn: '1 / -1', justifyContent: 'space-between' }}>
            <label className="row" style={{ gap: 6, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={stripeEnabled}
                onChange={(e) => setStripeEnabled(e.target.checked)}
              />
              Enable Stripe checkout for this mode
            </label>
            <button type="submit" className="btn btn-primary btn-sm" disabled={savingStripe}>
              {savingStripe ? 'Encrypting & Saving...' : 'Save Stripe Config (Step-Up MFA)'}
            </button>
          </div>
        </form>
      </section>

      {/* Tax Jurisdiction Governance */}
      <section className="card stack-md" data-testid="tax-jurisdictions-section">
        <div className="row" style={{ gap: 8 }}>
          <Globe2 size={18} aria-hidden="true" />
          <h2 style={{ fontSize: '1.05rem' }}>Tax Jurisdiction Governance</h2>
        </div>

        <form onSubmit={(e) => void handleSaveJurisdiction(e)} className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <label className="stack-xs">
            <span style={{ fontSize: 12 }}>Country (ISO-2)</span>
            <input
              type="text"
              className="input"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              maxLength={2}
              style={{ width: 88 }}
              data-testid="tax-juris-country-input"
              required
            />
          </label>
          <label className="stack-xs">
            <span style={{ fontSize: 12 }}>Region (optional)</span>
            <input
              type="text"
              className="input"
              value={regionCode}
              onChange={(e) => setRegionCode(e.target.value)}
              placeholder="CA"
              style={{ width: 100 }}
            />
          </label>
          <label className="stack-xs">
            <span style={{ fontSize: 12 }}>Lifecycle Status</span>
            <select
              className="input"
              value={jurisStatus}
              onChange={(e) => setJurisStatus(e.target.value as TaxJurisdictionStatus)}
              data-testid="tax-juris-status-select"
            >
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="stack-xs">
            <span style={{ fontSize: 12 }}>Tax Regime</span>
            <select
              className="input"
              value={taxRegime}
              onChange={(e) => setTaxRegime(e.target.value)}
              data-testid="tax-juris-regime-select"
            >
              {REGIME_OPTIONS.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>
          <label className="row" style={{ gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={taxInclusive} onChange={(e) => setTaxInclusive(e.target.checked)} />
            Tax inclusive
          </label>
          <label className="row" style={{ gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={reverseCharge} onChange={(e) => setReverseCharge(e.target.checked)} />
            B2B reverse charge
          </label>
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={savingJuris}
            data-testid="tax-juris-save-btn"
          >
            {savingJuris ? 'Saving...' : 'Save Governance'}
          </button>
        </form>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Country</th>
                <th>Region</th>
                <th>Status</th>
                <th>Regime</th>
                <th>Provider</th>
                <th>Rule Ver</th>
                <th>Inclusive</th>
              </tr>
            </thead>
            <tbody>
              {jurisdictions.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ color: 'var(--text-secondary)' }}>
                    No jurisdictions configured yet (all destinations fail closed with TAX_CONFIGURATION_REQUIRED).
                  </td>
                </tr>
              ) : (
                jurisdictions.map((j) => (
                  <tr key={j.id}>
                    <td className="mono">{j.country_code}</td>
                    <td className="mono">{j.region_code || '-'}</td>
                    <td>
                      <Badge variant={j.status === 'active' ? 'success' : j.status === 'blocked' ? 'danger' : 'neutral'}>
                        {j.status}
                      </Badge>
                    </td>
                    <td className="mono">{j.tax_regime}</td>
                    <td className="mono">{j.provider_id}</td>
                    <td className="mono">v{j.rule_version}</td>
                    <td>{j.tax_inclusive ? 'Yes' : 'No'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Payment Provider Capabilities Matrix (Interactive) */}
      <section className="card stack-md" data-testid="payment-providers-section">
        <div className="row" style={{ gap: 8 }}>
          <CreditCard size={18} aria-hidden="true" />
          <h2 style={{ fontSize: '1.05rem' }}>Payment Provider Capability Matrix</h2>
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Provider</th>
                <th>Lifecycle</th>
                <th>Methods</th>
                <th>Currencies Scope</th>
                <th>Wire Encoding</th>
                <th>Configure</th>
              </tr>
            </thead>
            <tbody>
              {(paymentData?.descriptors ?? []).map((d) => {
                const cfg = paymentData?.configured_providers.find((c) => c.provider_id === d.provider_id);
                return (
                  <tr key={d.provider_id} data-testid={`provider-row-${d.provider_id}`}>
                    <td>
                      <strong>{d.display_name}</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{d.catalog_scope_note}</div>
                    </td>
                    <td>
                      <Badge variant={cfg?.lifecycle_state === 'active' ? 'success' : 'neutral'}>
                        {cfg?.lifecycle_state ?? d.default_lifecycle_state}
                      </Badge>
                    </td>
                    <td className="mono">{d.supported_payment_methods.join(', ')}</td>
                    <td className="mono">
                      {d.supports_all_active_iso_currencies
                        ? 'All 155 active ISO 4217 (offline)'
                        : `${d.supported_presentment_currencies.length} vetted adapter currencies`}
                    </td>
                    <td style={{ fontSize: 12 }}>{d.wire_encoding_note}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => openPaymentProviderModal(d.provider_id)}
                      >
                        Configure
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Configured Tax Providers & Recent Tax Calculation Audits */}
      <section className="card stack-md" data-testid="tax-audits-section">
        <h2 style={{ fontSize: '1.05rem' }}>
          Tax Providers ({taxProviders.length}) &amp; Recent Data-Minimized Tax Audits ({taxAudits.length})
        </h2>

        <form onSubmit={(e) => void handleSaveTaxProvider(e)} className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <label className="stack-xs">
            <span style={{ fontSize: 12 }}>Provider ID</span>
            <input
              className="input mono"
              value={taxProviderId}
              onChange={(e) => setTaxProviderId(e.target.value)}
              required
            />
          </label>
          <label className="stack-xs">
            <span style={{ fontSize: 12 }}>Display Name</span>
            <input
              className="input"
              value={taxProviderName}
              onChange={(e) => setTaxProviderName(e.target.value)}
              required
            />
          </label>
          <label className="stack-xs">
            <span style={{ fontSize: 12 }}>Lifecycle</span>
            <select
              className="input"
              value={taxProviderLifecycle}
              onChange={(e) => setTaxProviderLifecycle(e.target.value as TaxProviderLifecycleState)}
            >
              {TAX_PROVIDER_LIFECYCLE_OPTIONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="stack-xs">
            <span style={{ fontSize: 12 }}>Countries (CSV)</span>
            <input
              className="input mono"
              value={taxProviderCountriesCsv}
              onChange={(e) => setTaxProviderCountriesCsv(e.target.value)}
            />
          </label>
          <button type="submit" className="btn btn-secondary btn-sm" disabled={savingTaxProvider}>
            {savingTaxProvider ? 'Saving...' : 'Save Tax Provider'}
          </button>
        </form>

        {taxProviders.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Provider ID</th>
                  <th>Name</th>
                  <th>Lifecycle</th>
                  <th>Health</th>
                  <th>Countries</th>
                </tr>
              </thead>
              <tbody>
                {taxProviders.map((tp) => (
                  <tr key={tp.provider_id}>
                    <td className="mono">{tp.provider_id}</td>
                    <td>{tp.display_name}</td>
                    <td><Badge variant={tp.lifecycle_state === 'active' ? 'success' : 'neutral'}>{tp.lifecycle_state}</Badge></td>
                    <td className="mono">{tp.health_status}</td>
                    <td className="mono">{tp.supported_countries.join(', ') || '*'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Calc Ref</th>
                <th>Event</th>
                <th>Country</th>
                <th>Currency</th>
                <th>Outcome</th>
                <th>Tax Minor</th>
                <th>Provider / Ver</th>
              </tr>
            </thead>
            <tbody>
              {taxAudits.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ color: 'var(--text-secondary)' }}>
                    No tax calculation audits recorded yet.
                  </td>
                </tr>
              ) : (
                taxAudits.map((a) => (
                  <tr key={a.id}>
                    <td className="mono">{a.calculation_ref}</td>
                    <td className="mono">{a.event_kind}</td>
                    <td className="mono">{a.destination_country}</td>
                    <td className="mono">{a.currency_code}</td>
                    <td>
                      <Badge variant="neutral">{a.applicability_outcome}</Badge>
                    </td>
                    <td className="mono">{a.tax_total_minor}</td>
                    <td className="mono">{a.provider_id} v{a.rule_version}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Modal open={Boolean(rotateMode)} title={`Rotate Stripe Secrets (${rotateMode ?? ''})`} onClose={() => setRotateMode(null)}>
        <form className="stack-md" onSubmit={(e) => void handleRotateStripe(e)}>
          <label className="field">
            <span className="field-label">New Secret Key (optional)</span>
            <input type="password" className="input mono" value={rotateSk} onChange={(e) => setRotateSk(e.target.value)} placeholder="sk_..." />
          </label>
          <label className="field">
            <span className="field-label">New Webhook Secret (optional)</span>
            <input type="password" className="input mono" value={rotateWhsec} onChange={(e) => setRotateWhsec(e.target.value)} placeholder="whsec_..." />
          </label>
          <label className="field">
            <span className="field-label">Webhook Grace Window (hours)</span>
            <input type="number" min={1} max={168} className="input num" value={rotateGraceHours} onChange={(e) => setRotateGraceHours(Number(e.target.value) || 24)} />
          </label>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setRotateMode(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Rotate Secrets</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editPayProviderId)} title={`Configure Provider: ${editPayProviderId ?? ''}`} onClose={() => setEditPayProviderId(null)}>
        <form className="stack-md" onSubmit={(e) => void handleSavePaymentProvider(e)}>
          <label className="field">
            <span className="field-label">Lifecycle State</span>
            <select className="select" value={payLifecycle} onChange={(e) => setPayLifecycle(e.target.value as PaymentProviderLifecycleState)}>
              {PAYMENT_LIFECYCLE_OPTIONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <div className="grid-2">
            <label className="field">
              <span className="field-label">Account Reference</span>
              <input className="input mono" value={payAccountRef} onChange={(e) => setPayAccountRef(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Account Country (ISO-2)</span>
              <input className="input mono" value={payAccountCountry} onChange={(e) => setPayAccountCountry(e.target.value)} maxLength={2} />
            </label>
            <label className="field">
              <span className="field-label">Settlement Currency</span>
              <input className="input mono" value={paySettlementCurrency} onChange={(e) => setPaySettlementCurrency(e.target.value)} maxLength={3} />
            </label>
            <label className="field">
              <span className="field-label">Capture Method</span>
              <select className="select" value={payCaptureMethod} onChange={(e) => setPayCaptureMethod(e.target.value)}>
                <option value="automatic">automatic</option>
                <option value="manual">manual</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span className="field-label">Enabled Payment Methods (comma-separated)</span>
            <input className="input mono" value={payMethodsCsv} onChange={(e) => setPayMethodsCsv(e.target.value)} required />
          </label>
          <label className="field">
            <span className="field-label">Allowed Countries (comma-separated ISO-2)</span>
            <input className="input mono" value={payCountriesCsv} onChange={(e) => setPayCountriesCsv(e.target.value)} required />
          </label>
          <label className="field">
            <span className="field-label">Credentials Secret (optional update)</span>
            <input type="password" className="input mono" value={paySecret} onChange={(e) => setPaySecret(e.target.value)} placeholder="Encrypted at rest" />
          </label>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setEditPayProviderId(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={savingPayProvider}>
              {savingPayProvider ? 'Saving...' : 'Save Provider Config'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
