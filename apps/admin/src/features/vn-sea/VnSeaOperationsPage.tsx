import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Globe2, MessageSquare, QrCode, RefreshCw, Truck } from 'lucide-react';
import type {
  AdminUiWidgetView,
  AdminVnSeaCatalogResponse,
  CarrierConfigView,
  CodReconciliationView,
  MarketplaceChannelView,
  VietQrConfigView,
  VnEinvoiceProviderConfigView,
  ZaloZnsConfigView,
} from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useAdminI18n, type AdminLocale } from '../i18n/AdminI18nContext';
import { useToast } from '../../components/ToastContext';
import { extractApiError, type FormattedApiError } from '../../lib/sdk';
import { formatMoney, parseMoneyToMinor } from '../../lib/money';
import {
  Badge,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  ResponsiveTable,
  StatusBadge,
} from '../../components/ui';

type ActiveTab = 'overview' | 'vietqr' | 'cod' | 'carriers' | 'zalo' | 'marketplace' | 'einvoice';

export const VnSeaOperationsPage: React.FC = () => {
  const { client, ensureStepUp } = useAuth();
  const { t, locale, refreshPreferences } = useAdminI18n();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<ActiveTab>('overview');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<FormattedApiError | null>(null);

  const [catalog, setCatalog] = useState<AdminVnSeaCatalogResponse | null>(null);
  const [vietqrCfg, setVietqrCfg] = useState<VietQrConfigView | null>(null);
  const [codRows, setCodRows] = useState<readonly CodReconciliationView[]>([]);
  const [carriers, setCarriers] = useState<readonly CarrierConfigView[]>([]);
  const [zaloCfg, setZaloCfg] = useState<ZaloZnsConfigView | null>(null);
  const [marketplaces, setMarketplaces] = useState<readonly MarketplaceChannelView[]>([]);
  const [vnEinvoiceCfg, setVnEinvoiceCfg] = useState<VnEinvoiceProviderConfigView | null>(null);
  const [widgets, setWidgets] = useState<readonly AdminUiWidgetView[]>([]);

  // Marketplace form
  const [mpChannel, setMpChannel] = useState<'shopee' | 'tiktok_shop' | 'lazada'>('shopee');
  const [mpShopId, setMpShopId] = useState('');
  const [mpPartnerId, setMpPartnerId] = useState('');
  const [mpBaseUrl, setMpBaseUrl] = useState('https://partner.shopeemobile.com');
  const [mpSecret, setMpSecret] = useState('');
  const [mpToken, setMpToken] = useState('');

  // VN E-Invoice provider form
  const [eiProvider, setEiProvider] = useState<'misa_meinvoice' | 'viettel_sinvoice' | 'vnpt_invoice'>('misa_meinvoice');
  const [eiTaxpayerType, setEiTaxpayerType] = useState<'enterprise_vat' | 'household_business'>('enterprise_vat');
  const [eiTaxCode, setEiTaxCode] = useState('');
  const [eiSeries, setEiSeries] = useState('1C25TAA');
  const [eiBaseUrl, setEiBaseUrl] = useState('https://api.meinvoice.vn');
  const [eiToken, setEiToken] = useState('');

  // Declarative UI Widget form
  const [wKey, setWKey] = useState('ghn-print-k80');
  const [wTitleEn, setWTitleEn] = useState('Print K80 Label');
  const [wTitleVi, setWTitleVi] = useState('In tem K80');
  const [wTarget, setWTarget] = useState('/api/v1/admin/shipping/shipments/{order_id}/label?format=k80');

  // Preferences form
  const [adminLocale, setAdminLocale] = useState<AdminLocale>('vi-VN');
  const [storefrontLocale, setStorefrontLocale] = useState<AdminLocale>('vi-VN');
  const [simpleMode, setSimpleMode] = useState(true);
  const [activePacks, setActivePacks] = useState<string[]>(['VN']);
  const [codThreshold, setCodThreshold] = useState('2');

  // VietQR form
  const [vqEnabled, setVqEnabled] = useState(true);
  const [vqBankBin, setVqBankBin] = useState('970422');
  const [vqBankShort, setVqBankShort] = useState('MB');
  const [vqAccountNumber, setVqAccountNumber] = useState('');
  const [vqAccountName, setVqAccountName] = useState('');
  const [vqMemoPrefix, setVqMemoPrefix] = useState('FQ');
  const [vqProvider, setVqProvider] = useState('sepay');
  const [vqSecret, setVqSecret] = useState('');

  // Carrier form
  const [carrierCode, setCarrierCode] = useState('ghn');
  const [carrierEnabled, setCarrierEnabled] = useState(true);
  const [carrierSandbox, setCarrierSandbox] = useState(true);
  const [carrierBaseUrl, setCarrierBaseUrl] = useState('https://dev-online-gateway.ghn.vn');
  const [carrierShopId, setCarrierShopId] = useState('');
  const [carrierToken, setCarrierToken] = useState('');

  // Zalo ZNS form
  const [zaloEnabled, setZaloEnabled] = useState(false);
  const [zaloOaId, setZaloOaId] = useState('');
  const [zaloToken, setZaloToken] = useState('');
  const [zaloOrderTemplate, setZaloOrderTemplate] = useState('');
  const [zaloTestPhone, setZaloTestPhone] = useState('');

  // Editable COD collected overrides + Marketplace SKU mapping form
  const [codCollectedInputs, setCodCollectedInputs] = useState<Record<string, string>>({});
  const [skuMapVariantId, setSkuMapVariantId] = useState('');
  const [skuMapExtItemId, setSkuMapExtItemId] = useState('');
  const [skuMapExtSku, setSkuMapExtSku] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cat, vq, cod, car, zns, mp, ei, wg] = await Promise.all([
        client.adminGetVnSeaCatalog(),
        client.adminGetVietQrConfig(),
        client.adminListCodReconciliations(50),
        client.adminListShippingCarriers(),
        client.adminGetZaloZnsConfig(),
        typeof client.adminListMarketplaceChannels === 'function'
          ? client.adminListMarketplaceChannels().catch(() => ({ items: [] as MarketplaceChannelView[] }))
          : Promise.resolve({ items: [] as MarketplaceChannelView[] }),
        typeof client.adminGetVnEinvoiceProvider === 'function'
          ? client.adminGetVnEinvoiceProvider().catch(() => ({ config: null as VnEinvoiceProviderConfigView | null }))
          : Promise.resolve({ config: null as VnEinvoiceProviderConfigView | null }),
        typeof client.adminListUiWidgets === 'function'
          ? client.adminListUiWidgets().catch(() => ({ items: [] as AdminUiWidgetView[] }))
          : Promise.resolve({ items: [] as AdminUiWidgetView[] }),
      ]);
      setCatalog(cat);
      setAdminLocale(cat.preferences.admin_locale);
      setStorefrontLocale(cat.preferences.storefront_default_locale);
      setSimpleMode(cat.preferences.simple_mode);
      setActivePacks([...cat.preferences.active_country_packs]);
      setCodThreshold(String(cat.preferences.cod_risk_return_threshold));

      setVietqrCfg(vq.config);
      if (vq.config) {
        setVqEnabled(vq.config.enabled);
        setVqBankBin(vq.config.bank_bin);
        setVqBankShort(vq.config.bank_short_name);
        setVqAccountNumber(vq.config.account_number);
        setVqAccountName(vq.config.account_name);
        setVqMemoPrefix(vq.config.memo_prefix);
        setVqProvider(vq.config.webhook_provider);
      }

      setCodRows(cod.items);
      setCarriers(car.items);
      setMarketplaces(mp.items);
      setVnEinvoiceCfg(ei.config);
      if (ei.config) {
        setEiProvider(ei.config.provider as 'misa_meinvoice' | 'viettel_sinvoice' | 'vnpt_invoice');
        setEiTaxpayerType(ei.config.taxpayer_type as 'enterprise_vat' | 'household_business');
        setEiTaxCode(ei.config.tax_code);
        setEiSeries(ei.config.invoice_series);
        setEiBaseUrl(ei.config.api_base_url);
      }
      setWidgets(wg.items);
      setZaloCfg(zns.config);
      if (zns.config) {
        setZaloEnabled(zns.config.enabled);
        setZaloOaId(zns.config.oa_id);
        const tmpl = (zns.config.templates?.order_confirmed as string | undefined) ?? '';
        setZaloOrderTemplate(tmpl);
      }
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const togglePack = (code: string) => {
    setActivePacks((prev) =>
      prev.includes(code)
        ? prev.length > 1
          ? prev.filter((c) => c !== code)
          : prev
        : [...prev, code]
    );
  };

  const onSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await client.adminUpsertUiPreferences({
        admin_locale: adminLocale,
        storefront_default_locale: storefrontLocale,
        simple_mode: simpleMode,
        active_country_packs: activePacks,
        cod_risk_return_threshold: Number.parseInt(codThreshold, 10) || 2,
      });
      await refreshPreferences();
      pushToast(
        locale === 'vi-VN'
          ? 'Đã lưu cài đặt ngôn ngữ & gói thị trường VN/ĐNA!'
          : 'Saved bilingual UI preferences & SEA country packs!',
        'success'
      );
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const onSaveVietQr = async (e: React.FormEvent) => {
    e.preventDefault();
    let stepUp: string | undefined;
    if (vqSecret.trim()) {
      const ok = await ensureStepUp('saving encrypted VietQR webhook secret');
      if (!ok) return;
      stepUp = 'true';
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await client.adminUpsertVietQrConfig(
        {
          enabled: vqEnabled,
          bank_bin: vqBankBin,
          bank_short_name: vqBankShort,
          account_number: vqAccountNumber.trim(),
          account_name: vqAccountName.trim(),
          memo_prefix: vqMemoPrefix.trim().toUpperCase(),
          webhook_provider: vqProvider,
          ...(vqSecret.trim() ? { webhook_secret: vqSecret.trim() } : {}),
        },
        stepUp
      );
      setVietqrCfg(updated);
      setVqSecret('');
      pushToast(
        locale === 'vi-VN' ? 'Đã lưu cấu hình VietQR thành công!' : 'VietQR bank configuration saved!',
        'success'
      );
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const onMarkCodReconciled = async (row: CodReconciliationView) => {
    setSaving(true);
    setError(null);
    try {
      const overrideStr = codCollectedInputs[row.id];
      const collectedMinor =
        overrideStr !== undefined && overrideStr.trim() !== ''
          ? parseMoneyToMinor(overrideStr, row.currency) ?? row.expected_cod_minor
          : row.expected_cod_minor;
      await client.adminReconcileCod(row.order_id, {
        carrier_code: row.carrier_code,
        tracking_code: row.tracking_code,
        collected_cod_minor: collectedMinor,
        shipping_fee_minor: row.shipping_fee_minor,
        status: 'reconciled',
        payout_reference: `PAYOUT-${row.order_number}`,
      });
      pushToast(
        locale === 'vi-VN'
          ? `Đã đối soát COD cho đơn ${row.order_number}`
          : `Reconciled COD for order ${row.order_number}`,
        'success'
      );
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const onSaveSkuMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skuMapVariantId.trim() || !skuMapExtItemId.trim() || !skuMapExtSku.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await client.adminUpsertMarketplaceSkuMapping({
        channel: mpChannel,
        variant_id: skuMapVariantId.trim(),
        external_item_id: skuMapExtItemId.trim(),
        external_sku: skuMapExtSku.trim(),
        sync_inventory: true,
      });
      setSkuMapExtItemId('');
      setSkuMapExtSku('');
      pushToast(
        locale === 'vi-VN' ? 'Đã lưu liên kết SKU sàn TMĐT.' : 'Marketplace SKU mapping saved.',
        'success'
      );
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const onSendTestZns = async () => {
    if (!zaloTestPhone.trim() || !zaloOrderTemplate.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await client.adminSendZaloZns({
        recipient_phone: zaloTestPhone.trim(),
        template_id: zaloOrderTemplate.trim(),
        template_data: { order_code: 'TEST-001', status: 'confirmed' },
      });
      pushToast(
        locale === 'vi-VN' ? 'Đã gửi tin nhắn Zalo ZNS thử nghiệm.' : 'Test Zalo ZNS dispatched.',
        'success'
      );
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const onSaveCarrier = async (e: React.FormEvent) => {
    e.preventDefault();
    let stepUp: string | undefined;
    if (carrierToken.trim()) {
      const ok = await ensureStepUp('saving encrypted shipping carrier API token');
      if (!ok) return;
      stepUp = 'true';
    }
    setSaving(true);
    setError(null);
    try {
      await client.adminUpsertShippingCarrier(
        carrierCode,
        {
          enabled: carrierEnabled,
          sandbox: carrierSandbox,
          api_base_url: carrierBaseUrl.trim(),
          ...(carrierShopId.trim() ? { shop_id: carrierShopId.trim() } : {}),
          ...(carrierToken.trim() ? { api_token: carrierToken.trim() } : {}),
        },
        stepUp
      );
      setCarrierToken('');
      pushToast(
        locale === 'vi-VN'
          ? `Đã lưu kết nối vận chuyển ${carrierCode.toUpperCase()}`
          : `Saved ${carrierCode.toUpperCase()} carrier configuration`,
        'success'
      );
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const onSaveMarketplace = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await ensureStepUp('saving encrypted marketplace channel credentials');
    if (!ok) return;
    setSaving(true);
    setError(null);
    try {
      await client.adminUpsertMarketplaceChannel(
        {
          channel: mpChannel,
          shop_id: mpShopId.trim(),
          partner_id: mpPartnerId.trim(),
          api_base_url: mpBaseUrl.trim(),
          api_secret: mpSecret.trim(),
          ...(mpToken.trim() ? { access_token: mpToken.trim() } : {}),
          enabled: true,
        },
        'true'
      );
      setMpSecret('');
      setMpToken('');
      pushToast(
        locale === 'vi-VN'
          ? `Đã kết nối sàn ${mpChannel.toUpperCase()}!`
          : `Connected ${mpChannel.toUpperCase()} channel!`,
        'success'
      );
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const onSaveVnEinvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await ensureStepUp('saving encrypted VN e-invoice provider credentials');
    if (!ok) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await client.adminUpsertVnEinvoiceProvider(
        {
          provider: eiProvider,
          taxpayer_type: eiTaxpayerType,
          tax_code: eiTaxCode.trim(),
          invoice_series: eiSeries.trim(),
          api_base_url: eiBaseUrl.trim(),
          api_token: eiToken.trim(),
          enabled: true,
        },
        'true'
      );
      setVnEinvoiceCfg(saved);
      setEiToken('');
      pushToast(
        locale === 'vi-VN'
          ? 'Đã lưu cấu hình nhà cung cấp hóa đơn điện tử VN!'
          : 'Saved VN e-invoice provider configuration!',
        'success'
      );
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const onSaveWidget = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await client.adminUpsertUiWidget({
        slot: 'order_detail_actions',
        widget_key: wKey.trim(),
        title_en: wTitleEn.trim(),
        title_vi: wTitleVi.trim(),
        action_type: 'print_label',
        action_target: wTarget.trim(),
        enabled: true,
      });
      pushToast(
        locale === 'vi-VN' ? 'Đã lưu Declarative UI Widget!' : 'Saved Declarative UI Widget!',
        'success'
      );
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const onSaveZalo = async (e: React.FormEvent) => {
    e.preventDefault();
    let stepUp: string | undefined;
    if (zaloToken.trim()) {
      const ok = await ensureStepUp('saving encrypted Zalo OA ZNS access token');
      if (!ok) return;
      stepUp = 'true';
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await client.adminUpsertZaloZnsConfig(
        {
          enabled: zaloEnabled,
          oa_id: zaloOaId.trim(),
          ...(zaloToken.trim() ? { access_token: zaloToken.trim() } : {}),
          templates: { order_confirmed: zaloOrderTemplate.trim() },
        },
        stepUp
      );
      setZaloCfg(updated);
      setZaloToken('');
      pushToast(
        locale === 'vi-VN' ? 'Đã lưu cấu hình Zalo OA / ZNS!' : 'Saved Zalo OA / ZNS configuration!',
        'success'
      );
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack-lg">
      <PageHeader
        title={t('vnsea.title')}
        subtitle={t('vnsea.subtitle')}
        actions={
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            <RefreshCw size={14} aria-hidden="true" />
            {locale === 'vi-VN' ? 'Tải lại' : 'Refresh'}
          </button>
        }
      />

      <ErrorBanner error={error} onRetry={() => void load()} />

      <div className="index-tabs" role="tablist">
        {(
          [
            ['overview', t('vnsea.tab.overview')],
            ['vietqr', t('vnsea.tab.vietqr')],
            ['cod', t('vnsea.tab.cod')],
            ['carriers', t('vnsea.tab.carriers')],
            ['zalo', t('vnsea.tab.zalo')],
            ['marketplace', t('vnsea.tab.marketplace')],
            ['einvoice', t('vnsea.tab.einvoice')],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`index-tab ${tab === key ? 'active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : (
        <>
          {tab === 'overview' && (
            <form className="card stack" onSubmit={onSavePreferences}>
              <div className="row" style={{ gap: 8 }}>
                <Globe2 size={18} aria-hidden="true" />
                <h2 style={{ fontSize: '1rem', fontWeight: 700 }}>{t('vnsea.tab.overview')}</h2>
              </div>

              <div className="grid-3">
                <div className="field">
                  <label htmlFor="pref-admin-locale">
                    {locale === 'vi-VN' ? 'Ngôn ngữ trang Quản trị (Admin)' : 'Admin Dashboard Language'}
                  </label>
                  <select
                    id="pref-admin-locale"
                    className="select"
                    value={adminLocale}
                    onChange={(e) => setAdminLocale(e.target.value as AdminLocale)}
                  >
                    <option value="vi-VN">Tiếng Việt (vi-VN)</option>
                    <option value="en-US">English (en-US)</option>
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="pref-sf-locale">
                    {locale === 'vi-VN' ? 'Ngôn ngữ mặc định Cửa hàng (Storefront)' : 'Storefront Default Language'}
                  </label>
                  <select
                    id="pref-sf-locale"
                    className="select"
                    value={storefrontLocale}
                    onChange={(e) => setStorefrontLocale(e.target.value as AdminLocale)}
                  >
                    <option value="vi-VN">Tiếng Việt (vi-VN)</option>
                    <option value="en-US">English (en-US)</option>
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="pref-cod-thr">
                    {locale === 'vi-VN' ? 'Ngưỡng cảnh báo bom hàng COD (số đơn hủy/hoàn)' : 'COD Risk Threshold (Cancelled/Returned Orders)'}
                  </label>
                  <input
                    id="pref-cod-thr"
                    type="number"
                    min={1}
                    max={20}
                    className="input"
                    value={codThreshold}
                    onChange={(e) => setCodThreshold(e.target.value)}
                  />
                </div>
              </div>

              <label className="row" style={{ gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={simpleMode}
                  onChange={(e) => setSimpleMode(e.target.checked)}
                />
                <span>
                  {locale === 'vi-VN'
                    ? 'Bật Chế độ Đơn giản (Ẩn các mục kỹ thuật phức tạp để chủ shop phổ thông thao tác nhanh, gọn)'
                    : 'Enable Simple Merchant Mode (Hide advanced enterprise modules for streamlined everyday operations)'}
                </span>
              </label>

              <div className="stack-sm">
                <div style={{ fontWeight: 650, fontSize: '0.88rem' }}>
                  {locale === 'vi-VN'
                    ? 'Gói Thị trường Việt Nam & Đông Nam Á (Country Packs)'
                    : 'Vietnam & Southeast Asia Country Packs'}
                </div>
                <div className="grid-3">
                  {(catalog?.country_packs ?? []).map((pack) => {
                    const checked = activePacks.includes(pack.country_code);
                    return (
                      <label
                        key={pack.country_code}
                        className="card"
                        style={{
                          padding: 12,
                          cursor: 'pointer',
                          borderColor: checked ? 'var(--brand-accent)' : undefined,
                        }}
                      >
                        <div className="row-between">
                          <strong>
                            {locale === 'vi-VN' ? pack.name_vi : pack.name_en} ({pack.country_code})
                          </strong>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePack(pack.country_code)}
                          />
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 6 }}>
                          {pack.default_currency} &bull; {pack.standard_tax_label}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                          {pack.payment_methods.join(', ')}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {t('vnsea.saveBtn')}
                </button>
                <div className="row" style={{ gap: 8 }}>
                  <input
                    className="input mono"
                    style={{ width: 180 }}
                    placeholder="84901234567"
                    value={zaloTestPhone}
                    onChange={(e) => setZaloTestPhone(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={saving || !zaloTestPhone.trim() || !zaloOrderTemplate.trim()}
                    onClick={() => void onSendTestZns()}
                  >
                    {locale === 'vi-VN' ? 'Gửi ZNS thử nghiệm' : 'Send Test ZNS'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {tab === 'vietqr' && (
            <form className="card stack" onSubmit={onSaveVietQr}>
              <div className="row-between">
                <div className="row" style={{ gap: 8 }}>
                  <QrCode size={18} aria-hidden="true" />
                  <h2 style={{ fontSize: '1rem', fontWeight: 700 }}>{t('vnsea.tab.vietqr')}</h2>
                </div>
                {vietqrCfg?.has_webhook_secret && (
                  <Badge variant="success" dot>
                    Webhook Secret: {vietqrCfg.secret_hint}
                  </Badge>
                )}
              </div>

              <label className="row" style={{ gap: 8 }}>
                <input
                  type="checkbox"
                  checked={vqEnabled}
                  onChange={(e) => setVqEnabled(e.target.checked)}
                />
                <span>
                  {locale === 'vi-VN'
                    ? 'Kích hoạt thanh toán VietQR tự động gạch nợ (0% phí cổng)'
                    : 'Enable VietQR dynamic bank transfer with webhook auto-reconciliation'}
                </span>
              </label>

              <div className="grid-3">
                <div className="field">
                  <label htmlFor="vq-bank">{locale === 'vi-VN' ? 'Ngân hàng (NAPAS)' : 'Bank (NAPAS BIN)'}</label>
                  <select
                    id="vq-bank"
                    className="select"
                    value={vqBankBin}
                    onChange={(e) => {
                      const bin = e.target.value;
                      setVqBankBin(bin);
                      const found = catalog?.vn_banks.find((b) => b.bin === bin);
                      if (found) setVqBankShort(found.short_name);
                    }}
                  >
                    {(catalog?.vn_banks ?? []).map((b) => (
                      <option key={b.bin} value={b.bin}>
                        {b.short_name} ({b.full_name}, BIN {b.bin})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="vq-acct">{locale === 'vi-VN' ? 'Số tài khoản ngân hàng' : 'Bank Account Number'} *</label>
                  <input
                    id="vq-acct"
                    className="input mono"
                    required
                    placeholder="0123456789"
                    value={vqAccountNumber}
                    onChange={(e) => setVqAccountNumber(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="vq-name">{locale === 'vi-VN' ? 'Tên chủ tài khoản (Không dấu)' : 'Account Holder Name'} *</label>
                  <input
                    id="vq-name"
                    className="input"
                    required
                    placeholder="CONG TY TNHH FERQORA"
                    value={vqAccountName}
                    onChange={(e) => setVqAccountName(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid-3">
                <div className="field">
                  <label htmlFor="vq-prefix">{locale === 'vi-VN' ? 'Tiền tố nội dung chuyển khoản' : 'Transfer Memo Prefix'}</label>
                  <input
                    id="vq-prefix"
                    className="input mono"
                    value={vqMemoPrefix}
                    onChange={(e) => setVqMemoPrefix(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="vq-provider">{locale === 'vi-VN' ? 'Đối tác báo biến động số dư' : 'Webhook Provider'}</label>
                  <select
                    id="vq-provider"
                    className="select"
                    value={vqProvider}
                    onChange={(e) => setVqProvider(e.target.value)}
                  >
                    <option value="sepay">SePay</option>
                    <option value="casso">Casso</option>
                    <option value="payos">PayOS</option>
                    <option value="custom_hmac">Custom Webhook Secret</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="vq-secret">{locale === 'vi-VN' ? 'Webhook API Key / Secret (mã hóa FQMF2)' : 'Webhook Secret (FQMF2 Encrypted)'}</label>
                  <input
                    id="vq-secret"
                    type="password"
                    className="input"
                    placeholder={vietqrCfg?.has_webhook_secret ? 'Leave blank to keep existing' : 'Enter webhook secret'}
                    value={vqSecret}
                    onChange={(e) => setVqSecret(e.target.value)}
                  />
                </div>
              </div>

              <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {t('vnsea.saveBtn')}
                </button>
                <div className="row" style={{ gap: 8 }}>
                  <input
                    className="input mono"
                    style={{ width: 180 }}
                    placeholder="84901234567"
                    value={zaloTestPhone}
                    onChange={(e) => setZaloTestPhone(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={saving || !zaloTestPhone.trim() || !zaloOrderTemplate.trim()}
                    onClick={() => void onSendTestZns()}
                  >
                    {locale === 'vi-VN' ? 'Gửi ZNS thử nghiệm' : 'Send Test ZNS'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {tab === 'cod' && (
            <div className="card card-flush">
              <ResponsiveTable
                rows={codRows}
                rowKey={(r) => r.id}
                emptyTitle={locale === 'vi-VN' ? 'Chưa có đơn COD chờ đối soát' : 'No COD reconciliations yet'}
                emptyDescription={
                  locale === 'vi-VN'
                    ? 'Các đơn hàng thanh toán COD sẽ tự động xuất hiện tại đây để bạn theo dõi đối soát tiền thu hộ.'
                    : 'Orders placed with Cash on Delivery automatically appear here for payout reconciliation.'
                }
                columns={[
                  {
                    key: 'order',
                    header: locale === 'vi-VN' ? 'Đơn hàng' : 'Order',
                    render: (r) => (
                      <div>
                        <strong className="mono">{r.order_number}</strong>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{r.customer_email}</div>
                      </div>
                    ),
                  },
                  {
                    key: 'carrier',
                    header: locale === 'vi-VN' ? 'Vận chuyển' : 'Carrier',
                    render: (r) => <Badge variant="neutral">{r.carrier_code.toUpperCase()}</Badge>,
                  },
                  {
                    key: 'expected',
                    header: locale === 'vi-VN' ? 'COD cần thu' : 'Expected COD',
                    align: 'right',
                    render: (r) => <span className="mono">{formatMoney(r.expected_cod_minor, r.currency)}</span>,
                  },
                  {
                    key: 'collected',
                    header: locale === 'vi-VN' ? 'Thực thu (sửa nếu chênh lệch)' : 'Collected COD',
                    align: 'right',
                    render: (r) =>
                      r.status === 'reconciled' ? (
                        <span className="mono">{formatMoney(r.collected_cod_minor, r.currency)}</span>
                      ) : (
                        <input
                          className="input mono"
                          style={{ width: 110, textAlign: 'right' }}
                          aria-label={`Collected COD for ${r.order_number}`}
                          value={
                            codCollectedInputs[r.id] ??
                            (r.currency === 'VND' || r.currency === 'JPY'
                              ? String(r.expected_cod_minor)
                              : (r.expected_cod_minor / 100).toFixed(2))
                          }
                          onChange={(e) =>
                            setCodCollectedInputs((prev) => ({ ...prev, [r.id]: e.target.value }))
                          }
                        />
                      ),
                  },
                  {
                    key: 'net',
                    header: locale === 'vi-VN' ? 'Thực nhận' : 'Net Payout',
                    align: 'right',
                    render: (r) => <strong className="mono">{formatMoney(r.net_payout_minor, r.currency)}</strong>,
                  },
                  {
                    key: 'status',
                    header: locale === 'vi-VN' ? 'Trạng thái' : 'Status',
                    render: (r) => <StatusBadge status={r.status} />,
                  },
                  {
                    key: 'action',
                    header: locale === 'vi-VN' ? 'Đối soát' : 'Action',
                    align: 'right',
                    render: (r) =>
                      r.status === 'reconciled' ? (
                        <Badge variant="success" dot>
                          {r.payout_reference || 'OK'}
                        </Badge>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={saving}
                          onClick={() => void onMarkCodReconciled(r)}
                        >
                          <CheckCircle2 size={14} aria-hidden="true" />
                          {t('vnsea.reconcileBtn')}
                        </button>
                      ),
                  },
                ]}
              />
            </div>
          )}

          {tab === 'carriers' && (
            <div className="stack">
              <form className="card stack" onSubmit={onSaveCarrier}>
                <div className="row" style={{ gap: 8 }}>
                  <Truck size={18} aria-hidden="true" />
                  <h2 style={{ fontSize: '1rem', fontWeight: 700 }}>{t('vnsea.tab.carriers')}</h2>
                </div>
                <div className="grid-3">
                  <div className="field">
                    <label htmlFor="car-code">{locale === 'vi-VN' ? 'Đơn vị vận chuyển' : 'Carrier'}</label>
                    <select
                      id="car-code"
                      className="select"
                      value={carrierCode}
                      onChange={(e) => {
                        const c = e.target.value;
                        setCarrierCode(c);
                        const CARRIER_URLS: Record<string, { prod: string; sandbox: string }> = {
                          ghn: {
                            prod: 'https://online-gateway.ghn.vn',
                            sandbox: 'https://dev-online-gateway.ghn.vn',
                          },
                          ghtk: {
                            prod: 'https://services.giaohangtietkiem.vn',
                            sandbox: 'https://services-staging.ghtklab.com',
                          },
                          viettel_post: {
                            prod: 'https://partner.viettelpost.vn',
                            sandbox: 'https://partnerdev.viettelpost.vn',
                          },
                          jt_express: {
                            prod: 'https://ylopenapi.jtexpress.vn',
                            sandbox: 'https://demoopenapi.jtexpress.vn',
                          },
                          ahamove: {
                            prod: 'https://api.ahamove.com',
                            sandbox: 'https://apistg.ahamove.com',
                          },
                          ninja_van: {
                            prod: 'https://api.ninjavan.co',
                            sandbox: 'https://api-sandbox.ninjavan.co',
                          },
                          lalamove: {
                            prod: 'https://rest.lalamove.com',
                            sandbox: 'https://rest.sandbox.lalamove.com',
                          },
                        };
                        const preset = CARRIER_URLS[c];
                        setCarrierBaseUrl(preset ? (carrierSandbox ? preset.sandbox : preset.prod) : '');
                      }}
                    >
                      <option value="ghn">GHN (Giao Hàng Nhanh)</option>
                      <option value="ghtk">GHTK (Giao Hàng Tiết Kiệm)</option>
                      <option value="viettel_post">Viettel Post</option>
                      <option value="jt_express">J&T Express</option>
                      <option value="ahamove">Ahamove</option>
                      <option value="ninja_van">Ninja Van (SEA)</option>
                      <option value="lalamove">Lalamove (SEA)</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="car-url">API Base URL</label>
                    <input
                      id="car-url"
                      className="input mono"
                      value={carrierBaseUrl}
                      onChange={(e) => setCarrierBaseUrl(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="car-shop">Shop ID (GHN)</label>
                    <input
                      id="car-shop"
                      className="input mono"
                      placeholder="123456"
                      value={carrierShopId}
                      onChange={(e) => setCarrierShopId(e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid-3">
                  <div className="field">
                    <label htmlFor="car-tok">API Token (FQMF2 Encrypted)</label>
                    <input
                      id="car-tok"
                      type="password"
                      className="input"
                      placeholder="Enter carrier token"
                      value={carrierToken}
                      onChange={(e) => setCarrierToken(e.target.value)}
                    />
                  </div>
                  <label className="row" style={{ gap: 8, alignSelf: 'end', paddingBottom: 8 }}>
                    <input
                      type="checkbox"
                      checked={carrierEnabled}
                      onChange={(e) => setCarrierEnabled(e.target.checked)}
                    />
                    <span>{locale === 'vi-VN' ? 'Đang bật' : 'Enabled'}</span>
                  </label>
                  <label className="row" style={{ gap: 8, alignSelf: 'end', paddingBottom: 8 }}>
                    <input
                      type="checkbox"
                      checked={carrierSandbox}
                      onChange={(e) => setCarrierSandbox(e.target.checked)}
                    />
                    <span>Sandbox Mode</span>
                  </label>
                </div>
                <div>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {t('vnsea.saveBtn')}
                  </button>
                </div>
              </form>

              <form className="card stack" onSubmit={onSaveSkuMapping}>
                <h2 style={{ fontSize: '0.96rem', fontWeight: 700 }}>
                  {locale === 'vi-VN' ? 'Liên kết SKU Sàn TMĐT' : 'Marketplace SKU Mapping'}
                </h2>
                <div className="grid-3">
                  <div className="field">
                    <label>FERQORA Variant UUID *</label>
                    <input
                      className="input mono"
                      required
                      value={skuMapVariantId}
                      onChange={(e) => setSkuMapVariantId(e.target.value)}
                      placeholder="variant UUID"
                    />
                  </div>
                  <div className="field">
                    <label>External Item ID *</label>
                    <input
                      className="input mono"
                      required
                      value={skuMapExtItemId}
                      onChange={(e) => setSkuMapExtItemId(e.target.value)}
                      placeholder="Shopee/TikTok item_id"
                    />
                  </div>
                  <div className="field">
                    <label>External SKU *</label>
                    <input
                      className="input mono"
                      required
                      value={skuMapExtSku}
                      onChange={(e) => setSkuMapExtSku(e.target.value)}
                      placeholder="SHOP-SKU-01"
                    />
                  </div>
                </div>
                <div>
                  <button type="submit" className="btn btn-secondary btn-sm" disabled={saving}>
                    {locale === 'vi-VN' ? 'Lưu liên kết SKU' : 'Save SKU Mapping'}
                  </button>
                </div>
              </form>

              {carriers.length > 0 && (
                <div className="card card-flush">
                  <ResponsiveTable
                    rows={carriers}
                    rowKey={(c) => c.carrier_code}
                    columns={[
                      { key: 'code', header: 'Carrier', render: (c) => <strong>{c.carrier_code.toUpperCase()}</strong> },
                      { key: 'url', header: 'Endpoint', render: (c) => <span className="mono">{c.api_base_url}</span> },
                      { key: 'shop', header: 'Shop ID', render: (c) => <span className="mono">{c.shop_id || '-'}</span> },
                      { key: 'tok', header: 'Token', render: (c) => <span>{c.has_token ? c.token_hint : 'Not set'}</span> },
                      { key: 'en', header: 'Status', render: (c) => <StatusBadge status={c.enabled ? 'active' : 'disabled'} /> },
                    ]}
                  />
                </div>
              )}
            </div>
          )}

          {tab === 'zalo' && (
            <form className="card stack" onSubmit={onSaveZalo}>
              <div className="row-between">
                <div className="row" style={{ gap: 8 }}>
                  <MessageSquare size={18} aria-hidden="true" />
                  <h2 style={{ fontSize: '1rem', fontWeight: 700 }}>{t('vnsea.tab.zalo')}</h2>
                </div>
                {zaloCfg?.has_access_token && (
                  <Badge variant="success" dot>
                    Token: {zaloCfg.token_hint}
                  </Badge>
                )}
              </div>
              <label className="row" style={{ gap: 8 }}>
                <input
                  type="checkbox"
                  checked={zaloEnabled}
                  onChange={(e) => setZaloEnabled(e.target.checked)}
                />
                <span>
                  {locale === 'vi-VN'
                    ? 'Kích hoạt gửi thông báo đơn hàng qua Zalo ZNS'
                    : 'Enable Zalo ZNS transactional order notifications'}
                </span>
              </label>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="zalo-oa">Zalo OA ID *</label>
                  <input
                    id="zalo-oa"
                    className="input mono"
                    required
                    placeholder="2839401928374"
                    value={zaloOaId}
                    onChange={(e) => setZaloOaId(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="zalo-tmpl">{locale === 'vi-VN' ? 'Template ID xác nhận đơn' : 'Order Confirmed Template ID'}</label>
                  <input
                    id="zalo-tmpl"
                    className="input mono"
                    placeholder="241501"
                    value={zaloOrderTemplate}
                    onChange={(e) => setZaloOrderTemplate(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="zalo-tok">OA Access Token (FQMF2 Encrypted)</label>
                  <input
                    id="zalo-tok"
                    type="password"
                    className="input"
                    placeholder="Enter OA access token"
                    value={zaloToken}
                    onChange={(e) => setZaloToken(e.target.value)}
                  />
                </div>
              </div>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {t('vnsea.saveBtn')}
                </button>
                <div className="row" style={{ gap: 8 }}>
                  <input
                    className="input mono"
                    style={{ width: 180 }}
                    placeholder="84901234567"
                    value={zaloTestPhone}
                    onChange={(e) => setZaloTestPhone(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={saving || !zaloTestPhone.trim() || !zaloOrderTemplate.trim()}
                    onClick={() => void onSendTestZns()}
                  >
                    {locale === 'vi-VN' ? 'Gửi ZNS thử nghiệm' : 'Send Test ZNS'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {tab === 'marketplace' && (
            <div className="stack-lg">
              <form className="card stack" onSubmit={onSaveMarketplace}>
                <h2 style={{ fontSize: '1rem', fontWeight: 700 }}>{t('vnsea.tab.marketplace')}</h2>
                <div className="grid-3">
                  <div className="field">
                    <label>{locale === 'vi-VN' ? 'Sàn TMĐT' : 'Marketplace'}</label>
                    <select
                      className="select"
                      value={mpChannel}
                      onChange={(e) =>
                        setMpChannel(e.target.value as 'shopee' | 'tiktok_shop' | 'lazada')
                      }
                    >
                      <option value="shopee">Shopee Open Platform v2</option>
                      <option value="tiktok_shop">TikTok Shop Open API v2</option>
                      <option value="lazada">Lazada Open Platform</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Shop ID *</label>
                    <input className="input mono" required value={mpShopId} onChange={(e) => setMpShopId(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Partner / App Key *</label>
                    <input className="input mono" required value={mpPartnerId} onChange={(e) => setMpPartnerId(e.target.value)} />
                  </div>
                </div>
                <div className="grid-3">
                  <div className="field">
                    <label>API Base URL *</label>
                    <input className="input mono" required value={mpBaseUrl} onChange={(e) => setMpBaseUrl(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Partner Secret (FQMF2 Encrypted) *</label>
                    <input type="password" className="input" required value={mpSecret} onChange={(e) => setMpSecret(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Access Token</label>
                    <input type="password" className="input" value={mpToken} onChange={(e) => setMpToken(e.target.value)} />
                  </div>
                </div>
                <div>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {t('vnsea.saveBtn')}
                  </button>
                </div>
              </form>

              <form className="card stack" onSubmit={onSaveSkuMapping}>
                <h2 style={{ fontSize: '0.96rem', fontWeight: 700 }}>
                  {locale === 'vi-VN' ? 'Liên kết SKU Sàn TMĐT' : 'Marketplace SKU Mapping'}
                </h2>
                <div className="grid-3">
                  <div className="field">
                    <label>FERQORA Variant UUID *</label>
                    <input
                      className="input mono"
                      required
                      value={skuMapVariantId}
                      onChange={(e) => setSkuMapVariantId(e.target.value)}
                      placeholder="variant UUID"
                    />
                  </div>
                  <div className="field">
                    <label>External Item ID *</label>
                    <input
                      className="input mono"
                      required
                      value={skuMapExtItemId}
                      onChange={(e) => setSkuMapExtItemId(e.target.value)}
                      placeholder="Shopee/TikTok item_id"
                    />
                  </div>
                  <div className="field">
                    <label>External SKU *</label>
                    <input
                      className="input mono"
                      required
                      value={skuMapExtSku}
                      onChange={(e) => setSkuMapExtSku(e.target.value)}
                      placeholder="SHOP-SKU-01"
                    />
                  </div>
                </div>
                <div>
                  <button type="submit" className="btn btn-secondary btn-sm" disabled={saving}>
                    {locale === 'vi-VN' ? 'Lưu liên kết SKU' : 'Save SKU Mapping'}
                  </button>
                </div>
              </form>

              {marketplaces.length > 0 && (
                <div className="card stack">
                  <ResponsiveTable
                    rows={marketplaces}
                    rowKey={(m) => m.id}
                    columns={[
                      { key: 'ch', header: locale === 'vi-VN' ? 'Kênh' : 'Channel', render: (m) => <strong>{m.channel}</strong> },
                      { key: 'shop', header: 'Shop ID', render: (m) => <span className="mono">{m.shop_id}</span> },
                      { key: 'url', header: 'Endpoint', render: (m) => <span className="mono">{m.api_base_url}</span> },
                      { key: 'sec', header: 'Secret', render: (m) => <span>{m.secret_hint}</span> },
                      {
                        key: 'act',
                        header: locale === 'vi-VN' ? 'Đồng bộ tồn kho' : 'Stock Sync',
                        render: (m) => (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={async () => {
                              try {
                                const r = await client.adminPushMarketplaceInventory(m.channel);
                                pushToast(
                                  locale === 'vi-VN'
                                    ? `Đã đẩy tồn kho ${r.pushed_skus} SKU lên ${m.channel}`
                                    : `Pushed ${r.pushed_skus} SKUs to ${m.channel}`,
                                  'success'
                                );
                              } catch (err) {
                                setError(extractApiError(err));
                              }
                            }}
                          >
                            {locale === 'vi-VN' ? 'Đẩy tồn kho ngay' : 'Push Stock Now'}
                          </button>
                        ),
                      },
                    ]}
                  />
                </div>
              )}
            </div>
          )}

          {tab === 'einvoice' && (
            <div className="stack-lg">
              <form className="card stack" onSubmit={onSaveVnEinvoice}>
                <div className="row-between">
                  <h2 style={{ fontSize: '1rem', fontWeight: 700 }}>
                    {locale === 'vi-VN'
                      ? 'Hóa đơn điện tử Nghị định 70/2025 (MISA / Viettel / VNPT)'
                      : 'Vietnam Decree 70/2025 E-Invoice Provider (MISA / Viettel / VNPT)'}
                  </h2>
                  {vnEinvoiceCfg && (
                    <Badge variant="success" dot>
                      {vnEinvoiceCfg.provider} ({vnEinvoiceCfg.taxpayer_type})
                    </Badge>
                  )}
                </div>
                <div className="grid-3">
                  <div className="field">
                    <label>{locale === 'vi-VN' ? 'Nhà cung cấp' : 'Provider'}</label>
                    <select
                      className="select"
                      value={eiProvider}
                      onChange={(e) =>
                        setEiProvider(e.target.value as 'misa_meinvoice' | 'viettel_sinvoice' | 'vnpt_invoice')
                      }
                    >
                      <option value="misa_meinvoice">MISA meInvoice</option>
                      <option value="viettel_sinvoice">Viettel S-Invoice</option>
                      <option value="vnpt_invoice">VNPT Invoice</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>{locale === 'vi-VN' ? 'Loại hình thuế' : 'Taxpayer Type'}</label>
                    <select
                      className="select"
                      value={eiTaxpayerType}
                      onChange={(e) =>
                        setEiTaxpayerType(e.target.value as 'enterprise_vat' | 'household_business')
                      }
                    >
                      <option value="enterprise_vat">
                        {locale === 'vi-VN' ? 'Doanh nghiệp (VAT 8% / 10%)' : 'Enterprise (VAT 8% / 10%)'}
                      </option>
                      <option value="household_business">
                        {locale === 'vi-VN' ? 'Hộ kinh doanh cá thể' : 'Household Business (HKD)'}
                      </option>
                    </select>
                  </div>
                  <div className="field">
                    <label>{locale === 'vi-VN' ? 'Mã số thuế *' : 'Tax Code (MST) *'}</label>
                    <input className="input mono" required value={eiTaxCode} onChange={(e) => setEiTaxCode(e.target.value)} />
                  </div>
                </div>
                <div className="grid-3">
                  <div className="field">
                    <label>{locale === 'vi-VN' ? 'Ký hiệu hóa đơn' : 'Invoice Series'}</label>
                    <input className="input mono" required value={eiSeries} onChange={(e) => setEiSeries(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>API Base URL *</label>
                    <input className="input mono" required value={eiBaseUrl} onChange={(e) => setEiBaseUrl(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>API Token (FQMF2 Encrypted) *</label>
                    <input type="password" className="input" required value={eiToken} onChange={(e) => setEiToken(e.target.value)} />
                  </div>
                </div>
                <div>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {t('vnsea.saveBtn')}
                  </button>
                </div>
              </form>

              <form className="card stack" onSubmit={onSaveSkuMapping}>
                <h2 style={{ fontSize: '0.96rem', fontWeight: 700 }}>
                  {locale === 'vi-VN' ? 'Liên kết SKU Sàn TMĐT' : 'Marketplace SKU Mapping'}
                </h2>
                <div className="grid-3">
                  <div className="field">
                    <label>FERQORA Variant UUID *</label>
                    <input
                      className="input mono"
                      required
                      value={skuMapVariantId}
                      onChange={(e) => setSkuMapVariantId(e.target.value)}
                      placeholder="variant UUID"
                    />
                  </div>
                  <div className="field">
                    <label>External Item ID *</label>
                    <input
                      className="input mono"
                      required
                      value={skuMapExtItemId}
                      onChange={(e) => setSkuMapExtItemId(e.target.value)}
                      placeholder="Shopee/TikTok item_id"
                    />
                  </div>
                  <div className="field">
                    <label>External SKU *</label>
                    <input
                      className="input mono"
                      required
                      value={skuMapExtSku}
                      onChange={(e) => setSkuMapExtSku(e.target.value)}
                      placeholder="SHOP-SKU-01"
                    />
                  </div>
                </div>
                <div>
                  <button type="submit" className="btn btn-secondary btn-sm" disabled={saving}>
                    {locale === 'vi-VN' ? 'Lưu liên kết SKU' : 'Save SKU Mapping'}
                  </button>
                </div>
              </form>

              <form className="card stack" onSubmit={onSaveWidget}>
                <h2 style={{ fontSize: '1rem', fontWeight: 700 }}>
                  {locale === 'vi-VN'
                    ? 'Admin UI Extension Widgets (Nút nghiệp vụ gắn vào Chi tiết Đơn hàng)'
                    : 'Declarative Admin UI Widgets (Order Detail Action Slot)'}
                </h2>
                <div className="grid-3">
                  <div className="field">
                    <label>Widget Key</label>
                    <input className="input mono" required value={wKey} onChange={(e) => setWKey(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Title (EN)</label>
                    <input className="input" required value={wTitleEn} onChange={(e) => setWTitleEn(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Tiêu đề (VI)</label>
                    <input className="input" required value={wTitleVi} onChange={(e) => setWTitleVi(e.target.value)} />
                  </div>
                </div>
                <div className="field">
                  <label>Action Target URL / Endpoint</label>
                  <input className="input mono" required value={wTarget} onChange={(e) => setWTarget(e.target.value)} />
                </div>
                <div>
                  <button type="submit" className="btn btn-secondary" disabled={saving}>
                    {locale === 'vi-VN' ? 'Lưu Widget' : 'Save Widget'}
                  </button>
                </div>
                {widgets.length > 0 && (
                  <div className="stack-sm">
                    {widgets.map((w) => (
                      <div key={w.id} className="row-between">
                        <span>
                          <strong>{locale === 'vi-VN' ? w.title_vi : w.title_en}</strong>{' '}
                          <code className="mono">({w.widget_key})</code>
                        </span>
                        <Badge variant="neutral">{w.slot}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </form>
            </div>
          )}
        </>
      )}
    </div>
  );
};
