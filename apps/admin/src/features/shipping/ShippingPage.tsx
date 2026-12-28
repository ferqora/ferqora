import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import type { ShippingProfileView } from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/ToastContext';
import { createIdempotencyKey, extractApiError, type FormattedApiError } from '../../lib/sdk';
import { formatMoney, parseMoneyToMinor } from '../../lib/money';
import {
  Badge,
  ErrorBanner,
  LoadingSkeleton,
  Modal,
  PageHeader,
  ResponsiveTable,
  StatusBadge,
} from '../../components/ui';

interface ShippingRateRow {
  readonly id: string;
  readonly method_id: string;
  readonly currency?: string;
  readonly rate_type: string;
  readonly amount_minor?: number;
  readonly amount?: {
    readonly amount_minor: number;
    readonly currency: string;
  };
  readonly min_subtotal_minor?: number | null;
  readonly max_subtotal_minor?: number | null;
  readonly min_weight_grams?: number | null;
  readonly max_weight_grams?: number | null;
  readonly active: boolean;
}

interface ShippingMethodRow {
  readonly id: string;
  readonly zone_id: string;
  readonly code: string;
  readonly name: string;
  readonly priority?: number;
  readonly active: boolean;
  readonly rates?: readonly ShippingRateRow[];
}

interface ShippingZoneRow {
  readonly id: string;
  readonly name: string;
  readonly country_codes?: readonly string[];
  readonly region_codes?: readonly string[];
  readonly postal_prefixes?: readonly string[];
  readonly priority?: number;
  readonly active: boolean;
  readonly methods?: readonly ShippingMethodRow[];
}

interface ShippingZoneWrapper {
  readonly zone?: ShippingZoneRow;
  readonly methods?: readonly (ShippingMethodRow | { readonly method?: ShippingMethodRow; readonly rates?: readonly ShippingRateRow[] })[];
}

function unwrapZone(raw: ShippingZoneWrapper | ShippingZoneRow): ShippingZoneRow {
  if ('zone' in raw && raw.zone) {
    const methods: ShippingMethodRow[] = (raw.methods ?? []).map((m) => {
      if ('method' in m && m.method) {
        return { ...m.method, rates: m.rates ?? [] };
      }
      return m as ShippingMethodRow;
    });
    return { ...raw.zone, methods };
  }
  return raw as ShippingZoneRow;
}

export const ShippingPage: React.FC = () => {
  const { client, user } = useAuth();
  const { pushToast } = useToast();
  const currency = user?.store_currency ?? 'USD';

  const [zones, setZones] = useState<readonly ShippingZoneRow[]>([]);
  const [profiles, setProfiles] = useState<readonly ShippingProfileView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FormattedApiError | null>(null);

  const [profCode, setProfCode] = useState('');
  const [profName, setProfName] = useState('');
  const [profType, setProfType] = useState('default');

  const [zoneOpen, setZoneOpen] = useState(false);
  const [zoneName, setZoneName] = useState('');
  const [countryCodes, setCountryCodes] = useState('US');
  const [postalPrefixes, setPostalPrefixes] = useState('');

  const [methodOpen, setMethodOpen] = useState(false);
  const [methodZoneId, setMethodZoneId] = useState('');
  const [methodCode, setMethodCode] = useState('standard');
  const [methodName, setMethodName] = useState('Standard Ground');
  const [rateType, setRateType] = useState('flat');
  const [rateAmount, setRateAmount] = useState('9.99');
  const [minThreshold, setMinThreshold] = useState('');
  const [maxThreshold, setMaxThreshold] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, profRes] = await Promise.all([
        client.adminListShippingZones(),
        typeof client.adminListShippingProfiles === 'function'
          ? client.adminListShippingProfiles().catch(() => ({ items: [] as ShippingProfileView[] }))
          : Promise.resolve({ items: [] as ShippingProfileView[] }),
      ]);
      const rawList = (res.items as (ShippingZoneWrapper | ShippingZoneRow)[] | undefined) ?? [];
      const list = rawList.map(unwrapZone);
      setZones(list);
      setProfiles(profRes.items ?? []);
      if (list[0]) setMethodZoneId((prev) => prev || list[0].id);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreateZone = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await client.adminCreateShippingZone(createIdempotencyKey('sz'), {
        name: zoneName.trim(),
        country_codes: countryCodes
          .split(',')
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean),
        postal_prefixes: postalPrefixes
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean),
        priority: 10,
        active: true,
      });
      setZoneOpen(false);
      setZoneName('');
      pushToast('Shipping zone created.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const onCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profCode.trim() || !profName.trim()) return;
    setError(null);
    try {
      await client.adminCreateShippingProfile({
        code: profCode.trim().toLowerCase(),
        name: profName.trim(),
        profile_type: profType,
      });
      setProfCode('');
      setProfName('');
      pushToast('Shipping profile created.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const onCreateMethodAndRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!methodZoneId) return;
    setError(null);
    try {
      const minor =
        rateType === 'free' ? 0 : parseMoneyToMinor(rateAmount, currency);
      if (minor === null) throw new Error('Invalid shipping rate amount');

      const method = await client.adminCreateShippingMethod(createIdempotencyKey('sm'), {
        zone_id: methodZoneId,
        code: methodCode.trim().toLowerCase(),
        name: methodName.trim(),
        priority: 10,
        active: true,
      });
      const methodId = String(method.id);
      const ratePayload: Record<string, unknown> = {
        method_id: methodId,
        currency,
        rate_type: rateType,
        amount_minor: minor,
        priority: 10,
        active: true,
      };
      if (rateType === 'price_tiered') {
        if (minThreshold.trim()) {
          ratePayload.min_subtotal_minor = parseMoneyToMinor(minThreshold, currency);
        }
        if (maxThreshold.trim()) {
          ratePayload.max_subtotal_minor = parseMoneyToMinor(maxThreshold, currency);
        }
      } else if (rateType === 'weight_tiered') {
        if (minThreshold.trim()) ratePayload.min_weight_grams = Number.parseInt(minThreshold, 10) || 0;
        if (maxThreshold.trim()) ratePayload.max_weight_grams = Number.parseInt(maxThreshold, 10) || 0;
      }
      await client.adminCreateShippingRate(createIdempotencyKey('sr'), ratePayload);
      setMethodOpen(false);
      setMinThreshold('');
      setMaxThreshold('');
      pushToast('Shipping method and rate configured.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const allMethods = zones.flatMap((z) =>
    (z.methods ?? []).map((m) => ({ ...m, zone_name: z.name }))
  );

  return (
    <div className="stack-lg">
      <PageHeader
        title="Shipping Zones & Rates"
        subtitle="Configure geographic shipping zones, methods, flat/tiered/free rates, and priority matching."
        actions={
          <div className="row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              <RefreshCw size={14} aria-hidden="true" />
              Refresh
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setMethodOpen(true)}
              disabled={zones.length === 0}
            >
              <Plus size={14} aria-hidden="true" />
              Add Method &amp; Rate
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setZoneOpen(true)}>
              <Plus size={14} aria-hidden="true" />
              New Shipping Zone
            </button>
          </div>
        }
      />

      <ErrorBanner error={error} onRetry={() => void load()} />

      <div className="card">
        <h2 className="card-title" style={{ marginBottom: 12 }}>
          Shipping Zones ({zones.length})
        </h2>
        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : (
          <ResponsiveTable
            rows={zones}
            rowKey={(z) => z.id}
            emptyTitle="No shipping zones configured"
            emptyDescription="Checkout blocks physical orders to unconfigured destinations (zero silent free-shipping fallback). Create a shipping zone first."
            columns={[
              { key: 'name', header: 'Zone Name', render: (z) => <strong>{z.name}</strong> },
              {
                key: 'countries',
                header: 'Countries',
                render: (z) => (
                  <div className="row">
                    {(z.country_codes ?? []).slice(0, 8).map((c) => (
                      <Badge key={c} variant="neutral">
                        {c}
                      </Badge>
                    ))}
                    {(z.country_codes?.length ?? 0) > 8 && (
                      <Badge variant="neutral">+{(z.country_codes?.length ?? 0) - 8}</Badge>
                    )}
                  </div>
                ),
              },
              {
                key: 'methods',
                header: 'Methods',
                align: 'right',
                render: (z) => <Badge variant="neutral">{z.methods?.length ?? 0}</Badge>,
              },
              {
                key: 'status',
                header: 'Status',
                render: (z) => <StatusBadge status={z.active ? 'active' : 'disabled'} />,
              },
              {
                key: 'act',
                header: 'Toggle',
                align: 'right',
                render: (z) => (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={async () => {
                      try {
                        await client.adminUpdateShippingZone(z.id, { active: !z.active });
                        pushToast(`Zone "${z.name}" ${z.active ? 'disabled' : 'enabled'}.`, 'success');
                        await load();
                      } catch (err) {
                        setError(extractApiError(err));
                      }
                    }}
                  >
                    {z.active ? 'Disable' : 'Enable'}
                  </button>
                ),
              },
            ]}
          />
        )}
      </div>

      {!loading && allMethods.length > 0 && (
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 12 }}>
            Shipping Methods &amp; Rates ({allMethods.length})
          </h2>
          <ResponsiveTable
            rows={allMethods}
            rowKey={(m) => m.id}
            emptyTitle="No shipping methods"
            emptyDescription="Add a method and rate to a zone."
            columns={[
              { key: 'zone', header: 'Zone', render: (m) => <span>{m.zone_name}</span> },
              {
                key: 'name',
                header: 'Method',
                render: (m) => (
                  <span>
                    <strong>{m.name}</strong> <code className="mono">({m.code})</code>
                  </span>
                ),
              },
              {
                key: 'rates',
                header: 'Rates',
                render: (m) => (
                  <div className="stack-xs">
                    {(m.rates ?? []).map((r) => (
                      <div key={r.id} className="row" style={{ gap: 6, fontSize: '0.82rem' }}>
                        <Badge variant="neutral">{r.rate_type}</Badge>
                        <span className="num">
                          {formatMoney(
                            r.amount?.amount_minor ?? r.amount_minor ?? 0,
                            r.amount?.currency ?? r.currency ?? currency
                          )}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={async () => {
                            try {
                              await client.adminUpdateShippingRate(r.id, { active: !r.active });
                              pushToast(`Rate ${r.active ? 'disabled' : 'enabled'}.`, 'success');
                              await load();
                            } catch (err) {
                              setError(extractApiError(err));
                            }
                          }}
                        >
                          {r.active ? 'Disable' : 'Enable'}
                        </button>
                      </div>
                    ))}
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (m) => <StatusBadge status={m.active ? 'active' : 'disabled'} />,
              },
              {
                key: 'act',
                header: 'Toggle',
                align: 'right',
                render: (m) => (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={async () => {
                      try {
                        await client.adminUpdateShippingMethod(m.id, { active: !m.active });
                        pushToast(`Method "${m.name}" ${m.active ? 'disabled' : 'enabled'}.`, 'success');
                        await load();
                      } catch (err) {
                        setError(extractApiError(err));
                      }
                    }}
                  >
                    {m.active ? 'Disable' : 'Enable'}
                  </button>
                ),
              },
            ]}
          />
        </div>
      )}

      {!loading && (
        <div className="card stack-md">
          <h2 className="card-title">Shipping Profiles ({profiles.length})</h2>
          <form className="row" style={{ gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }} onSubmit={onCreateProfile}>
            <label className="field">
              <span className="field-label">Profile Code</span>
              <input
                className="input mono"
                value={profCode}
                onChange={(e) => setProfCode(e.target.value)}
                placeholder="heavy-freight"
                required
              />
            </label>
            <label className="field" style={{ flex: 1, minWidth: 180 }}>
              <span className="field-label">Profile Name</span>
              <input
                className="input"
                value={profName}
                onChange={(e) => setProfName(e.target.value)}
                placeholder="Heavy & Bulky Items"
                required
              />
            </label>
            <label className="field">
              <span className="field-label">Type</span>
              <select
                className="select"
                value={profType}
                onChange={(e) => setProfType(e.target.value)}
              >
                <option value="default">Default</option>
                <option value="custom">Custom</option>
                <option value="gift_card">Gift Card / Digital</option>
              </select>
            </label>
            <button type="submit" className="btn btn-primary btn-sm">
              <Plus size={14} aria-hidden="true" />
              Create Profile
            </button>
          </form>
          <ResponsiveTable
            rows={profiles}
            rowKey={(p) => p.id}
            emptyTitle="No shipping profiles yet"
            emptyDescription="Group products by fulfillment requirements (default, fragile, digital, heavy freight)."
            columns={[
              { key: 'code', header: 'Code', render: (p) => <code className="mono">{p.code}</code> },
              { key: 'name', header: 'Name', render: (p) => <strong>{p.name}</strong> },
              { key: 'type', header: 'Type', render: (p) => <Badge variant="neutral">{p.profile_type}</Badge> },
              { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.active ? 'active' : 'disabled'} /> },
            ]}
          />
        </div>
      )}

      <Modal open={zoneOpen} title="Create Shipping Zone" onClose={() => setZoneOpen(false)}>
        <form className="stack-md" onSubmit={onCreateZone}>
          <div className="field">
            <label className="field-label" htmlFor="sz-name">
              Zone Name
            </label>
            <input
              id="sz-name"
              className="input"
              value={zoneName}
              onChange={(e) => setZoneName(e.target.value)}
              placeholder="Domestic United States"
              required
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="sz-cc">
              Country Codes (comma-separated ISO-2)
            </label>
            <input
              id="sz-cc"
              className="input mono"
              value={countryCodes}
              onChange={(e) => setCountryCodes(e.target.value)}
              placeholder="US, CA"
              required
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="sz-postal">
              Postal Prefixes (optional)
            </label>
            <input
              id="sz-postal"
              className="input mono"
              value={postalPrefixes}
              onChange={(e) => setPostalPrefixes(e.target.value)}
              placeholder="100, 941"
            />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setZoneOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Create Zone
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={methodOpen} title="Add Shipping Method & Rate" onClose={() => setMethodOpen(false)}>
        <form className="stack-md" onSubmit={onCreateMethodAndRate}>
          <div className="field">
            <label className="field-label" htmlFor="sm-zone">
              Shipping Zone
            </label>
            <select
              id="sm-zone"
              className="select"
              value={methodZoneId}
              onChange={(e) => setMethodZoneId(e.target.value)}
              required
            >
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid-2">
            <div className="field">
              <label className="field-label" htmlFor="sm-name">
                Method Name
              </label>
              <input
                id="sm-name"
                className="input"
                value={methodName}
                onChange={(e) => setMethodName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="sm-code">
                Method Code
              </label>
              <input
                id="sm-code"
                className="input mono"
                value={methodCode}
                onChange={(e) => setMethodCode(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="sr-type">
                Rate Type
              </label>
              <select
                id="sr-type"
                className="select"
                value={rateType}
                onChange={(e) => setRateType(e.target.value)}
              >
                <option value="flat">Flat Rate</option>
                <option value="free">Free Shipping</option>
                <option value="price_tiered">Subtotal-Tiered</option>
                <option value="weight_tiered">Weight-Tiered</option>
              </select>
            </div>
            {rateType !== 'free' && (
              <div className="field">
                <label className="field-label" htmlFor="sr-amt">
                  Amount ({currency})
                </label>
                <input
                  id="sr-amt"
                  className="input mono"
                  value={rateAmount}
                  onChange={(e) => setRateAmount(e.target.value)}
                  required
                />
              </div>
            )}
            {(rateType === 'price_tiered' || rateType === 'weight_tiered') && (
              <>
                <div className="field">
                  <label className="field-label" htmlFor="sr-min">
                    {rateType === 'price_tiered' ? `Min Subtotal (${currency})` : 'Min Weight (grams)'}
                  </label>
                  <input
                    id="sr-min"
                    className="input mono"
                    value={minThreshold}
                    onChange={(e) => setMinThreshold(e.target.value)}
                    placeholder="0"
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="sr-max">
                    {rateType === 'price_tiered' ? `Max Subtotal (${currency})` : 'Max Weight (grams)'}
                  </label>
                  <input
                    id="sr-max"
                    className="input mono"
                    value={maxThreshold}
                    onChange={(e) => setMaxThreshold(e.target.value)}
                    placeholder="Optional"
                  />
                </div>
              </>
            )}
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setMethodOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Save Method &amp; Rate
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
