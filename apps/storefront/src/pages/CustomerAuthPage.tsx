import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { KeyRound, LogIn, Mail, UserPlus } from 'lucide-react';
import { useCustomerAuth } from '../features/customer/CustomerAuthContext';
import { useI18n } from '../features/i18n/I18nContext';
import { useStorefront } from '../features/theme/ThemeContext';
import { formatStorefrontError } from '../lib/sdk';
import { applySeoMetadata } from '../lib/seo';

export type CustomerAuthMode = 'login' | 'register' | 'forgot' | 'reset';

export default function CustomerAuthPage({
  mode,
}: {
  readonly mode: CustomerAuthMode;
}): React.JSX.Element {
  const { client, config, theme } = useStorefront();
  const { locale, localizePath } = useI18n();
  const isVi = locale.startsWith('vi');
  const { customer, login, register } = useCustomerAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTo = searchParams.get('redirect') || '/account';
  const wantsDemoHint = searchParams.get('demo') === '1';
  const [demoModeEnabled, setDemoModeEnabled] = useState(false);

  useEffect(() => {
    if (mode !== 'login' || !wantsDemoHint) {
      setDemoModeEnabled(false);
      return;
    }
    let active = true;
    const base = config.apiBaseUrl.replace(/\/+$/, '');
    fetch(`${base}/admin/auth/demo-status`, { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { enabled?: boolean } | null) => {
        if (active) setDemoModeEnabled(Boolean(data?.enabled));
      })
      .catch(() => {
        if (active) setDemoModeEnabled(false);
      });
    return () => {
      active = false;
    };
  }, [config.apiBaseUrl, mode, wantsDemoHint]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [resetToken, setResetToken] = useState(searchParams.get('token') ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    const titles: Record<CustomerAuthMode, string> = {
      login: isVi ? 'Đăng nhập tài khoản' : 'Sign In',
      register: isVi ? 'Tạo tài khoản khách hàng' : 'Create Account',
      forgot: isVi ? 'Quên mật khẩu' : 'Forgot Password',
      reset: isVi ? 'Đặt lại mật khẩu' : 'Reset Password',
    };
    applySeoMetadata({
      title: `${titles[mode]} | ${theme.brandName}`,
      description: isVi
        ? 'Quản lý đơn hàng, sổ địa chỉ và điểm thưởng trên tài khoản khách hàng.'
        : 'Manage your orders, saved addresses, wishlist, and store credit.',
      canonicalPath: mode === 'login' ? '/login' : mode === 'register' ? '/register' : '/forgot-password',
    });
  }, [isVi, mode, theme.brandName]);

  useEffect(() => {
    if (customer && (mode === 'login' || mode === 'register')) {
      navigate(localizePath(redirectTo), { replace: true });
    }
  }, [customer, localizePath, mode, navigate, redirectTo]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login({ email: email.trim(), password });
        navigate(localizePath(redirectTo), { replace: true });
      } else if (mode === 'register') {
        await register({
          email: email.trim(),
          password,
          first_name: firstName.trim() || undefined,
          last_name: lastName.trim() || undefined,
          phone: phone.trim() || undefined,
          locale,
        });
        navigate(localizePath(redirectTo), { replace: true });
      } else if (mode === 'forgot') {
        const res = await client.storefrontForgotPassword(email.trim());
        setInfo(res.message);
      } else if (mode === 'reset') {
        await client.storefrontResetPassword({
          token: resetToken.trim(),
          new_password: password,
        });
        setInfo(
          isVi
            ? 'Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới.'
            : 'Password updated successfully. You may now sign in with your new password.'
        );
      }
    } catch (err) {
      setError(formatStorefrontError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 480, margin: '24px auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <section className="sf-card" data-testid={`customer-auth-${mode}`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          {mode === 'login' && <LogIn size={22} color="var(--sf-brand-primary)" aria-hidden="true" />}
          {mode === 'register' && <UserPlus size={22} color="var(--sf-brand-primary)" aria-hidden="true" />}
          {mode === 'forgot' && <Mail size={22} color="var(--sf-brand-primary)" aria-hidden="true" />}
          {mode === 'reset' && <KeyRound size={22} color="var(--sf-brand-primary)" aria-hidden="true" />}
          <h1 style={{ fontSize: 24, margin: 0 }}>
            {mode === 'login'
              ? isVi
                ? 'Đăng nhập tài khoản'
                : 'Sign In to Your Account'
              : mode === 'register'
                ? isVi
                  ? 'Đăng ký khách hàng'
                  : 'Create Customer Account'
                : mode === 'forgot'
                  ? isVi
                    ? 'Khôi phục mật khẩu'
                    : 'Forgot Password'
                  : isVi
                    ? 'Đặt lại mật khẩu'
                    : 'Reset Password'}
          </h1>
        </div>

        <p style={{ margin: '0 0 18px', fontSize: 14, color: 'var(--sf-text-secondary)' }}>
          {mode === 'login'
            ? isVi
              ? 'Xem lịch sử đơn hàng, sổ địa chỉ đã lưu, danh sách yêu thích và số dư Store Credit.'
              : 'Access your order history, saved addresses, wishlist, and store credit.'
            : mode === 'register'
              ? isVi
                ? 'Tạo tài khoản miễn phí để thanh toán nhanh hơn và tự động liên kết các đơn đã đặt.'
                : 'Create an account for faster checkout, saved addresses, and full order tracking.'
              : mode === 'forgot'
                ? isVi
                  ? 'Nhập email tài khoản để nhận hướng dẫn đặt lại mật khẩu.'
                  : 'Enter your account email to receive password reset instructions.'
                : isVi
                  ? 'Nhập mã đặt lại mật khẩu một lần và mật khẩu mới (tối thiểu 8 ký tự).'
                  : 'Enter your single-use reset token and choose a new password (min 8 characters).'}
        </p>

        {error ? (
          <div className="sf-alert sf-alert-error" role="alert" style={{ marginBottom: 14 }} data-testid="customer-auth-error">
            {error}
          </div>
        ) : null}

        {info ? (
          <div className="sf-alert sf-alert-info" role="status" style={{ marginBottom: 14 }} data-testid="customer-auth-info">
            {info}
          </div>
        ) : null}

        {mode === 'login' && wantsDemoHint && demoModeEnabled ? (
          <div
            className="sf-alert sf-alert-info"
            style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 8 }}
            data-testid="customer-demo-hint"
          >
            <div style={{ fontSize: 13 }}>
              <strong>{isVi ? 'Tài khoản khách hàng Demo:' : 'Demo Customer Account:'}</strong>{' '}
              <code className="sf-mono">claire.nguyen@example.com</code> /{' '}
              <code className="sf-mono">KovaCustomer!2026</code>
            </div>
            <div>
              <button
                type="button"
                className="sf-btn sf-btn-secondary sf-btn-sm"
                onClick={() => {
                  setEmail('claire.nguyen@example.com');
                  setPassword('KovaCustomer!2026');
                }}
              >
                {isVi ? 'Điền nhanh tài khoản Demo' : 'Fill Demo Customer Credentials'}
              </button>
            </div>
          </div>
        ) : null}

        <form onSubmit={(e) => void handleSubmit(e)} className="sf-form-grid">
          {mode === 'register' ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="sf-field">
                <label htmlFor="auth-first-name">{isVi ? 'Tên' : 'First name'}</label>
                <input
                  id="auth-first-name"
                  className="sf-input"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  autoComplete="given-name"
                  required
                />
              </div>
              <div className="sf-field">
                <label htmlFor="auth-last-name">{isVi ? 'Họ' : 'Last name'}</label>
                <input
                  id="auth-last-name"
                  className="sf-input"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  autoComplete="family-name"
                  required
                />
              </div>
            </div>
          ) : null}

          {mode !== 'reset' ? (
            <div className="sf-field">
              <label htmlFor="auth-email">Email *</label>
              <input
                id="auth-email"
                type="email"
                className="sf-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="you@example.com"
                data-testid="customer-auth-email"
                required
              />
            </div>
          ) : (
            <div className="sf-field">
              <label htmlFor="auth-reset-token">{isVi ? 'Mã đặt lại mật khẩu *' : 'Reset token *'}</label>
              <input
                id="auth-reset-token"
                className="sf-input sf-mono"
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                required
              />
            </div>
          )}

          {mode === 'register' ? (
            <div className="sf-field">
              <label htmlFor="auth-phone">{isVi ? 'Số điện thoại (tùy chọn)' : 'Phone (optional)'}</label>
              <input
                id="auth-phone"
                type="tel"
                className="sf-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
              />
            </div>
          ) : null}

          {mode !== 'forgot' ? (
            <div className="sf-field">
              <label htmlFor="auth-password">
                {mode === 'reset'
                  ? isVi
                    ? 'Mật khẩu mới *'
                    : 'New password *'
                  : isVi
                    ? 'Mật khẩu *'
                    : 'Password *'}
              </label>
              <input
                id="auth-password"
                type="password"
                className="sf-input"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                data-testid="customer-auth-password"
                required
              />
            </div>
          ) : null}

          <button
            type="submit"
            className="sf-btn sf-btn-primary sf-btn-full"
            disabled={submitting}
            data-testid="customer-auth-submit"
          >
            {submitting
              ? isVi
                ? 'Đang xử lý...'
                : 'Please wait...'
              : mode === 'login'
                ? isVi
                  ? 'Đăng nhập'
                  : 'Sign In'
                : mode === 'register'
                  ? isVi
                    ? 'Tạo tài khoản'
                    : 'Create Account'
                  : mode === 'forgot'
                    ? isVi
                      ? 'Gửi yêu cầu khôi phục'
                      : 'Send Reset Instructions'
                    : isVi
                      ? 'Cập nhật mật khẩu'
                      : 'Update Password'}
          </button>
        </form>

        <div
          style={{
            marginTop: 18,
            paddingTop: 14,
            borderTop: '1px solid var(--sf-border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: 13.5,
          }}
        >
          {mode === 'login' ? (
            <>
              <Link to={localizePath('/register')} className="sf-link-accent">
                {isVi ? 'Chưa có tài khoản? Đăng ký ngay' : 'New customer? Create an account'}
              </Link>
              <Link to={localizePath('/forgot-password')} style={{ color: 'var(--sf-text-secondary)' }}>
                {isVi ? 'Quên mật khẩu?' : 'Forgot password?'}
              </Link>
            </>
          ) : (
            <Link to={localizePath('/login')} className="sf-link-accent">
              {isVi ? 'Đã có tài khoản? Đăng nhập' : 'Already have an account? Sign in'}
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
