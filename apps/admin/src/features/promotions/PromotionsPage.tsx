import React, { useCallback, useEffect, useState } from 'react';
import { Megaphone, Pause, Play, Plus } from 'lucide-react';
import type { PromotionCampaignView } from '@ferqora/sdk';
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

interface PromotionRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly status: string;
  readonly discount_type: string;
  readonly discount_value: number;
  readonly currency?: string | null;
  readonly priority: number;
  readonly stacking_policy: string;
  readonly is_automatic: boolean;
  readonly min_subtotal_minor: number;
  readonly version?: number;
}

interface PromotionAdminWrapper {
  readonly promotion?: PromotionRow;
  readonly coupons?: readonly { readonly code: string; readonly redeemed_count?: number }[];
}

function unwrapPromotion(raw: PromotionAdminWrapper | PromotionRow): PromotionRow {
  if ('promotion' in raw && raw.promotion) {
    return raw.promotion;
  }
  return raw as PromotionRow;
}

export const PromotionsPage: React.FC = () => {
  const { client, user } = useAuth();
  const { pushToast } = useToast();
  const currency = user?.store_currency ?? 'USD';

  const [tab, setTab] = useState<'promotions' | 'campaigns'>('promotions');
  const [items, setItems] = useState<readonly PromotionRow[]>([]);
  const [campaigns, setCampaigns] = useState<readonly PromotionCampaignView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FormattedApiError | null>(null);
  const [open, setOpen] = useState(false);

  // Campaign form state
  const [campCode, setCampCode] = useState('');
  const [campName, setCampName] = useState('');
  const [campBudgetType, setCampBudgetType] = useState<'spend' | 'usage'>('spend');
  const [campBudgetLimit, setCampBudgetLimit] = useState('5000.00');

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [discountType, setDiscountType] = useState('percentage_bps');
  const [discountValue, setDiscountValue] = useState('10');
  const [minSubtotal, setMinSubtotal] = useState('0');
  const [priority, setPriority] = useState('10');
  const [stacking, setStacking] = useState('combinable');
  const [isAutomatic, setIsAutomatic] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, campRes] = await Promise.all([
        client.adminListPromotions({ limit: 50 }),
        typeof client.adminListCampaigns === 'function'
          ? client.adminListCampaigns().catch(() => ({ items: [] as PromotionCampaignView[] }))
          : Promise.resolve({ items: [] as PromotionCampaignView[] }),
      ]);
      const rawItems = (res.items as (PromotionAdminWrapper | PromotionRow)[] | undefined) ?? [];
      setItems(rawItems.map(unwrapPromotion));
      setCampaigns(campRes.items ?? []);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      let rawVal = 0;
      if (discountType === 'percentage_bps') {
        const pct = Number.parseFloat(discountValue);
        if (Number.isNaN(pct) || pct <= 0 || pct > 100) {
          throw new Error('Percentage must be between 0.01 and 100');
        }
        rawVal = Math.round(pct * 100);
      } else if (discountType === 'fixed_amount_minor') {
        const minor = parseMoneyToMinor(discountValue, currency);
        if (minor === null || minor <= 0) {
          throw new Error('Fixed discount must be a positive monetary amount');
        }
        rawVal = minor;
      }

      const minSubMinor = parseMoneyToMinor(minSubtotal || '0', currency) ?? 0;

      await client.adminCreatePromotion(createIdempotencyKey('promo'), {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        status: 'active',
        priority: Number.parseInt(priority || '0', 10) || 0,
        stacking_policy: stacking,
        is_automatic: isAutomatic,
        discount_type: discountType,
        discount_value: rawVal,
        currency: discountType === 'fixed_amount_minor' ? currency : null,
        min_subtotal_minor: minSubMinor,
        min_quantity: 1,
      });
      setOpen(false);
      setCode('');
      setName('');
      pushToast('Promotion created.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (p: PromotionRow) => {
    setError(null);
    const nextStatus = p.status === 'active' ? 'paused' : 'active';
    try {
      await client.adminUpdatePromotion(p.id, {
        status: nextStatus,
        expected_version: p.version ?? 1,
      });
      pushToast(`Promotion "${p.code}" is now ${nextStatus}.`, 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const onCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campCode.trim() || !campName.trim()) return;
    setError(null);
    try {
      const limitMinor =
        campBudgetType === 'spend'
          ? parseMoneyToMinor(campBudgetLimit, currency) ?? 0
          : Math.max(0, Number.parseInt(campBudgetLimit || '0', 10) || 0);
      await client.adminCreateCampaign({
        code: campCode.trim().toUpperCase(),
        name: campName.trim(),
        budget_type: campBudgetType,
        budget_currency: campBudgetType === 'spend' ? currency : undefined,
        budget_limit_minor: limitMinor,
      });
      setCampCode('');
      setCampName('');
      pushToast('Promotion campaign created.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const formatBenefit = (p: PromotionRow): string => {
    if (p.discount_type === 'percentage_bps') {
      return `${(p.discount_value / 100).toFixed(2).replace(/\.00$/, '')}% off`;
    }
    if (p.discount_type === 'fixed_amount_minor') {
      return `${formatMoney(p.discount_value, p.currency ?? currency)} off`;
    }
    return 'Free Shipping';
  };

  return (
    <div className="stack-lg">
      <PageHeader
        title="Promotions & Coupons"
        subtitle="Configure server-evaluated discounts, coupon codes, stacking policies, and usage eligibility."
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
            <Plus size={14} aria-hidden="true" />
            New Promotion
          </button>
        }
      />

      <ErrorBanner error={error} onRetry={() => void load()} />

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'promotions'}
          className={`tab ${tab === 'promotions' ? 'active' : ''}`}
          onClick={() => setTab('promotions')}
        >
          Promotions &amp; Coupons ({items.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'campaigns'}
          className={`tab ${tab === 'campaigns' ? 'active' : ''}`}
          onClick={() => setTab('campaigns')}
        >
          <Megaphone size={14} aria-hidden="true" />
          Campaigns &amp; Budgets ({campaigns.length})
        </button>
      </div>

      {tab === 'promotions' && (
        <div className="card">
        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : (
          <ResponsiveTable
            rows={items}
            rowKey={(p) => p.id}
            emptyTitle="No promotions configured"
            emptyDescription="Create percentage, fixed-amount, or free-shipping promotions evaluated authoritatively at checkout."
            columns={[
              {
                key: 'code',
                header: 'Code & Name',
                render: (p) => (
                  <div>
                    <div className="mono" style={{ fontWeight: 700 }}>
                      {p.code}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{p.name}</div>
                  </div>
                ),
              },
              { key: 'benefit', header: 'Benefit', render: (p) => <span className="num">{formatBenefit(p)}</span> },
              {
                key: 'stack',
                header: 'Policy',
                render: (p) => (
                  <div className="row">
                    <Badge variant="neutral">{p.stacking_policy}</Badge>
                    {p.is_automatic && <Badge variant="success">Auto</Badge>}
                  </div>
                ),
              },
              { key: 'prio', header: 'Priority', render: (p) => <span className="num">{p.priority}</span> },
              { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
              {
                key: 'actions',
                header: 'Action',
                align: 'right',
                render: (p) => (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void toggleStatus(p)}
                  >
                    {p.status === 'active' ? (
                      <>
                        <Pause size={13} aria-hidden="true" /> Pause
                      </>
                    ) : (
                      <>
                        <Play size={13} aria-hidden="true" /> Activate
                      </>
                    )}
                  </button>
                ),
              },
            ]}
          />
        )}
      </div>
      )}

      {tab === 'campaigns' && (
        <div className="stack-md">
          <form className="card stack-sm" onSubmit={onCreateCampaign}>
            <h2 className="card-title">Create Promotion Campaign with Budget Guardrail</h2>
            <div className="grid-2">
              <label className="field">
                <span className="field-label">Campaign Code</span>
                <input
                  className="input mono"
                  value={campCode}
                  onChange={(e) => setCampCode(e.target.value)}
                  placeholder="BLACKFRIDAY2026"
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Campaign Name</span>
                <input
                  className="input"
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                  placeholder="Black Friday Global Sale"
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Budget Type</span>
                <select
                  className="select"
                  value={campBudgetType}
                  onChange={(e) => setCampBudgetType(e.target.value as 'spend' | 'usage')}
                >
                  <option value="spend">Spend Budget ({currency})</option>
                  <option value="usage">Usage Count Cap</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">
                  {campBudgetType === 'spend' ? `Budget Limit (${currency})` : 'Max Redemptions'}
                </span>
                <input
                  className="input mono"
                  value={campBudgetLimit}
                  onChange={(e) => setCampBudgetLimit(e.target.value)}
                  required
                />
              </label>
            </div>
            <div>
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={14} aria-hidden="true" />
                Create Campaign
              </button>
            </div>
          </form>

          <div className="card">
            <ResponsiveTable
              rows={campaigns}
              rowKey={(c) => c.id}
              emptyTitle="No promotion campaigns yet"
              emptyDescription="Group coupons under spend-capped or usage-capped campaigns."
              columns={[
                {
                  key: 'code',
                  header: 'Campaign',
                  render: (c) => (
                    <div>
                      <strong className="mono">{c.code}</strong>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{c.name}</div>
                    </div>
                  ),
                },
                {
                  key: 'type',
                  header: 'Budget Type',
                  render: (c) => <Badge variant="neutral">{c.budget_type}</Badge>,
                },
                {
                  key: 'used',
                  header: 'Used / Limit',
                  align: 'right',
                  render: (c) => (
                    <span className="num">
                      {c.budget_type === 'spend'
                        ? `${formatMoney(c.budget_used_minor, c.budget_currency ?? currency)} / ${formatMoney(c.budget_limit_minor, c.budget_currency ?? currency)}`
                        : `${c.budget_used_minor} / ${c.budget_limit_minor}`}
                    </span>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (c) => <StatusBadge status={c.active ? 'active' : 'paused'} />,
                },
              ]}
            />
          </div>
        </div>
      )}

      <Modal open={open} title="Create Promotion / Coupon" onClose={() => setOpen(false)}>
        <form className="stack-md" onSubmit={onCreate}>
          <div className="grid-2">
            <div className="field">
              <label className="field-label" htmlFor="promo-code">
                Coupon Code
              </label>
              <input
                id="promo-code"
                className="input mono"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="WELCOME10"
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="promo-name">
                Campaign Name
              </label>
              <input
                id="promo-name"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Welcome 10% Off"
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="promo-type">
                Discount Type
              </label>
              <select
                id="promo-type"
                className="select"
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value)}
              >
                <option value="percentage_bps">Percentage (%)</option>
                <option value="fixed_amount_minor">Fixed Amount ({currency})</option>
                <option value="free_shipping">Free Shipping</option>
              </select>
            </div>
            {discountType !== 'free_shipping' && (
              <div className="field">
                <label className="field-label" htmlFor="promo-val">
                  {discountType === 'percentage_bps' ? 'Percentage (%)' : `Amount (${currency})`}
                </label>
                <input
                  id="promo-val"
                  className="input mono"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  required
                />
              </div>
            )}
            <div className="field">
              <label className="field-label" htmlFor="promo-min">
                Minimum Subtotal ({currency})
              </label>
              <input
                id="promo-min"
                className="input mono"
                value={minSubtotal}
                onChange={(e) => setMinSubtotal(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="promo-stack">
                Stacking Policy
              </label>
              <select
                id="promo-stack"
                className="select"
                value={stacking}
                onChange={(e) => setStacking(e.target.value)}
              >
                <option value="combinable">Combinable</option>
                <option value="exclusive">Exclusive</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="promo-prio">
                Priority
              </label>
              <input
                id="promo-prio"
                type="number"
                className="input mono"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              />
            </div>
          </div>
          <label className="row">
            <input
              type="checkbox"
              checked={isAutomatic}
              onChange={(e) => setIsAutomatic(e.target.checked)}
            />
            <span>Apply automatically when eligible</span>
          </label>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Creating...' : 'Create Promotion'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
