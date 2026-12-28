import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { KeyRound, Languages, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import type { AdminDemoStatusView } from '@ferqora/sdk';
import { createAdminSdkClient, extractApiError, type FormattedApiError } from '../../lib/sdk';
import { useAuth } from './AuthContext';
import { useAdminI18n } from '../i18n/AdminI18nContext';
import { ErrorBanner } from '../../components/ui';
import { FerqoraLogo } from '../../components/FerqoraLogo';

export const LoginPage: React.FC = () => {
  const { establishSession, sessionExpiredReason, clearExpiredReason } = useAuth();
  const { locale, setLocale } = useAdminI18n();
  const isVi = locale === 'vi-VN';
  const navigate = useNavigate();
  const location = useLocation();
  const rawFrom = (location.state as { from?: string } | null)?.from;
  const redirectTarget =
    typeof rawFrom === 'string' &&
    rawFrom.startsWith('/') &&
    !rawFrom.startsWith('//') &&
    rawFrom !== '/login'
      ? rawFrom
      : '/';

  const [step, setStep] = useState<'credentials' | 'mfa'>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [mfaMode, setMfaMode] = useState<'totp' | 'recovery'>('totp');
  const [mfaCode, setMfaCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<FormattedApiError | null>(null);
  const [demoStatus, setDemoStatus] = useState<AdminDemoStatusView | null>(null);
  const autoDemoTriggered = useRef(false);

  const handleDemoLogin = useCallback(async () => {
    clearExpiredReason();
    setSubmitting(true);
    setError(null);
    try {
      const anonClient = createAdminSdkClient(null);
      const res = await anonClient.adminDemoLogin();
      await establishSession(res.access_token);
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  }, [clearExpiredReason, establishSession, navigate, redirectTarget]);

  useEffect(() => {
    let active = true;
    const anonClient = createAdminSdkClient(null);
    if (typeof anonClient.adminGetDemoStatus !== 'function') return;
    anonClient
      .adminGetDemoStatus()
      .then((status) => {
        if (!active) return;
        setDemoStatus(status);
        const params = new URLSearchParams(location.search);
        if (status.enabled && params.get('demo') === '1' && !autoDemoTriggered.current) {
          autoDemoTriggered.current = true;
          void handleDemoLogin();
        }
      })
      .catch(() => {
        // Demo status endpoint unavailable or disabled; keep standard MFA login
      });
    return () => {
      active = false;
    };
  }, [handleDemoLogin, location.search]);

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearExpiredReason();
    setSubmitting(true);
    setError(null);
    try {
      const anonClient = createAdminSdkClient(null);
      const res = await anonClient.adminLogin({
        email: email.trim(),
        password,
      });
      // Immediately clear password from React state once submitted
      setPassword('');
      if (res.mfa_required && res.mfa_challenge_token) {
        setChallengeToken(res.mfa_challenge_token);
        setStep('mfa');
        return;
      }
      if (res.access_token) {
        await establishSession(res.access_token);
        navigate(redirectTarget, { replace: true });
        return;
      }
      setError({
        status: 401,
        code: 'MFA_CHALLENGE_REQUIRED',
        message: 'MFA verification is required to establish a staff session.',
        requestId: '',
        isStepUpRequired: false,
        isUnauthorized: true,
      });
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setSubmitting(true);
    setError(null);
    try {
      const anonClient = createAdminSdkClient(null);
      const res = await anonClient.adminVerifyMfa(
        mfaMode === 'totp'
          ? { totp_code: mfaCode.trim() }
          : { recovery_code: mfaCode.trim() },
        challengeToken
      );
      setMfaCode('');
      if (!res.access_token) {
        throw new Error('Server did not issue an authenticated session token');
      }
      await establishSession(res.access_token);
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="row-between" style={{ marginBottom: 20 }}>
          <div className="row">
            <FerqoraLogo variant="mark" theme="light" size={38} />
            <div>
              <h1 style={{ fontSize: '1.25rem', fontWeight: 800 }}>
                {isVi ? 'Quản trị Cửa hàng FERQORA' : 'FERQORA Merchant Admin'}
              </h1>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {step === 'credentials'
                  ? isVi
                    ? 'Đăng nhập bằng tài khoản nhân viên cửa hàng'
                    : 'Sign in with your store staff account'
                  : isVi
                    ? 'Xác thực mã TOTP hoặc mã khôi phục'
                    : 'Verify your TOTP authenticator or recovery code'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-label="Toggle login language"
            onClick={() => void setLocale(isVi ? 'en-US' : 'vi-VN')}
          >
            <Languages size={14} aria-hidden="true" />
            {isVi ? 'VI' : 'EN'}
          </button>
        </div>

        <div className="stack-md">
          {sessionExpiredReason && (
            <div className="banner banner-warning" role="status">
              <span>{sessionExpiredReason}</span>
            </div>
          )}

          <ErrorBanner error={error} />

          {demoStatus?.enabled && step === 'credentials' && (
            <div
              className="card stack-sm"
              data-testid="public-demo-login-card"
              style={{
                background: 'var(--bg-subtle)',
                borderColor: 'var(--brand-primary)',
                padding: 14,
              }}
            >
              <div className="row" style={{ gap: 8 }}>
                <Sparkles size={16} color="var(--brand-primary)" aria-hidden="true" />
                <strong style={{ fontSize: '0.9rem' }}>
                  {isVi ? 'Chế độ Dùng thử Trực tiếp (Public Demo)' : 'Interactive Live Sandbox Demo'}
                </strong>
              </div>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
                {isVi
                  ? `Trải nghiệm đầy đủ bảng điều khiển quản trị cửa hàng ${demoStatus.store_name ?? 'FERQORA'} với dữ liệu thực trên PostgreSQL 16 (tự làm mới định kỳ).`
                  : `Explore the full ${demoStatus.store_name ?? 'FERQORA'} merchant dashboard backed by live PostgreSQL 16 (resets periodically).`}
              </p>
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                data-testid="public-demo-login-btn"
                disabled={submitting}
                onClick={() => void handleDemoLogin()}
              >
                <Sparkles size={15} aria-hidden="true" />
                {submitting
                  ? isVi
                    ? 'Đang mở phiên Demo...'
                    : 'Launching Demo Session...'
                  : isVi
                    ? 'Vào Admin Demo ngay (1 chạm)'
                    : 'Enter Live Admin Demo (1-Click)'}
              </button>
            </div>
          )}

          {step === 'credentials' ? (
            <form className="stack-md" onSubmit={handleCredentialsSubmit} noValidate>
              <div className="field">
                <label className="field-label" htmlFor="admin-email">
                  {isVi ? 'Email đăng nhập' : 'Work Email'}
                </label>
                <input
                  id="admin-email"
                  name="email"
                  type="email"
                  className="input"
                  autoComplete="username"
                  placeholder="owner@ferqora.app"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="admin-password">
                  {isVi ? 'Mật khẩu' : 'Password'}
                </label>
                <input
                  id="admin-password"
                  name="password"
                  type="password"
                  className="input"
                  autoComplete="current-password"
                  placeholder={isVi ? 'Tối thiểu 12 ký tự' : 'Minimum 12 characters'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={submitting || !email.trim() || !password}
              >
                <Lock size={16} aria-hidden="true" />
                {submitting
                  ? isVi
                    ? 'Đang xác thực...'
                    : 'Authenticating...'
                  : isVi
                    ? 'Tiếp tục xác thực MFA'
                    : 'Continue to MFA Verification'}
              </button>
            </form>
          ) : (
            <form className="stack-md" onSubmit={handleMfaSubmit} noValidate>
              <div className="banner banner-success">
                <div className="row" style={{ alignItems: 'flex-start' }}>
                  <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <div>
                    Credentials verified for <strong>{email}</strong>. Enter your authenticator
                    code to complete sign-in.
                  </div>
                </div>
              </div>

              <div className="row">
                <button
                  type="button"
                  className={`btn btn-sm ${mfaMode === 'totp' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setMfaMode('totp');
                    setMfaCode('');
                  }}
                >
                  Authenticator (TOTP)
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${mfaMode === 'recovery' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setMfaMode('recovery');
                    setMfaCode('');
                  }}
                >
                  Recovery Code
                </button>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="admin-mfa-code">
                  {mfaMode === 'totp' ? '6-Digit TOTP Code' : 'Recovery Code'}
                </label>
                <input
                  id="admin-mfa-code"
                  name="mfa_code"
                  type="text"
                  inputMode={mfaMode === 'totp' ? 'numeric' : 'text'}
                  autoComplete="one-time-code"
                  className="input mono"
                  placeholder={mfaMode === 'totp' ? '123456' : 'FQRC-XXXX-XXXX-XXXX'}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  autoFocus
                  required
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={submitting || !mfaCode.trim()}
              >
                <KeyRound size={16} aria-hidden="true" />
                {submitting ? 'Verifying...' : 'Verify & Open Dashboard'}
              </button>

              <button
                type="button"
                className="btn btn-ghost"
                style={{ width: '100%' }}
                onClick={() => {
                  setStep('credentials');
                  setChallengeToken(null);
                  setMfaCode('');
                  setError(null);
                }}
              >
                Back to sign in
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
