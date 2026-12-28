import React, { useId, useState } from 'react';
import { AlertCircle, CheckCircle2, Cloud } from 'lucide-react';
import { SITE_CONFIG } from '../config/site';
import { PLANNED_CLOUD_TIERS, type PlannedTierId } from '../config/pricing';
import { useWebI18n } from '../i18n';
import { submitCloudWaitlist, WaitlistApiError, type WaitlistSubmissionResult } from '../lib/waitlist';

export interface WaitlistFormProps {
  readonly defaultTier?: PlannedTierId;
  readonly dark?: boolean;
  readonly compact?: boolean;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const WaitlistForm: React.FC<WaitlistFormProps> = ({
  defaultTier = 'growth',
  dark = false,
  compact = false,
}) => {
  const { dict, locale } = useWebI18n();
  const baseId = useId();
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [region, setRegion] = useState<string>(SITE_CONFIG.plannedCloudRegions[0].id);
  const [tier, setTier] = useState<PlannedTierId>(defaultTier);
  const [website, setWebsite] = useState(''); // honeypot
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WaitlistSubmissionResult | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim();
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setError(dict.waitlist.errorInvalidEmail);
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitCloudWaitlist({
        email: trimmedEmail,
        company: company.trim(),
        region,
        tier,
        locale,
        website,
      });
      setResult(res);
    } catch (err) {
      if (err instanceof WaitlistApiError) {
        setError(err.message);
      } else {
        setError(dict.waitlist.errorNetwork);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    return (
      <div
        role="status"
        className={dark ? 'fq-card-dark' : 'fq-card'}
        style={{
          borderColor: dark ? '#10B981' : '#047857',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <CheckCircle2
            size={22}
            color={dark ? '#34D399' : '#047857'}
            aria-hidden="true"
            style={{ flexShrink: 0, marginTop: 2 }}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <strong style={{ fontSize: '0.98rem' }}>
              {result.status === 'already_registered'
                ? dict.waitlist.successExisting
                : dict.waitlist.successCreated}
            </strong>
            {result.referenceId ? (
              <span
                className="fq-mono"
                style={{
                  fontSize: '0.8rem',
                  color: dark ? 'var(--fq-brand-mint)' : 'var(--fq-brand-primary)',
                }}
              >
                {dict.waitlist.refPrefix} {result.referenceId}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      className={dark ? 'fq-card-dark' : 'fq-card'}
      aria-label={dict.waitlist.heading}
    >
      {!compact ? (
        <div style={{ marginBottom: 18 }}>
          <span className={`fq-pill ${dark ? 'fq-pill-dark' : 'fq-pill-emerald'}`}>
            <Cloud size={13} aria-hidden="true" />
            {dict.waitlist.badge}
          </span>
          <h3 style={{ fontSize: '1.25rem', fontWeight: 750, marginTop: 12 }}>
            {dict.waitlist.heading}
          </h3>
          <p
            style={{
              fontSize: '0.875rem',
              marginTop: 6,
              color: dark ? 'var(--fq-text-muted-dark)' : 'var(--fq-text-secondary)',
            }}
          >
            {dict.waitlist.subheading}
          </p>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 12px',
            marginBottom: 14,
            borderRadius: 8,
            background: dark ? '#450A0A' : 'var(--fq-danger-bg)',
            color: dark ? '#FECACA' : 'var(--fq-danger-text)',
            border: `1px solid ${dark ? '#7F1D1D' : 'var(--fq-danger-border)'}`,
            fontSize: '0.83rem',
          }}
        >
          <AlertCircle size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      ) : null}

      {/* Honeypot field hidden from legitimate users */}
      <div style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden' }} aria-hidden="true">
        <label htmlFor={`${baseId}-website`}>Website</label>
        <input
          id={`${baseId}-website`}
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
        />
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: 12,
        }}
      >
        <div>
          <label className="fq-form-label" htmlFor={`${baseId}-email`}>
            {dict.waitlist.emailLabel} *
          </label>
          <input
            id={`${baseId}-email`}
            type="email"
            required
            className="fq-input"
            placeholder={dict.waitlist.emailPlaceholder}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div>
          <label className="fq-form-label" htmlFor={`${baseId}-company`}>
            {dict.waitlist.companyLabel}
          </label>
          <input
            id={`${baseId}-company`}
            type="text"
            className="fq-input"
            placeholder={dict.waitlist.companyPlaceholder}
            value={company}
            onChange={(e) => setCompany(e.target.value)}
          />
        </div>

        <div>
          <label className="fq-form-label" htmlFor={`${baseId}-region`}>
            {dict.waitlist.regionLabel}
          </label>
          <select
            id={`${baseId}-region`}
            className="fq-select"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
          >
            {SITE_CONFIG.plannedCloudRegions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="fq-form-label" htmlFor={`${baseId}-tier`}>
            {dict.waitlist.tierLabel}
          </label>
          <select
            id={`${baseId}-tier`}
            className="fq-select"
            value={tier}
            onChange={(e) => setTier(e.target.value as PlannedTierId)}
          >
            {PLANNED_CLOUD_TIERS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({dict.common.comingSoon})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        style={{
          marginTop: 16,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <p
          style={{
            fontSize: '0.76rem',
            color: dark ? 'var(--fq-text-muted-dark)' : 'var(--fq-text-secondary)',
            maxWidth: '46ch',
          }}
        >
          {dict.waitlist.privacyNote}
        </p>
        <button
          type="submit"
          disabled={submitting}
          className={`fq-btn ${dark ? 'fq-btn-dark-signal' : 'fq-btn-primary'}`}
        >
          {submitting ? dict.waitlist.submittingBtn : dict.waitlist.submitBtn}
        </button>
      </div>
    </form>
  );
};
