import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  CreditCard,
  Gift,
  Heart,
  LogOut,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  User,
  XCircle,
} from 'lucide-react';
import type {
  CustomerStoreCreditView,
  Order,
  StorefrontGiftCardBalanceView,
} from '@ferqora/sdk';
import { useCustomerAuth } from '../features/customer/CustomerAuthContext';
import { useCart } from '../features/cart/CartContext';
import { useI18n } from '../features/i18n/I18nContext';
import { useStorefront } from '../features/theme/ThemeContext';
import { EmptyState, StatusBadge } from '../components/States';
import { formatMoney } from '../lib/money';
import { formatStorefrontError } from '../lib/sdk';
import { applySeoMetadata } from '../lib/seo';

type AccountTab = 'profile' | 'orders' | 'addresses' | 'wishlist' | 'wallet' | 'privacy';

export default function AccountPage(): React.JSX.Element {
  const { tab: tabParam } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const { client, theme } = useStorefront();
  const { locale, localizePath } = useI18n();
  const isVi = locale.startsWith('vi');
  const {
    customer,
    token,
    loading,
    addresses,
    wishlist,
    logout,
    refreshProfile,
    refreshAddresses,
    toggleWishlist,
  } = useCustomerAuth();
  const { addItem } = useCart();

  const activeTab: AccountTab = (
    ['profile', 'orders', 'addresses', 'wishlist', 'wallet', 'privacy'].includes(tabParam ?? '')
      ? tabParam
      : 'orders'
  ) as AccountTab;

  const [orders, setOrders] = useState<readonly Order[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<
    | (Order & {
        readonly shipments?: readonly {
          readonly id: string;
          readonly carrier: string;
          readonly tracking_number: string;
          readonly status: string;
          readonly tracking_url?: string | null;
        }[];
      })
    | null
  >(null);
  const [creditView, setCreditView] = useState<CustomerStoreCreditView | null>(null);
  const [loadingTab, setLoadingTab] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Profile form
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Address form
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrRecipient, setAddrRecipient] = useState('');
  const [addrLine1, setAddrLine1] = useState('');
  const [addrCity, setAddrCity] = useState('');
  const [addrRegion, setAddrRegion] = useState('');
  const [addrPostal, setAddrPostal] = useState('');
  const [addrCountry, setAddrCountry] = useState(isVi ? 'VN' : 'US');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrDefaultShip, setAddrDefaultShip] = useState(true);

  // Gift card lookup
  const [giftCode, setGiftCode] = useState('');
  const [giftResult, setGiftResult] = useState<StorefrontGiftCardBalanceView | null>(null);

  // Privacy consent
  const [marketingConsent, setMarketingConsent] = useState(false);

  useEffect(() => {
    applySeoMetadata({
      title: `${isVi ? 'Tài khoản của tôi' : 'My Account'} | ${theme.brandName}`,
      description: isVi ? 'Cổng thông tin khách hàng' : 'Customer account portal',
      canonicalPath: '/account',
    });
  }, [isVi, theme.brandName]);

  useEffect(() => {
    if (!loading && !customer) {
      navigate(localizePath('/login?redirect=/account'), { replace: true });
    }
  }, [customer, loading, localizePath, navigate]);

  useEffect(() => {
    if (customer) {
      setFirstName(customer.first_name ?? '');
      setLastName(customer.last_name ?? '');
      setPhone(customer.phone ?? '');
      setAddrRecipient(`${customer.first_name ?? ''} ${customer.last_name ?? ''}`.trim());
    }
  }, [customer]);

  const loadAccountData = useCallback(async () => {
    if (!token) return;
    setLoadingTab(true);
    setError(null);
    try {
      const [ordRes, credRes] = await Promise.all([
        client.storefrontListMyOrders(token),
        client.storefrontGetMyStoreCredit(token).catch(() => null),
      ]);
      setOrders(ordRes.items);
      if (credRes) setCreditView(credRes);
    } catch (err) {
      setError(formatStorefrontError(err).message);
    } finally {
      setLoadingTab(false);
    }
  }, [client, token]);

  useEffect(() => {
    if (token && customer) {
      void loadAccountData();
    }
  }, [customer, loadAccountData, token]);

  if (loading || !customer || !token) {
    return (
      <div className="sf-card" aria-busy="true">
        <div className="sf-skeleton" style={{ height: 28, width: 240, marginBottom: 14 }} />
        <div className="sf-skeleton" style={{ height: 140, width: '100%' }} />
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await client.storefrontUpdateCustomerMe(token, {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        phone: phone.trim(),
        locale,
      });
      await refreshProfile();
      setNotice(isVi ? 'Đã cập nhật hồ sơ thành công.' : 'Profile updated successfully.');
    } catch (err) {
      setError(formatStorefrontError(err).message);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await client.storefrontChangeCustomerPassword(token, {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setNotice(isVi ? 'Đã đổi mật khẩu thành công.' : 'Password updated successfully.');
    } catch (err) {
      setError(formatStorefrontError(err).message);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await client.storefrontCreateMyAddress(token, {
        label: addrLabel.trim() || 'Address',
        recipient_name: addrRecipient.trim(),
        line1: addrLine1.trim(),
        city: addrCity.trim(),
        region_code: addrRegion.trim() || undefined,
        postal_code: addrPostal.trim(),
        country_code: addrCountry.trim().toUpperCase(),
        phone: addrPhone.trim() || undefined,
        is_default_shipping: addrDefaultShip,
        is_default_billing: addrDefaultShip,
      });
      setAddrLine1('');
      setAddrCity('');
      setAddrPostal('');
      await refreshAddresses();
      setNotice(isVi ? 'Đã thêm địa chỉ mới.' : 'Address saved to your address book.');
    } catch (err) {
      setError(formatStorefrontError(err).message);
    }
  };

  const handleInspectOrder = async (orderId: string) => {
    setError(null);
    try {
      const detail = await client.storefrontGetMyOrder(token, orderId);
      setSelectedOrder(detail);
    } catch (err) {
      setError(formatStorefrontError(err).message);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    setError(null);
    setNotice(null);
    try {
      const updated = await client.storefrontCancelMyOrder(token, orderId, 'Customer requested cancellation');
      setSelectedOrder(updated);
      setNotice(isVi ? 'Đã hủy đơn hàng thành công.' : 'Order cancelled.');
      await loadAccountData();
    } catch (err) {
      setError(formatStorefrontError(err).message);
    }
  };

  const handleRequestReturn = async (order: Order) => {
    const firstLine = order.lines[0];
    if (!firstLine) return;
    setError(null);
    setNotice(null);
    try {
      await client.storefrontRequestMyReturn(token, order.id, {
        reason: isVi ? 'Khách hàng yêu cầu đổi trả từ tài khoản' : 'Customer self-service return request',
        lines: [{ order_line_id: firstLine.id, quantity: 1 }],
      });
      setNotice(isVi ? 'Đã gửi yêu cầu đổi trả hàng.' : 'Return request submitted for merchant review.');
      await handleInspectOrder(order.id);
    } catch (err) {
      setError(formatStorefrontError(err).message);
    }
  };

  const handleReorder = async (order: Order) => {
    let addedCount = 0;
    for (const line of order.lines) {
      if (line.variant_id) {
        const ok = await addItem(line.variant_id, line.quantity, false);
        if (ok) addedCount += 1;
      }
    }
    if (addedCount > 0) {
      setNotice(
        isVi
          ? `Đã thêm lại ${addedCount} sản phẩm vào giỏ hàng.`
          : `Added ${addedCount} item(s) back to your cart.`
      );
    }
  };

  const handleLookupGiftCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setGiftResult(null);
    try {
      const res = await client.storefrontLookupGiftCard(giftCode.trim());
      setGiftResult(res);
    } catch (err) {
      setError(formatStorefrontError(err).message);
    }
  };

  const handleSavePrivacy = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await client.storefrontUpdatePrivacyPreferences(customer.id, customer.email, {
        consent_type: 'marketing_email',
        granted: marketingConsent,
        lawful_basis: 'consent',
        communication_class: 'optional_marketing',
      });
      setNotice(isVi ? 'Đã lưu thiết lập quyền riêng tư.' : 'Privacy consent preferences saved.');
    } catch (err) {
      setError(formatStorefrontError(err).message);
    }
  };

  const tabs: readonly { readonly key: AccountTab; readonly label: string; readonly icon: React.ReactNode }[] = [
    { key: 'orders', label: `${isVi ? 'Đơn hàng' : 'Orders'} (${orders.length})`, icon: <Package size={15} /> },
    { key: 'addresses', label: `${isVi ? 'Sổ địa chỉ' : 'Addresses'} (${addresses.length})`, icon: <MapPin size={15} /> },
    { key: 'wishlist', label: `${isVi ? 'Yêu thích' : 'Wishlist'} (${wishlist.length})`, icon: <Heart size={15} /> },
    { key: 'wallet', label: isVi ? 'Tín dụng & Quà tặng' : 'Store Credit & Gift Cards', icon: <CreditCard size={15} /> },
    { key: 'profile', label: isVi ? 'Hồ sơ & Bảo mật' : 'Profile & Password', icon: <User size={15} /> },
    { key: 'privacy', label: isVi ? 'Quyền riêng tư' : 'Privacy', icon: <ShieldCheck size={15} /> },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }} data-testid="customer-account-page">
      <div
        className="sf-card"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}
      >
        <div>
          <h1 style={{ fontSize: 'clamp(22px, 3vw, 30px)', margin: 0 }}>
            {isVi ? 'Xin chào' : 'Welcome'}, {customer.first_name || customer.email}
          </h1>
          <p style={{ margin: '4px 0 0', color: 'var(--sf-text-secondary)', fontSize: 14 }}>
            <span className="sf-mono">{customer.email}</span>
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="sf-btn sf-btn-secondary" onClick={() => void loadAccountData()}>
            <RefreshCw size={15} aria-hidden="true" />
            {isVi ? 'Làm mới' : 'Refresh'}
          </button>
          <button
            type="button"
            className="sf-btn sf-btn-ghost"
            onClick={async () => {
              await logout();
              navigate(localizePath('/'), { replace: true });
            }}
            data-testid="customer-logout-btn"
          >
            <LogOut size={15} aria-hidden="true" />
            {isVi ? 'Đăng xuất' : 'Sign Out'}
          </button>
        </div>
      </div>

      <div className="sf-pill-group" role="tablist" aria-label="Account sections">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={activeTab === item.key}
            className={`sf-pill ${activeTab === item.key ? 'sf-pill-active' : ''}`}
            onClick={() => navigate(localizePath(`/account/${item.key}`))}
            data-testid={`account-tab-${item.key}`}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>

      {error ? (
        <div className="sf-alert sf-alert-error" role="alert">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="sf-alert sf-alert-info" role="status">
          {notice}
        </div>
      ) : null}

      {activeTab === 'orders' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {loadingTab ? (
            <div className="sf-card">Loading orders...</div>
          ) : orders.length === 0 ? (
            <EmptyState
              title={isVi ? 'Bạn chưa có đơn hàng nào' : 'No orders yet'}
              description={
                isVi
                  ? 'Các đơn hàng bạn đặt khi đăng nhập sẽ xuất hiện tại đây.'
                  : 'Orders placed with your account email will automatically appear here.'
              }
              action={
                <Link to={localizePath('/products')} className="sf-btn sf-btn-primary">
                  {isVi ? 'Khám phá sản phẩm' : 'Start Shopping'}
                </Link>
              }
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="account-orders-list">
              {orders.map((order) => (
                <div
                  key={order.id}
                  className="sf-card"
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}
                >
                  <div>
                    <strong className="sf-mono">{order.order_number}</strong>
                    <div style={{ fontSize: 13, color: 'var(--sf-text-secondary)', marginTop: 2 }}>
                      {new Date(order.placed_at).toLocaleString(locale)} · {order.lines.length} items
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                      <StatusBadge label={order.order_status} tone="neutral" />
                      <StatusBadge
                        label={order.payment_status}
                        tone={order.payment_status === 'paid' ? 'success' : 'warning'}
                      />
                      <StatusBadge label={order.fulfillment_status} tone="brand" />
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <strong className="sf-tabular">{formatMoney(order.total, locale)}</strong>
                    <button
                      type="button"
                      className="sf-btn sf-btn-secondary"
                      onClick={() => void handleInspectOrder(order.id)}
                    >
                      {isVi ? 'Chi tiết' : 'Inspect'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {selectedOrder ? (
            <section className="sf-card" data-testid="account-order-detail">
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
                <h2 style={{ fontSize: 20, margin: 0 }}>
                  {isVi ? 'Chi tiết đơn hàng' : 'Order'} <span className="sf-mono">{selectedOrder.order_number}</span>
                </h2>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="sf-btn sf-btn-secondary" onClick={() => void handleReorder(selectedOrder)}>
                    {isVi ? 'Mua lại' : 'Reorder'}
                  </button>
                  {selectedOrder.fulfillment_status === 'unfulfilled' &&
                    selectedOrder.order_status !== 'cancelled' && (
                      <button
                        type="button"
                        className="sf-btn sf-btn-ghost"
                        onClick={() => void handleCancelOrder(selectedOrder.id)}
                      >
                        <XCircle size={15} aria-hidden="true" />
                        {isVi ? 'Hủy đơn' : 'Cancel Order'}
                      </button>
                    )}
                  {selectedOrder.fulfillment_status !== 'unfulfilled' && (
                    <button
                      type="button"
                      className="sf-btn sf-btn-secondary"
                      onClick={() => void handleRequestReturn(selectedOrder)}
                    >
                      <RotateCcw size={15} aria-hidden="true" />
                      {isVi ? 'Yêu cầu trả hàng' : 'Request Return'}
                    </button>
                  )}
                </div>
              </div>

              {selectedOrder.shipments && selectedOrder.shipments.length > 0 ? (
                <div className="sf-alert sf-alert-info" style={{ marginBottom: 14 }}>
                  {selectedOrder.shipments.map((s) => (
                    <div key={s.id} className="sf-mono" style={{ fontSize: 13 }}>
                      {s.carrier}: {s.tracking_number} ({s.status})
                    </div>
                  ))}
                </div>
              ) : null}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
                {selectedOrder.lines.map((line) => (
                  <div key={line.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                    <span>
                      <strong>{line.name_snapshot}</strong> ({line.sku_snapshot}) × {line.quantity}
                    </span>
                    <span className="sf-tabular">{formatMoney(line.total_amount, locale)}</span>
                  </div>
                ))}
              </div>
              <div className="sf-summary-row sf-summary-total">
                <span>{isVi ? 'Tổng thanh toán' : 'Total'}</span>
                <span className="sf-tabular">{formatMoney(selectedOrder.total, locale)}</span>
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {activeTab === 'addresses' ? (
        <div className="sf-split-layout">
          <section className="sf-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ fontSize: 18, margin: 0 }}>{isVi ? 'Địa chỉ đã lưu' : 'Saved Addresses'}</h2>
            {addresses.length === 0 ? (
              <p style={{ color: 'var(--sf-text-secondary)', fontSize: 14 }}>
                {isVi ? 'Chưa có địa chỉ nào được lưu.' : 'No saved addresses yet.'}
              </p>
            ) : (
              addresses.map((addr) => (
                <div
                  key={addr.id}
                  style={{
                    border: '1px solid var(--sf-border-subtle)',
                    borderRadius: 10,
                    padding: 14,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 12,
                  }}
                >
                  <div style={{ fontSize: 14 }}>
                    <strong>{addr.recipient_name}</strong>{' '}
                    {addr.label ? <span className="sf-badge sf-badge-neutral">{addr.label}</span> : null}{' '}
                    {addr.is_default_shipping ? (
                      <span className="sf-badge sf-badge-brand">{isVi ? 'Mặc định' : 'Default'}</span>
                    ) : null}
                    <div style={{ color: 'var(--sf-text-secondary)', marginTop: 4 }}>
                      {addr.line1}, {addr.city}
                      {addr.region_code ? `, ${addr.region_code}` : ''} {addr.postal_code} ({addr.country_code})
                    </div>
                    {addr.phone ? <div className="sf-mono" style={{ fontSize: 12 }}>{addr.phone}</div> : null}
                  </div>
                  <button
                    type="button"
                    className="sf-icon-btn"
                    aria-label="Delete address"
                    onClick={async () => {
                      await client.storefrontDeleteMyAddress(token, addr.id);
                      await refreshAddresses();
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))
            )}
          </section>

          <section className="sf-card">
            <h2 style={{ fontSize: 18, margin: '0 0 14px' }}>
              {isVi ? 'Thêm địa chỉ mới' : 'Add New Address'}
            </h2>
            <form onSubmit={(e) => void handleAddAddress(e)} className="sf-form-grid">
              <div className="sf-field">
                <label htmlFor="addr-label">{isVi ? 'Nhãn (Nhà / Công ty)' : 'Label'}</label>
                <input id="addr-label" className="sf-input" value={addrLabel} onChange={(e) => setAddrLabel(e.target.value)} />
              </div>
              <div className="sf-field">
                <label htmlFor="addr-recip">{isVi ? 'Người nhận *' : 'Recipient name *'}</label>
                <input id="addr-recip" className="sf-input" value={addrRecipient} onChange={(e) => setAddrRecipient(e.target.value)} required />
              </div>
              <div className="sf-field">
                <label htmlFor="addr-line1">{isVi ? 'Địa chỉ *' : 'Street address *'}</label>
                <input id="addr-line1" className="sf-input" value={addrLine1} onChange={(e) => setAddrLine1(e.target.value)} required />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="sf-field">
                  <label htmlFor="addr-city">{isVi ? 'Thành phố *' : 'City *'}</label>
                  <input id="addr-city" className="sf-input" value={addrCity} onChange={(e) => setAddrCity(e.target.value)} required />
                </div>
                <div className="sf-field">
                  <label htmlFor="addr-reg">{isVi ? 'Tỉnh / Bang' : 'State / Province'}</label>
                  <input id="addr-reg" className="sf-input" value={addrRegion} onChange={(e) => setAddrRegion(e.target.value)} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="sf-field">
                  <label htmlFor="addr-postal">{isVi ? 'Mã bưu chính' : 'Postal code'}</label>
                  <input id="addr-postal" className="sf-input sf-mono" value={addrPostal} onChange={(e) => setAddrPostal(e.target.value)} />
                </div>
                <div className="sf-field">
                  <label htmlFor="addr-cc">{isVi ? 'Quốc gia (ISO-2) *' : 'Country (ISO-2) *'}</label>
                  <input id="addr-cc" className="sf-input sf-mono" maxLength={2} value={addrCountry} onChange={(e) => setAddrCountry(e.target.value)} required />
                </div>
              </div>
              <div className="sf-field">
                <label htmlFor="addr-phone">{isVi ? 'Số điện thoại' : 'Phone'}</label>
                <input id="addr-phone" className="sf-input" value={addrPhone} onChange={(e) => setAddrPhone(e.target.value)} />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                <input type="checkbox" checked={addrDefaultShip} onChange={(e) => setAddrDefaultShip(e.target.checked)} />
                {isVi ? 'Đặt làm địa chỉ giao hàng mặc định' : 'Set as default shipping address'}
              </label>
              <button type="submit" className="sf-btn sf-btn-primary">
                <Plus size={15} aria-hidden="true" />
                {isVi ? 'Lưu địa chỉ' : 'Save Address'}
              </button>
            </form>
          </section>
        </div>
      ) : null}

      {activeTab === 'wishlist' ? (
        <section className="sf-card">
          <h2 style={{ fontSize: 18, margin: '0 0 14px' }}>{isVi ? 'Sản phẩm yêu thích' : 'Saved Wishlist'}</h2>
          {wishlist.length === 0 ? (
            <EmptyState
              title={isVi ? 'Danh sách yêu thích đang trống' : 'Your wishlist is empty'}
              description={isVi ? 'Nhấn nút Yêu thích trên trang sản phẩm để lưu lại.' : 'Save products from any product page to keep track of them here.'}
              action={
                <Link to={localizePath('/products')} className="sf-btn sf-btn-primary">
                  {isVi ? 'Xem sản phẩm' : 'Browse Products'}
                </Link>
              }
            />
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 14 }}>
              {wishlist.map((item) => (
                <div
                  key={item.id}
                  style={{ border: '1px solid var(--sf-border-subtle)', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}
                >
                  <Link to={localizePath(`/products/${encodeURIComponent(item.product_handle)}`)} style={{ fontWeight: 700 }}>
                    {item.product_title}
                  </Link>
                  <button
                    type="button"
                    className="sf-btn sf-btn-ghost"
                    onClick={() => void toggleWishlist(item.product_id)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    {isVi ? 'Xóa khỏi yêu thích' : 'Remove'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {activeTab === 'wallet' ? (
        <div className="sf-split-layout">
          <section className="sf-card">
            <h2 style={{ fontSize: 18, margin: '0 0 12px' }}>{isVi ? 'Số dư Store Credit' : 'Store Credit Balance'}</h2>
            {creditView ? (
              <>
                <div className="sf-tabular" style={{ fontSize: 28, fontWeight: 800, marginBottom: 14 }}>
                  {formatMoney({ amount_minor: creditView.balance_minor, currency: creditView.currency }, locale)}
                </div>
                {creditView.entries.length === 0 ? (
                  <p style={{ fontSize: 14, color: 'var(--sf-text-secondary)' }}>
                    {isVi ? 'Chưa có giao dịch tín dụng nào.' : 'No store credit transactions yet.'}
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {creditView.entries.map((e) => (
                      <div key={e.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5 }}>
                        <span>
                          <strong>{e.entry_kind}</strong> {e.note ? `(${e.note})` : ''}
                        </span>
                        <span className="sf-tabular">
                          {e.amount_delta_minor > 0 ? '+' : ''}
                          {formatMoney({ amount_minor: e.amount_delta_minor, currency: e.currency }, locale)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p style={{ fontSize: 14, color: 'var(--sf-text-secondary)' }}>
                {isVi ? 'Chưa có số dư Store Credit.' : 'No store credit balance yet.'}
              </p>
            )}
          </section>

          <section className="sf-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <Gift size={18} aria-hidden="true" />
              <h2 style={{ fontSize: 18, margin: 0 }}>{isVi ? 'Kiểm tra thẻ quà tặng' : 'Check Gift Card Balance'}</h2>
            </div>
            <form onSubmit={(e) => void handleLookupGiftCard(e)} className="sf-form-grid">
              <div className="sf-field">
                <label htmlFor="gc-code">{isVi ? 'Mã thẻ quà tặng' : 'Gift card code'}</label>
                <input
                  id="gc-code"
                  className="sf-input sf-mono"
                  value={giftCode}
                  onChange={(e) => setGiftCode(e.target.value)}
                  placeholder="FQGC-XXXX-XXXX"
                  required
                />
              </div>
              <button type="submit" className="sf-btn sf-btn-primary">
                {isVi ? 'Kiểm tra số dư' : 'Check Balance'}
              </button>
            </form>
            {giftResult ? (
              <div className="sf-alert sf-alert-info" style={{ marginTop: 14 }}>
                <div>
                  <strong>{giftResult.code_hint}</strong> ({giftResult.status}):{' '}
                  <strong className="sf-tabular">
                    {formatMoney({ amount_minor: giftResult.balance_minor, currency: giftResult.currency }, locale)}
                  </strong>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {activeTab === 'profile' ? (
        <div className="sf-split-layout">
          <section className="sf-card">
            <h2 style={{ fontSize: 18, margin: '0 0 14px' }}>{isVi ? 'Thông tin cá nhân' : 'Profile Details'}</h2>
            <form onSubmit={(e) => void handleSaveProfile(e)} className="sf-form-grid">
              <div className="sf-field">
                <label htmlFor="prof-fn">{isVi ? 'Tên' : 'First name'}</label>
                <input id="prof-fn" className="sf-input" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              </div>
              <div className="sf-field">
                <label htmlFor="prof-ln">{isVi ? 'Họ' : 'Last name'}</label>
                <input id="prof-ln" className="sf-input" value={lastName} onChange={(e) => setLastName(e.target.value)} />
              </div>
              <div className="sf-field">
                <label htmlFor="prof-phone">{isVi ? 'Số điện thoại' : 'Phone'}</label>
                <input id="prof-phone" className="sf-input" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <button type="submit" className="sf-btn sf-btn-primary">
                {isVi ? 'Lưu hồ sơ' : 'Save Profile'}
              </button>
            </form>
          </section>

          <section className="sf-card">
            <h2 style={{ fontSize: 18, margin: '0 0 14px' }}>{isVi ? 'Đổi mật khẩu' : 'Change Password'}</h2>
            <form onSubmit={(e) => void handleChangePassword(e)} className="sf-form-grid">
              <div className="sf-field">
                <label htmlFor="cur-pw">{isVi ? 'Mật khẩu hiện tại' : 'Current password'}</label>
                <input id="cur-pw" type="password" className="sf-input" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
              </div>
              <div className="sf-field">
                <label htmlFor="new-pw">{isVi ? 'Mật khẩu mới (tối thiểu 8 ký tự)' : 'New password (min 8 chars)'}</label>
                <input id="new-pw" type="password" minLength={8} className="sf-input" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
              </div>
              <button type="submit" className="sf-btn sf-btn-secondary">
                {isVi ? 'Cập nhật mật khẩu' : 'Update Password'}
              </button>
            </form>
          </section>
        </div>
      ) : null}

      {activeTab === 'privacy' ? (
        <section className="sf-card">
          <h2 style={{ fontSize: 18, margin: '0 0 12px' }}>
            {isVi ? 'Quyền riêng tư & Tùy chọn tiếp thị' : 'Privacy & Marketing Preferences'}
          </h2>
          <form onSubmit={(e) => void handleSavePrivacy(e)} className="sf-form-grid">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
              <input type="checkbox" checked={marketingConsent} onChange={(e) => setMarketingConsent(e.target.checked)} />
              {isVi
                ? 'Đồng ý nhận email khuyến mãi và bản tin từ cửa hàng (tùy chọn)'
                : 'Opt in to optional promotional emails and product updates'}
            </label>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button type="submit" className="sf-btn sf-btn-primary">
                {isVi ? 'Lưu tùy chọn' : 'Save Preferences'}
              </button>
              <Link to={localizePath('/privacy')} className="sf-btn sf-btn-secondary">
                {isVi ? 'Gửi yêu cầu xuất/xóa dữ liệu (DSAR)' : 'Open Full DSAR Privacy Portal'}
              </Link>
            </div>
          </form>
        </section>
      ) : null}
    </div>
  );
}
