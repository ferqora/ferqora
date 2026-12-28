import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { StoreUiPreferencesView } from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';

export type AdminLocale = 'en-US' | 'vi-VN';

const STORAGE_LOCALE_KEY = 'ferqora.admin.locale.v1';
const STORAGE_SIMPLE_KEY = 'ferqora.admin.simple_mode.v1';

type AdminMessages = Readonly<Record<string, string>>;

const MESSAGES: Readonly<Record<AdminLocale, AdminMessages>> = {
  'en-US': {
    'nav.group.home': 'Home',
    'nav.group.sales': 'Sales & Customers',
    'nav.group.catalog': 'Catalog',
    'nav.group.channels': 'Sales Channels',
    'nav.group.apps': 'Apps & Integrations',
    'nav.overview': 'Overview',
    'nav.onboarding': 'Setup Guide',
    'nav.orders': 'Orders',
    'nav.draftOrders': 'Draft Orders',
    'nav.posTerminal': 'POS Counter',
    'nav.fulfillment': 'Fulfillment',
    'nav.returns': 'Returns',
    'nav.customers': 'Customers',
    'nav.products': 'Products',
    'nav.categories': 'Categories',
    'nav.inventory': 'Inventory',
    'nav.pricing': 'Pricing',
    'nav.promotions': 'Promotions',
    'nav.themes': 'Online Store & Themes',
    'nav.contentPages': 'Content Pages (CMS)',
    'nav.vnSea': 'VN & SEA Commerce',
    'nav.workflows': 'Workflows',
    'nav.wave2': 'Community v1.1',
    'nav.wave3': 'Enterprise v2.0',
    'nav.apps': 'Installed Apps',
    'nav.webhooks': 'Webhooks',
    'nav.settings': 'Settings',
    'nav.settings.store': 'Store Settings',
    'nav.settings.salesChannels': 'Sales Channels & API Keys',
    'nav.settings.team': 'Team & RBAC',
    'nav.settings.notifications': 'Email Notifications',
    'nav.settings.markets': 'Markets',
    'nav.settings.localization': 'Localization',
    'nav.settings.fx': 'FX & Currency',
    'nav.settings.shipping': 'Shipping',
    'nav.settings.taxes': 'Taxes',
    'nav.settings.taxPayments': 'Tax & Payments',
    'nav.settings.privacy': 'Privacy & Data',
    'nav.settings.readiness': 'Global Readiness',
    'nav.settings.activity': 'Activity Log',
    'topbar.search': 'Search orders, products, settings...',
    'topbar.storefront': 'Storefront',
    'topbar.simpleMode': 'Simple Mode',
    'topbar.advancedMode': 'Advanced Mode',
    'topbar.aiAssistant': 'AI Assistant',
    'topbar.signOut': 'Sign out',
    'pos.title': 'POS Counter Terminal (Barcode + Split Cash/VietQR + K80)',
    'pos.subtitle': 'Fast walk-in checkout with barcode/SKU scanning, split cash & live dynamic VietQR payment, and K80 thermal receipt printing.',
    'vnsea.tab.marketplace': 'Marketplaces (Shopee/TikTok)',
    'vnsea.tab.einvoice': 'VN E-Invoice & Widgets',
    'overview.title': 'Store Overview',
    'overview.subtitle': 'Live orders, revenue, conversion and low-stock health.',
    'draft.title': 'Draft Orders (Quick Chat / Phone)',
    'draft.subtitle': 'Create orders from Zalo, Facebook, phone or walk-in chats in seconds, generate VietQR links, and convert atomically to live orders.',
    'draft.createBtn': 'Create Draft Order',
    'draft.convertBtn': 'Convert to Order',
    'draft.converted': 'Converted',
    'draft.channel': 'Sales Channel',
    'draft.paymentMethod': 'Payment Method',
    'draft.customerEmail': 'Customer Email',
    'draft.customerName': 'Customer Name',
    'draft.customerPhone': 'Phone Number',
    'draft.currency': 'Currency',
    'draft.shippingFee': 'Shipping Fee',
    'draft.product': 'Product / Variant',
    'draft.customTitle': 'Item Title',
    'draft.qty': 'Qty',
    'draft.unitPrice': 'Unit Price',
    'draft.notes': 'Order Notes',
    'draft.emptyTitle': 'No draft orders yet',
    'draft.emptyDesc': 'Create a quick draft order above when closing sales via chat, Zalo, Facebook, or phone.',
    'vnsea.title': 'Vietnam & SEA Commerce Hub',
    'vnsea.subtitle': 'Configure bilingual defaults, Simple Mode for everyday merchants, VietQR auto-reconciliation, COD payouts, GHN/GHTK shipping, Zalo ZNS, and SEA Country Packs.',
    'vnsea.tab.overview': 'Language & Country Packs',
    'vnsea.tab.vietqr': 'VietQR Auto-Pay',
    'vnsea.tab.cod': 'COD Reconciliation',
    'vnsea.tab.carriers': 'VN/SEA Carriers',
    'vnsea.tab.zalo': 'Zalo OA / ZNS',
    'vnsea.saveBtn': 'Save Configuration',
    'vnsea.reconcileBtn': 'Mark Reconciled',
    'wf.title': 'Durable Workflow Executions',
    'wf.subtitle': 'Inspect multi-step commerce workflows (Draft Order conversion, Order Edits, Exchanges, VietQR reconciliation) recorded in PostgreSQL.',
    'wf.emptyTitle': 'No workflow runs yet',
    'wf.emptyDesc': 'Workflow runs appear automatically when you convert draft orders, apply order edits, create exchanges, or receive VietQR webhooks.',
    'order.editBtn': 'Edit Order',
    'order.exchangeBtn': 'Create Exchange',
    'order.vietqrBtn': 'Generate VietQR',
    'order.codRisk': 'COD Risk Check',
    'order.editsHeading': 'Order Edits & Adjustments',
    'order.exchangesHeading': 'Order Exchanges',
  },
  'vi-VN': {
    'nav.group.home': 'Trang chủ',
    'nav.group.sales': 'Bán hàng & Khách hàng',
    'nav.group.catalog': 'Sản phẩm & Kho',
    'nav.group.channels': 'Kênh bán hàng',
    'nav.group.apps': 'Ứng dụng & Kết nối',
    'nav.overview': 'Tổng quan',
    'nav.onboarding': 'Hướng dẫn thiết lập',
    'nav.orders': 'Đơn hàng',
    'nav.draftOrders': 'Tạo đơn nhanh (Đơn nháp)',
    'nav.posTerminal': 'Bán tại quầy (POS)',
    'nav.fulfillment': 'Giao hàng & Đóng gói',
    'nav.returns': 'Trả hàng & Hoàn tiền',
    'nav.customers': 'Khách hàng',
    'nav.products': 'Sản phẩm',
    'nav.categories': 'Danh mục',
    'nav.inventory': 'Kho hàng',
    'nav.pricing': 'Bảng giá',
    'nav.promotions': 'Khuyến mãi',
    'nav.themes': 'Website & Giao diện',
    'nav.contentPages': 'Trang nội dung (CMS)',
    'nav.vnSea': 'Bán hàng VN & ĐNA',
    'nav.workflows': 'Lịch sử Quy trình',
    'nav.wave2': 'Vận hành v1.1',
    'nav.wave3': 'Doanh nghiệp v2.0',
    'nav.apps': 'Ứng dụng đã cài',
    'nav.webhooks': 'Webhooks',
    'nav.settings': 'Cài đặt',
    'nav.settings.store': 'Cài đặt cửa hàng',
    'nav.settings.salesChannels': 'Kênh bán & API Keys',
    'nav.settings.team': 'Nhân sự & Phân quyền',
    'nav.settings.notifications': 'Thông báo Email',
    'nav.settings.markets': 'Thị trường',
    'nav.settings.localization': 'Đa ngôn ngữ',
    'nav.settings.fx': 'Tỷ giá & Tiền tệ',
    'nav.settings.shipping': 'Vận chuyển',
    'nav.settings.taxes': 'Thuế',
    'nav.settings.taxPayments': 'Thuế & Thanh toán',
    'nav.settings.privacy': 'Quyền riêng tư',
    'nav.settings.readiness': 'Global Readiness',
    'nav.settings.activity': 'Nhật ký hoạt động',
    'topbar.search': 'Tìm đơn hàng, sản phẩm, cài đặt...',
    'topbar.storefront': 'Xem cửa hàng',
    'topbar.simpleMode': 'Chế độ Đơn giản',
    'topbar.advancedMode': 'Chế độ Nâng cao',
    'topbar.aiAssistant': 'Trợ lý AI',
    'topbar.signOut': 'Đăng xuất',
    'pos.title': 'Bán Hàng Tại Quầy POS (Mã vạch + Tiền mặt/VietQR + In K80)',
    'pos.subtitle': 'Quét mã vạch/SKU siêu nhanh, hỗ trợ thanh toán hỗn hợp (Tiền mặt + VietQR động) và in hóa đơn nhiệt khổ K80.',
    'vnsea.tab.marketplace': 'Sàn TMĐT (Shopee/TikTok)',
    'vnsea.tab.einvoice': 'Hóa đơn ĐT & Widgets',
    'overview.title': 'Tổng quan cửa hàng',
    'overview.subtitle': 'Doanh thu thực tế, đơn hàng mới và cảnh báo tồn kho.',
    'draft.title': 'Tạo đơn nhanh (Đơn nháp Zalo / Facebook / Điện thoại)',
    'draft.subtitle': 'Chốt đơn qua tin nhắn trong vài giây, tự động tính tiền VND/USD, tạo mã VietQR và chuyển thành đơn chính thức chỉ với 1 nút bấm.',
    'draft.createBtn': 'Tạo đơn nháp',
    'draft.convertBtn': 'Chốt thành đơn chính thức',
    'draft.converted': 'Đã chuyển thành đơn',
    'draft.channel': 'Kênh bán hàng',
    'draft.paymentMethod': 'Phương thức thanh toán',
    'draft.customerEmail': 'Email khách hàng',
    'draft.customerName': 'Tên khách hàng',
    'draft.customerPhone': 'Số điện thoại',
    'draft.currency': 'Tiền tệ',
    'draft.shippingFee': 'Phí vận chuyển',
    'draft.product': 'Chọn sản phẩm từ kho',
    'draft.customTitle': 'Tên sản phẩm',
    'draft.qty': 'Số lượng',
    'draft.unitPrice': 'Đơn giá',
    'draft.notes': 'Ghi chú đơn hàng',
    'draft.emptyTitle': 'Chưa có đơn nháp nào',
    'draft.emptyDesc': 'Hãy tạo đơn nháp phía trên khi chốt đơn cho khách qua Zalo, Facebook hoặc điện thoại.',
    'vnsea.title': 'Trung tâm Vận hành Việt Nam & Đông Nam Á',
    'vnsea.subtitle': 'Cài đặt song ngữ Anh - Việt, Chế độ Đơn giản cho chủ shop, chuyển khoản VietQR tự động gạch nợ, đối soát COD, vận chuyển GHN/GHTK, Zalo ZNS và Gói thị trường ĐNA.',
    'vnsea.tab.overview': 'Ngôn ngữ & Thị trường ĐNA',
    'vnsea.tab.vietqr': 'VietQR Tự động gạch nợ',
    'vnsea.tab.cod': 'Đối soát COD',
    'vnsea.tab.carriers': 'Vận chuyển GHN / GHTK',
    'vnsea.tab.zalo': 'Zalo OA / ZNS',
    'vnsea.saveBtn': 'Lưu cấu hình',
    'vnsea.reconcileBtn': 'Xác nhận đã đối soát',
    'wf.title': 'Lịch sử Thực thi Quy trình (Workflows)',
    'wf.subtitle': 'Theo dõi chi tiết từng bước của các quy trình giao dịch bền bỉ (chốt đơn nháp, sửa đơn, đổi hàng, gạch nợ VietQR) lưu trên PostgreSQL.',
    'wf.emptyTitle': 'Chưa có quy trình nào được ghi nhận',
    'wf.emptyDesc': 'Lịch sử sẽ tự động hiển thị khi bạn chốt đơn nháp, sửa đơn, tạo đổi hàng hoặc nhận webhook VietQR.',
    'order.editBtn': 'Sửa đơn hàng',
    'order.exchangeBtn': 'Tạo đổi hàng',
    'order.vietqrBtn': 'Tạo mã VietQR',
    'order.codRisk': 'Kiểm tra rủi ro COD',
    'order.editsHeading': 'Lịch sử Sửa đơn hàng',
    'order.exchangesHeading': 'Lịch sử Đổi hàng',
  },
};

export interface AdminI18nContextValue {
  readonly locale: AdminLocale;
  readonly simpleMode: boolean;
  readonly preferences: StoreUiPreferencesView | null;
  readonly setLocale: (next: AdminLocale) => Promise<void>;
  readonly setSimpleMode: (next: boolean) => Promise<void>;
  readonly refreshPreferences: () => Promise<void>;
  readonly t: (key: string, fallback?: string) => string;
}

const DEFAULT_FALLBACK_CTX: AdminI18nContextValue = {
  locale: 'en-US',
  simpleMode: false,
  preferences: null,
  setLocale: async () => {},
  setSimpleMode: async () => {},
  refreshPreferences: async () => {},
  t: (key, fallback) => MESSAGES['en-US'][key] ?? fallback ?? key,
};

const AdminI18nContext = createContext<AdminI18nContextValue>(DEFAULT_FALLBACK_CTX);

function readInitialLocale(): AdminLocale {
  try {
    const saved = window.localStorage.getItem(STORAGE_LOCALE_KEY);
    if (saved === 'vi-VN' || saved === 'en-US') return saved;
  } catch {
    // ignore storage errors in restricted contexts
  }
  return 'en-US';
}

function readInitialSimpleMode(): boolean {
  try {
    const saved = window.localStorage.getItem(STORAGE_SIMPLE_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    // ignore
  }
  return false;
}

export const AdminI18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { client, user } = useAuth();
  const [locale, setLocaleState] = useState<AdminLocale>(readInitialLocale);
  const [simpleMode, setSimpleModeState] = useState<boolean>(readInitialSimpleMode);
  const [preferences, setPreferences] = useState<StoreUiPreferencesView | null>(null);

  const refreshPreferences = useCallback(async () => {
    if (!user) return;
    try {
      const prefs = await client.adminGetUiPreferences();
      setPreferences(prefs);
      if (prefs.admin_locale === 'en-US' || prefs.admin_locale === 'vi-VN') {
        setLocaleState(prefs.admin_locale);
        try {
          window.localStorage.setItem(STORAGE_LOCALE_KEY, prefs.admin_locale);
        } catch {
          // ignore
        }
      }
      setSimpleModeState(Boolean(prefs.simple_mode));
      try {
        window.localStorage.setItem(STORAGE_SIMPLE_KEY, String(Boolean(prefs.simple_mode)));
      } catch {
        // ignore
      }
    } catch {
      // Keep current locale cleanly if preferences endpoint is unavailable in isolated unit tests
    }
  }, [client, user]);

  useEffect(() => {
    void refreshPreferences();
  }, [refreshPreferences]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const persistPrefs = useCallback(
    async (nextLocale: AdminLocale, nextSimple: boolean) => {
      if (!user || !preferences) return;
      try {
        const updated = await client.adminUpsertUiPreferences({
          admin_locale: nextLocale,
          storefront_default_locale: preferences.storefront_default_locale,
          simple_mode: nextSimple,
          active_country_packs: preferences.active_country_packs,
          cod_risk_return_threshold: preferences.cod_risk_return_threshold,
        });
        setPreferences(updated);
      } catch {
        // Non-blocking fallback when staff role lacks store.manage
      }
    },
    [client, preferences, user]
  );

  const setLocale = useCallback(
    async (next: AdminLocale) => {
      setLocaleState(next);
      try {
        window.localStorage.setItem(STORAGE_LOCALE_KEY, next);
      } catch {
        // ignore
      }
      await persistPrefs(next, simpleMode);
    },
    [persistPrefs, simpleMode]
  );

  const setSimpleMode = useCallback(
    async (next: boolean) => {
      setSimpleModeState(next);
      try {
        window.localStorage.setItem(STORAGE_SIMPLE_KEY, String(next));
      } catch {
        // ignore
      }
      await persistPrefs(locale, next);
    },
    [locale, persistPrefs]
  );

  const t = useCallback(
    (key: string, fallback?: string): string => {
      return MESSAGES[locale][key] ?? MESSAGES['en-US'][key] ?? fallback ?? key;
    },
    [locale]
  );

  const value = useMemo<AdminI18nContextValue>(
    () => ({
      locale,
      simpleMode,
      preferences,
      setLocale,
      setSimpleMode,
      refreshPreferences,
      t,
    }),
    [locale, simpleMode, preferences, setLocale, setSimpleMode, refreshPreferences, t]
  );

  return <AdminI18nContext.Provider value={value}>{children}</AdminI18nContext.Provider>;
};

export function useAdminI18n(): AdminI18nContextValue {
  return useContext(AdminI18nContext);
}
