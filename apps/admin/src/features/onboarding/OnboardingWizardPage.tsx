import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  Database,
  Palette,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import {
  buildThemeDraftPayloadFromPreset,
  getThemePreset,
  STOREFRONT_THEME_PRESETS,
  type AdminOnboardingStatusView,
  type AdminSeedDemoResponse,
  type ThemePresetId,
} from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/ToastContext';
import { extractApiError, type FormattedApiError } from '../../lib/sdk';
import { hasPermission } from '../../lib/permissions';
import { Badge, ErrorBanner, LoadingSkeleton, Modal, PageHeader } from '../../components/ui';

export const OnboardingWizardPage: React.FC = () => {
  const { client, user } = useAuth();
  const { pushToast } = useToast();
  const canManage = hasPermission(user?.permissions, 'store.manage');
  const canWriteThemes = hasPermission(user?.permissions, 'themes.write');

  const [status, setStatus] = useState<AdminOnboardingStatusView | null>(null);
  const [loading, setLoading] = useState(true);
  const [mutatingKey, setMutatingKey] = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<ThemePresetId>('dawn');
  const [applyingTheme, setApplyingTheme] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [confirmSeedOpen, setConfirmSeedOpen] = useState(false);
  const [seedResult, setSeedResult] = useState<AdminSeedDemoResponse | null>(null);
  const [error, setError] = useState<FormattedApiError | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await client.adminGetOnboardingStatus();
      setStatus(res);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleAcknowledge = async (stepKey: string, currentlyAcked: boolean) => {
    setMutatingKey(stepKey);
    setError(null);
    try {
      const next = await client.adminUpdateOnboardingState(
        currentlyAcked ? { unacknowledge_step: stepKey } : { acknowledge_step: stepKey }
      );
      setStatus(next);
      pushToast(
        currentlyAcked ? 'Step acknowledgment cleared.' : 'Onboarding step marked complete.',
        'success'
      );
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setMutatingKey(null);
    }
  };

  const toggleDismissed = async (dismissed: boolean) => {
    setMutatingKey('dismiss');
    setError(null);
    try {
      const next = await client.adminUpdateOnboardingState({ dismissed });
      setStatus(next);
      pushToast(dismissed ? 'Overview checklist banner hidden.' : 'Overview checklist banner restored.', 'default');
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setMutatingKey(null);
    }
  };

  const onApplyTheme = async () => {
    setApplyingTheme(true);
    setError(null);
    try {
      const preset = getThemePreset(selectedPreset);
      const saved = await client.adminUpsertThemeDraft(buildThemeDraftPayloadFromPreset(preset));
      const id =
        typeof saved.id === 'string'
          ? saved.id
          : (await client.adminListThemes({ limit: 25 })).items.find(
              (item) => item.theme_id === preset.themeId
            )?.id;
      if (id) {
        await client.adminPublishTheme(id);
      }
      pushToast(`Applied "${preset.shortName}" as your live storefront theme.`, 'success');
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setApplyingTheme(false);
    }
  };

  const onSeedDemoData = async () => {
    setSeedingDemo(true);
    setError(null);
    try {
      const res = await client.adminSeedDemoStore({
        theme_preset: selectedPreset,
        include_orders: true,
      });
      setSeedResult(res);
      pushToast(
        `Demo catalog loaded (${res.products_seeded} products, ${res.orders_seeded} orders, theme: ${res.active_theme_preset}).`,
        'success'
      );
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSeedingDemo(false);
    }
  };

  return (
    <div className="stack-lg">
      <PageHeader
        title="Store Launch Checklist"
        subtitle="Guided setup verified automatically against your live PostgreSQL store configuration, with instant theme selection and demo store seeding."
        actions={
          <div className="row">
            {status && (
              <Badge variant={status.is_complete ? 'success' : 'neutral'} dot>
                {status.completed_steps}/{status.total_steps} Complete ({status.percent_complete}%)
              </Badge>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              <RefreshCw size={14} aria-hidden="true" />
              Refresh
            </button>
          </div>
        }
      />

      <ErrorBanner error={error} onRetry={() => void load()} />

      {/* Interactive Theme Picker & Demo Seeder Card */}
      <section className="card stack-md" aria-label="Quick start storefront theme and demo data">
        <div className="row-between">
          <div className="row" style={{ gap: 10 }}>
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
              }}
              aria-hidden="true"
            >
              <Palette size={17} />
            </span>
            <div>
              <h2 className="card-title">Quick Start: Choose Storefront Theme &amp; Sample Data</h2>
              <p className="field-hint">
                Select one of 4 built-in themes (Dawn default + 3 curated options) and optionally populate KOVA Studio demo products, orders, and promotions.
              </p>
            </div>
          </div>
          <Link to="/themes" className="btn btn-ghost btn-sm">
            Open Full Customizer
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 12,
          }}
          role="radiogroup"
          aria-label="Select initial storefront theme"
        >
          {STOREFRONT_THEME_PRESETS.map((preset) => {
            const isSelected = selectedPreset === preset.presetId;
            return (
              <button
                key={preset.presetId}
                type="button"
                role="radio"
                aria-checked={isSelected}
                data-testid={`onboarding-theme-option-${preset.presetId}`}
                onClick={() => setSelectedPreset(preset.presetId)}
                style={{
                  textAlign: 'left',
                  padding: 12,
                  borderRadius: 10,
                  border: isSelected ? '2px solid var(--brand-accent)' : '1px solid var(--border-subtle)',
                  background: isSelected ? 'var(--brand-tint)' : 'var(--bg-surface)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div className="row-between">
                  <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                    {preset.shortName}
                  </strong>
                  <Badge variant={preset.isDefault ? 'success' : 'neutral'}>{preset.badge}</Badge>
                </div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  {preset.category}
                </span>
                <div className="row-between" style={{ marginTop: 4 }}>
                  <div className="theme-swatch-row">
                    {preset.swatches.map((hex) => (
                      <span
                        key={hex}
                        className="theme-swatch-dot"
                        style={{ background: hex }}
                      />
                    ))}
                  </div>
                  {isSelected && <Check size={15} color="var(--brand-accent)" aria-hidden="true" />}
                </div>
              </button>
            );
          })}
        </div>

        <div className="row-between" style={{ paddingTop: 4 }}>
          <div className="row">
            {canWriteThemes && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={applyingTheme}
                onClick={() => void onApplyTheme()}
              >
                <Palette size={14} aria-hidden="true" />
                {applyingTheme ? 'Applying Theme...' : `Activate ${getThemePreset(selectedPreset).shortName} Theme`}
              </button>
            )}
            {canManage && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={seedingDemo}
                data-testid="onboarding-seed-demo-btn"
                onClick={() => setConfirmSeedOpen(true)}
              >
                <Database size={14} aria-hidden="true" />
                {seedingDemo ? 'Seeding Demo Store...' : 'Load Demo Store Data (KOVA Studio)'}
              </button>
            )}
            <Link to="/settings/markets" className="btn btn-secondary btn-sm">
              Enable Selling Markets
            </Link>
          </div>
          {seedResult && (
            <Badge variant="success" dot>
              Loaded: {seedResult.products_seeded} products · {seedResult.orders_seeded} orders ·{' '}
              {seedResult.promotions_seeded} promos
            </Badge>
          )}
        </div>
      </section>

      <Modal
        open={confirmSeedOpen}
        title="Confirm Demo Store Seeding"
        onClose={() => setConfirmSeedOpen(false)}
      >
        <div className="stack">
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            This will insert KOVA Studio demo products, sample orders, promotions, and publish the{' '}
            <strong>{getThemePreset(selectedPreset).shortName}</strong> theme on this store. Do not
            run this on a store with live customer orders.
          </p>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setConfirmSeedOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              data-testid="onboarding-confirm-seed-demo-btn"
              disabled={seedingDemo}
              onClick={() => {
                setConfirmSeedOpen(false);
                void onSeedDemoData();
              }}
            >
              Confirm & Load Demo Data
            </button>
          </div>
        </div>
      </Modal>

      {loading && !status ? (
        <LoadingSkeleton rows={6} />
      ) : status ? (
        <>
          <section className="card stack-md" aria-label="Onboarding progress summary">
            <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
              <div className="row">
                <Sparkles size={18} color="var(--brand-accent)" aria-hidden="true" />
                <div>
                  <strong>
                    {status.is_complete
                      ? 'Your storefront is ready for commerce operations.'
                      : `${status.total_steps - status.completed_steps} setup step(s) remaining`}
                  </strong>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    Signals auto-update as you publish products, configure inventory, shipping, tax, payments, and email.
                  </div>
                </div>
              </div>
              {canManage && !status.is_complete && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={mutatingKey === 'dismiss'}
                  onClick={() => void toggleDismissed(!status.dismissed_at)}
                >
                  {status.dismissed_at ? 'Show Overview Banner' : 'Hide Overview Banner'}
                </button>
              )}
            </div>
            <div
              role="progressbar"
              aria-valuenow={status.percent_complete}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Store onboarding completion percentage"
              style={{
                width: '100%',
                height: 8,
                borderRadius: 999,
                backgroundColor: '#EBEBEB',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${status.percent_complete}%`,
                  height: '100%',
                  backgroundColor: 'var(--brand-accent)',
                  transition: 'width 200ms ease',
                }}
              />
            </div>
          </section>

          <div className="stack-md" data-testid="onboarding-steps-list">
            {status.steps.map((step, index) => (
              <section key={step.key} className="card row-between" style={{ gap: 16, flexWrap: 'wrap' }}>
                <div className="row" style={{ alignItems: 'flex-start', gap: 12, flex: '1 1 360px' }}>
                  {step.completed ? (
                    <CheckCircle2 size={20} color="var(--status-success-text)" aria-hidden="true" style={{ marginTop: 2 }} />
                  ) : (
                    <Circle size={20} color="var(--text-secondary)" aria-hidden="true" style={{ marginTop: 2 }} />
                  )}
                  <div className="stack-xs">
                    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <strong>
                        {index + 1}. {step.title}
                      </strong>
                      {step.auto_detected ? (
                        <Badge variant="success" dot>Auto-verified</Badge>
                      ) : step.acknowledged ? (
                        <Badge variant="neutral" dot>Acknowledged</Badge>
                      ) : (
                        <Badge variant="warning" dot>Pending</Badge>
                      )}
                    </div>
                    <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
                      {step.description}
                    </p>
                  </div>
                </div>

                <div className="row" style={{ gap: 8 }}>
                  <Link to={step.action_path} className="btn btn-secondary btn-sm">
                    Open Setup
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                  {canManage && !step.auto_detected && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={mutatingKey === step.key}
                      onClick={() => void toggleAcknowledge(step.key, step.acknowledged)}
                    >
                      {step.acknowledged ? 'Clear Manual Check' : 'Mark Complete'}
                    </button>
                  )}
                </div>
              </section>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
};
