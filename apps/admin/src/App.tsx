import React, { Component } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './features/auth/AuthContext';
import { AdminI18nProvider } from './features/i18n/AdminI18nContext';
import { ToastProvider } from './components/ToastContext';
import { AppRouter } from './routes/AppRouter';

const routerBasename = import.meta.env.BASE_URL.replace(/\/+$/, '') || '/';

class AdminErrorBoundary extends Component<
  { readonly children: React.ReactNode },
  { readonly hasError: boolean }
> {
  public override state = { hasError: false };

  public static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  public override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="card" style={{ maxWidth: 520, margin: '64px auto', padding: 24 }}>
          <h2 style={{ marginBottom: 8 }}>Unexpected application error</h2>
          <p style={{ color: 'var(--fq-text-secondary)', marginBottom: 16 }}>
            The admin console encountered a rendering error. Reload to restore your workspace.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.location.reload()}
          >
            Reload Admin Console
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export const App: React.FC = () => (
  <AdminErrorBoundary>
    <BrowserRouter basename={routerBasename}>
      <ToastProvider>
        <AuthProvider>
          <AdminI18nProvider>
            <AppRouter />
          </AdminI18nProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </AdminErrorBoundary>
);

export default App;
