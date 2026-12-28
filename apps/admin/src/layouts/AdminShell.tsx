import React, { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  AppWindow,
  Bot,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CreditCard,
  ExternalLink,
  FileText,
  FolderTree,
  Globe2,
  Home,
  KeyRound,
  Languages,
  LogOut,
  Mail,
  Menu,
  Package,
  Palette,
  Percent,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store,
  Tag,
  Truck,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import { useAuth } from '../features/auth/AuthContext';
import { useAdminI18n } from '../features/i18n/AdminI18nContext';
import {
  canAccessPlatformReadiness,
  hasPermission,
  stepUpRemainingMinutes,
  type AdminPermission,
} from '../lib/permissions';
import { CommandSearchModal, type QuickNavEntry } from '../components/CommandSearchModal';
import { StepUpMfaModal } from '../components/StepUpMfaModal';
import { AdminAiAssistantDrawer } from '../features/ai/AdminAiAssistantDrawer';
import { FerqoraLogo } from '../components/FerqoraLogo';
import { Badge } from '../components/ui';

interface NavItem {
  readonly labelKey: string;
  readonly path: string;
  readonly icon: React.ReactNode;
  readonly permission?: AdminPermission | readonly AdminPermission[];
  readonly requirePlatformReadiness?: boolean;
  readonly advancedOnly?: boolean;
}

interface NavGroup {
  readonly labelKey: string;
  readonly items: readonly NavItem[];
}

const PRIMARY_NAV_GROUPS: readonly NavGroup[] = [
  {
    labelKey: 'nav.group.home',
    items: [
      { labelKey: 'nav.overview', path: '/', icon: <Home size={16} aria-hidden="true" />, permission: 'store.read' },
      { labelKey: 'nav.onboarding', path: '/onboarding', icon: <CheckCircle2 size={16} aria-hidden="true" />, permission: 'store.read' },
    ],
  },
  {
    labelKey: 'nav.group.sales',
    items: [
      { labelKey: 'nav.orders', path: '/orders', icon: <ShoppingBag size={16} aria-hidden="true" />, permission: 'orders.read' },
      { labelKey: 'nav.draftOrders', path: '/draft-orders', icon: <Receipt size={16} aria-hidden="true" />, permission: 'orders.read' },
      { labelKey: 'nav.posTerminal', path: '/pos', icon: <CreditCard size={16} aria-hidden="true" />, permission: 'orders.read' },
      { labelKey: 'nav.fulfillment', path: '/fulfillment', icon: <Truck size={16} aria-hidden="true" />, permission: ['orders.read', 'fulfillments.write'] },
      { labelKey: 'nav.returns', path: '/returns', icon: <RotateCcw size={16} aria-hidden="true" />, permission: ['orders.read', 'returns.write'] },
      { labelKey: 'nav.customers', path: '/customers', icon: <Users size={16} aria-hidden="true" />, permission: 'customers.read' },
    ],
  },
  {
    labelKey: 'nav.group.catalog',
    items: [
      { labelKey: 'nav.products', path: '/products', icon: <Package size={16} aria-hidden="true" />, permission: 'catalog.read' },
      { labelKey: 'nav.categories', path: '/categories', icon: <FolderTree size={16} aria-hidden="true" />, permission: 'catalog.read' },
      { labelKey: 'nav.inventory', path: '/inventory', icon: <Boxes size={16} aria-hidden="true" />, permission: 'inventory.read' },
      { labelKey: 'nav.pricing', path: '/pricing', icon: <Tag size={16} aria-hidden="true" />, permission: ['catalog.read', 'pricing.write'], advancedOnly: true },
      { labelKey: 'nav.promotions', path: '/promotions', icon: <Percent size={16} aria-hidden="true" />, permission: ['catalog.read', 'promotions.write'] },
    ],
  },
  {
    labelKey: 'nav.group.channels',
    items: [
      { labelKey: 'nav.themes', path: '/themes', icon: <Palette size={16} aria-hidden="true" />, permission: 'store.read' },
      { labelKey: 'nav.contentPages', path: '/content', icon: <FileText size={16} aria-hidden="true" />, permission: 'store.read' },
      { labelKey: 'nav.vnSea', path: '/settings/vn-sea', icon: <Globe2 size={16} aria-hidden="true" />, permission: 'store.read' },
      { labelKey: 'nav.workflows', path: '/workflows', icon: <Activity size={16} aria-hidden="true" />, permission: 'store.read', advancedOnly: true },
      { labelKey: 'nav.wave2', path: '/operations/v1-1', icon: <Store size={16} aria-hidden="true" />, permission: 'store.read', advancedOnly: true },
      { labelKey: 'nav.wave3', path: '/enterprise/v2-0', icon: <ShieldCheck size={16} aria-hidden="true" />, permission: 'store.read', advancedOnly: true },
    ],
  },
  {
    labelKey: 'nav.group.apps',
    items: [
      { labelKey: 'nav.apps', path: '/apps', icon: <AppWindow size={16} aria-hidden="true" />, permission: 'apps.manage', advancedOnly: true },
      { labelKey: 'nav.webhooks', path: '/webhooks', icon: <Webhook size={16} aria-hidden="true" />, permission: 'webhooks.read', advancedOnly: true },
    ],
  },
];

const SETTINGS_NAV_ITEMS: readonly NavItem[] = [
  { labelKey: 'nav.settings.store', path: '/settings/store', icon: <Settings size={15} aria-hidden="true" />, permission: 'store.read' },
  { labelKey: 'nav.settings.salesChannels', path: '/settings/sales-channels', icon: <KeyRound size={15} aria-hidden="true" />, permission: 'store.read' },
  { labelKey: 'nav.settings.team', path: '/settings/team', icon: <Users size={15} aria-hidden="true" />, permission: 'store.read' },
  { labelKey: 'nav.vnSea', path: '/settings/vn-sea', icon: <Globe2 size={15} aria-hidden="true" />, permission: 'store.read' },
  { labelKey: 'nav.settings.notifications', path: '/settings/notifications', icon: <Mail size={15} aria-hidden="true" />, permission: 'store.read' },
  { labelKey: 'nav.settings.markets', path: '/settings/markets', icon: <Globe2 size={15} aria-hidden="true" />, permission: 'store.read', advancedOnly: true },
  { labelKey: 'nav.settings.localization', path: '/settings/localization', icon: <Languages size={15} aria-hidden="true" />, permission: ['store.read', 'catalog.read'], advancedOnly: true },
  { labelKey: 'nav.settings.fx', path: '/settings/fx', icon: <RefreshCw size={15} aria-hidden="true" />, permission: ['store.read', 'pricing.write'], advancedOnly: true },
  { labelKey: 'nav.settings.shipping', path: '/settings/shipping', icon: <Truck size={15} aria-hidden="true" />, permission: 'catalog.read' },
  { labelKey: 'nav.settings.taxes', path: '/settings/taxes', icon: <Receipt size={15} aria-hidden="true" />, permission: 'catalog.read' },
  { labelKey: 'nav.settings.taxPayments', path: '/settings/tax-payments', icon: <ShieldCheck size={15} aria-hidden="true" />, permission: 'store.read', advancedOnly: true },
  { labelKey: 'nav.settings.privacy', path: '/settings/privacy', icon: <ShieldCheck size={15} aria-hidden="true" />, permission: ['customers.read', 'store.read'], advancedOnly: true },
  { labelKey: 'nav.settings.readiness', path: '/settings/readiness', icon: <ShieldCheck size={15} aria-hidden="true" />, requirePlatformReadiness: true, advancedOnly: true },
  { labelKey: 'nav.settings.activity', path: '/activity', icon: <Activity size={15} aria-hidden="true" />, permission: 'audit.read', advancedOnly: true },
];

export const AdminShell: React.FC = () => {
  const { user, isStepUpActive, ensureStepUp, logout } = useAuth();
  const { locale, simpleMode, setLocale, setSimpleMode, t } = useAdminI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);

  const isOnSettingsRoute =
    location.pathname.startsWith('/settings') || location.pathname === '/activity';
  const [settingsExpanded, setSettingsExpanded] = useState(isOnSettingsRoute);

  useEffect(() => {
    if (isOnSettingsRoute) {
      setSettingsExpanded(true);
    }
  }, [isOnSettingsRoute]);

  const visibleGroups = useMemo(() => {
    const perms = user?.permissions ?? [];
    return PRIMARY_NAV_GROUPS.map((g) => ({
      label: t(g.labelKey),
      items: g.items
        .filter((item) => {
          if (simpleMode && item.advancedOnly) return false;
          return item.requirePlatformReadiness
            ? canAccessPlatformReadiness(user)
            : hasPermission(perms, item.permission);
        })
        .map((item) => ({ ...item, label: t(item.labelKey) })),
    })).filter((g) => g.items.length > 0);
  }, [simpleMode, t, user]);

  const visibleSettings = useMemo(() => {
    const perms = user?.permissions ?? [];
    return SETTINGS_NAV_ITEMS.filter((item) => {
      if (simpleMode && item.advancedOnly) return false;
      return item.requirePlatformReadiness
        ? canAccessPlatformReadiness(user)
        : hasPermission(perms, item.permission);
    }).map((item) => ({ ...item, label: t(item.labelKey) }));
  }, [simpleMode, t, user]);

  const quickEntries = useMemo<QuickNavEntry[]>(() => {
    const seen = new Set<string>();
    const entries: QuickNavEntry[] = [];
    for (const g of visibleGroups) {
      for (const item of g.items) {
        if (!seen.has(item.path)) {
          seen.add(item.path);
          entries.push({ label: item.label, group: g.label, path: item.path });
        }
      }
    }
    for (const item of visibleSettings) {
      if (!seen.has(item.path)) {
        seen.add(item.path);
        entries.push({ label: item.label, group: 'Settings', path: item.path });
      }
    }
    return entries;
  }, [visibleGroups, visibleSettings]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  const breadcrumb = useMemo(() => {
    const parts = location.pathname.split('/').filter(Boolean);
    if (parts.length === 0) return 'Home';
    return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' / ');
  }, [location.pathname]);

  const stepUpMins = stepUpRemainingMinutes(user?.step_up_verified_until);
  const initials = (user?.full_name ?? 'AD')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? '')
    .join('');

  const storefrontUrl =
    (import.meta.env.VITE_STOREFRONT_URL as string | undefined) ?? '/';

  return (
    <div className="admin-shell">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* FERQORA Ledger Obsidian Full-Width Top Bar */}
      <header className="admin-topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="topbar-icon-btn mobile-menu-btn"
            aria-label="Open navigation menu"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu size={17} aria-hidden="true" />
          </button>

          <Link to="/" className="brand-mark" aria-label="FERQORA Admin Home">
            <FerqoraLogo variant="lockup" theme="dark" size={26} />
          </Link>

          {user && (
            <span className="topbar-store-badge" title={`${user.store_name} (${user.store_currency})`}>
              <Store size={13} aria-hidden="true" />
              <span>{user.store_name}</span>
            </span>
          )}
        </div>

        <div className="topbar-center">
          <button
            type="button"
            className="search-trigger"
            onClick={() => setCmdOpen(true)}
            aria-label="Open quick navigation search"
          >
            <span className="row" style={{ gap: 7 }}>
              <Search size={15} aria-hidden="true" />
              <span className="search-trigger-label">{t('topbar.search')}</span>
            </span>
            <span className="kbd">⌘K</span>
          </button>
        </div>

        <div className="topbar-right">
          <button
            type="button"
            className="topbar-icon-btn"
            aria-label="Open AI Assistant"
            data-testid="admin-ai-toggle"
            onClick={() => setAiOpen((v) => !v)}
          >
            <Bot size={15} aria-hidden="true" />
            <span className="topbar-user-meta">{t('topbar.aiAssistant')}</span>
          </button>

          <button
            type="button"
            className="topbar-icon-btn topbar-desktop-utility"
            aria-label="Toggle language"
            data-testid="admin-locale-toggle"
            onClick={() => void setLocale(locale === 'vi-VN' ? 'en-US' : 'vi-VN')}
          >
            <Languages size={14} aria-hidden="true" />
            <span className="topbar-user-meta">{locale === 'vi-VN' ? 'VI' : 'EN'}</span>
          </button>

          <button
            type="button"
            className="topbar-icon-btn topbar-desktop-utility"
            aria-label="Toggle simple mode"
            data-testid="admin-mode-toggle"
            onClick={() => void setSimpleMode(!simpleMode)}
          >
            <span className="topbar-user-meta">
              {simpleMode ? t('topbar.simpleMode') : t('topbar.advancedMode')}
            </span>
          </button>

          <a
            href={storefrontUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="topbar-icon-btn topbar-desktop-utility"
            title="Open live storefront in a new tab"
          >
            <ExternalLink size={14} aria-hidden="true" />
            <span className="topbar-user-meta">{t('topbar.storefront')}</span>
          </a>

          <span className="topbar-desktop-utility">
            {isStepUpActive ? (
              <Badge variant="success" dot>
                Step-Up {stepUpMins}m
              </Badge>
            ) : (
              <button
                type="button"
                className="topbar-icon-btn"
                onClick={() => void ensureStepUp('privileged administrative actions')}
              >
                <ShieldCheck size={14} aria-hidden="true" />
                <span className="topbar-user-meta">Step-Up MFA</span>
              </button>
            )}
          </span>

          {user && (
            <div className="topbar-user-pill">
              <span className="topbar-avatar" aria-hidden="true">
                {initials || 'FQ'}
              </span>
              <div className="topbar-user-meta" style={{ lineHeight: 1.2, paddingRight: 4 }}>
                <div style={{ fontSize: '0.76rem', fontWeight: 600, color: '#FFFFFF' }}>
                  {user.full_name}
                </div>
                <div style={{ fontSize: '0.68rem', color: '#A3A3A3' }}>{user.role_slug}</div>
              </div>
              <button
                type="button"
                className="topbar-icon-btn topbar-logout-btn"
                aria-label="Sign out"
                title="Sign out"
                onClick={async () => {
                  await logout();
                  navigate('/login', { replace: true });
                }}
              >
                <LogOut size={15} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </header>

      <div
        className={`sidebar-overlay ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />

      <div className="admin-body-frame">
        <aside
          className={`admin-sidebar ${sidebarOpen ? 'open' : ''}`}
          aria-label="Merchant Admin Navigation"
        >
          <div className="sidebar-mobile-header">
            <FerqoraLogo variant="lockup" theme="light" size={24} />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label="Close navigation menu"
              onClick={() => setSidebarOpen(false)}
            >
              <X size={17} aria-hidden="true" />
            </button>
          </div>

          {user && (
            <div className="sidebar-store-pill">
              <div className="sidebar-store-name">{user.store_name}</div>
              <div className="sidebar-store-meta mono">
                {user.store_slug} &bull; {user.store_currency}
              </div>
            </div>
          )}

          {/* Mobile Quick Controls (Language, Mode, Storefront, Step-Up MFA) */}
          <div className="sidebar-mobile-controls">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void setLocale(locale === 'vi-VN' ? 'en-US' : 'vi-VN')}
            >
              <Languages size={14} aria-hidden="true" />
              <span>{locale === 'vi-VN' ? 'Tiếng Việt' : 'English'}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void setSimpleMode(!simpleMode)}
            >
              <span>{simpleMode ? t('topbar.simpleMode') : t('topbar.advancedMode')}</span>
            </button>
            <a
              href={storefrontUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-sm"
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>{t('topbar.storefront')}</span>
            </a>
            {isStepUpActive ? (
              <Badge variant="success" dot>
                Step-Up {stepUpMins}m
              </Badge>
            ) : (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setSidebarOpen(false);
                  void ensureStepUp('privileged administrative actions');
                }}
              >
                <ShieldCheck size={14} aria-hidden="true" />
                <span>Step-Up MFA</span>
              </button>
            )}
          </div>

          <nav className="sidebar-nav" aria-label="Primary sections">
            {visibleGroups.map((group) => (
              <div key={group.label}>
                <div className="nav-group-label">{group.label}</div>
                <ul className="nav-list">
                  {group.items.map((item) => (
                    <li key={item.path}>
                      <NavLink
                        to={item.path}
                        end={item.path === '/'}
                        className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                      >
                        {item.icon}
                        <span>{item.label}</span>
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            {visibleSettings.length > 0 && (
              <div className="sidebar-settings-footer">
                <button
                  type="button"
                  className="sidebar-settings-toggle"
                  aria-expanded={settingsExpanded}
                  onClick={() => setSettingsExpanded((v) => !v)}
                >
                  <span className="row" style={{ gap: 9 }}>
                    <Settings size={16} aria-hidden="true" />
                    <span>{t('nav.settings')}</span>
                  </span>
                  {settingsExpanded ? (
                    <ChevronDown size={15} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={15} aria-hidden="true" />
                  )}
                </button>
                {settingsExpanded && (
                  <ul className="nav-list" style={{ marginTop: 6 }}>
                    {visibleSettings.map((item) => (
                      <li key={item.path}>
                        <NavLink
                          to={item.path}
                          className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                        >
                          {item.icon}
                          <span>{item.label}</span>
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </nav>
        </aside>

        <div className="admin-main-col">
          {user?.email?.endsWith('.demo') && (
            <div
              className="banner banner-warning"
              data-testid="public-demo-ribbon"
              style={{
                borderRadius: 0,
                borderLeft: 'none',
                borderRight: 'none',
                borderTop: 'none',
                padding: '8px 20px',
                fontSize: '0.82rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <span>
                <strong>{locale === 'vi-VN' ? 'Phiên Demo Công khai:' : 'Public Sandbox Demo:'}</strong>{' '}
                {locale === 'vi-VN'
                  ? 'Toàn bộ thay đổi chạy trên PostgreSQL 16 thật và tự động khôi phục dữ liệu mẫu theo chu kỳ.'
                  : 'All actions execute against live PostgreSQL 16 and reset periodically.'}
              </span>
              <a
                href={storefrontUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <ExternalLink size={13} aria-hidden="true" />
                {locale === 'vi-VN' ? 'Mở Storefront Demo' : 'Open Storefront Demo'}
              </a>
            </div>
          )}
          <div className="admin-subbar">
            <nav className="breadcrumbs" aria-label="Breadcrumb">
              <span>Admin</span>
              <span aria-hidden="true">/</span>
              <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{breadcrumb}</strong>
            </nav>
          </div>

          <main id="main-content" className="admin-content">
            <Outlet />
          </main>
        </div>
      </div>

      <CommandSearchModal open={cmdOpen} onClose={() => setCmdOpen(false)} entries={quickEntries} />
      <StepUpMfaModal />
      <AdminAiAssistantDrawer open={aiOpen} onClose={() => setAiOpen(false)} />
    </div>
  );
};
