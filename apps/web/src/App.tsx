import React, { Component } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { WebI18nProvider } from './i18n';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { DemoPage } from './pages/DemoPage';
import { FeaturesPage } from './pages/FeaturesPage';
import { ArchitecturePage } from './pages/ArchitecturePage';
import { DevelopersPage } from './pages/DevelopersPage';
import { VnSeaSolutionPage } from './pages/VnSeaSolutionPage';
import { EnterpriseSolutionPage } from './pages/EnterpriseSolutionPage';
import { CloudPage } from './pages/CloudPage';
import { PricingPage } from './pages/PricingPage';
import { SecurityPage } from './pages/SecurityPage';
import { RoadmapPage } from './pages/RoadmapPage';

class WebErrorBoundary extends Component<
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
        <main style={{ maxWidth: 640, margin: '64px auto', padding: 24, textAlign: 'center' }}>
          <h1>Something went wrong</h1>
          <p>An unexpected error occurred while rendering this page.</p>
          <button type="button" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}

export const AppRoutes: React.FC = () => (
  <WebErrorBoundary>
    <WebI18nProvider>
      <Layout>
        <Routes>
          {/* Default English routes */}
          <Route path="/" element={<HomePage />} />
          <Route path="/demo" element={<DemoPage />} />
          <Route path="/features" element={<FeaturesPage />} />
          <Route path="/architecture" element={<ArchitecturePage />} />
          <Route path="/developers" element={<DevelopersPage />} />
          <Route path="/solutions/vn-sea" element={<VnSeaSolutionPage />} />
          <Route path="/solutions/enterprise" element={<EnterpriseSolutionPage />} />
          <Route path="/cloud" element={<CloudPage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/security" element={<SecurityPage />} />
          <Route path="/roadmap" element={<RoadmapPage />} />

          {/* Vietnamese localized routes (/vi/*) */}
          <Route path="/vi" element={<HomePage />} />
          <Route path="/vi/demo" element={<DemoPage />} />
          <Route path="/vi/features" element={<FeaturesPage />} />
          <Route path="/vi/architecture" element={<ArchitecturePage />} />
          <Route path="/vi/developers" element={<DevelopersPage />} />
          <Route path="/vi/solutions/vn-sea" element={<VnSeaSolutionPage />} />
          <Route path="/vi/solutions/enterprise" element={<EnterpriseSolutionPage />} />
          <Route path="/vi/cloud" element={<CloudPage />} />
          <Route path="/vi/pricing" element={<PricingPage />} />
          <Route path="/vi/security" element={<SecurityPage />} />
          <Route path="/vi/roadmap" element={<RoadmapPage />} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </WebI18nProvider>
  </WebErrorBoundary>
);

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
