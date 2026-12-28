import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Banknote, FileText, PackageCheck, QrCode, ShoppingBag, Truck } from 'lucide-react';
import { localizeRoute } from '../config/site';
import { useDocumentMeta, useWebI18n } from '../i18n';

export const VnSeaSolutionPage: React.FC = () => {
  const { locale, isVi } = useWebI18n();
  const to = (route: string) => localizeRoute(route, locale);

  useDocumentMeta(
    isVi ? 'Giải pháp Thương mại Việt Nam & Đông Nam Á | FERQORA' : 'Vietnam & SEA Commerce Suite | FERQORA',
    isVi
      ? 'VND 0-decimal, VietQR, VNPay/MoMo/ZaloPay, GHN/GHTK/Viettel Post + tem K80, đối soát COD, Zalo ZNS, hóa đơn NĐ 70 & Shopee/TikTok/Lazada.'
      : 'Native VND 0-decimal accounting, VietQR & SEA QR, VNPay/MoMo/ZaloPay, GHN/GHTK/Viettel Post, COD reconciliation, Decree 70 e-invoicing, and marketplace sync.'
  );

  const capabilities = [
    {
      icon: QrCode,
      title: isVi ? 'VietQR, SEA QR & Ví điện tử Bản địa' : 'VietQR, SEA QR & Regional Wallets',
      detail: isVi
        ? 'Hạch toán chính xác VND 0 số thập phân. Tích hợp sẵn NAPAS 247 VietQR, SEA QR (PayNow/PromptPay/QRIS/DuitNow) và live HTTP client cho VNPay, MoMo, ZaloPay kèm đối soát IPN/Callback.'
        : 'Exact 0-decimal VND accounting plus NAPAS 247 VietQR, SEA QR (PayNow/PromptPay/QRIS/DuitNow), and live HTTP adapters for VNPay, MoMo, and ZaloPay with IPN reconciliation.',
    },
    {
      icon: Truck,
      title: isVi ? 'GHN, GHTK, Viettel Post & Tem K80/A5/A6' : 'GHN, GHTK, Viettel Post & Thermal Labels',
      detail: isVi
        ? 'Kết nối trực tiếp hãng vận chuyển nội địa, sinh tem nhiệt K80 (1-bit đen trắng sắc nét), A5, A6 và tự động hoàn tồn kho khi webhook báo giao thất bại.'
        : 'Live Vietnamese carrier adapters generating 1-bit K80 thermal, A5, and A6 labels with webhook-triggered automatic restock on failed delivery.',
    },
    {
      icon: Banknote,
      title: isVi ? 'Đối soát COD & Chấm điểm Rủi ro Bom hàng' : 'COD Reconciliation & Return Risk Scoring',
      detail: isVi
        ? 'Quản lý bảng kê đối soát thu hộ COD từng lô theo hãng vận chuyển, đồng thời đánh giá lịch sử hoàn/từ chối nhận hàng trước khi đóng gói.'
        : 'Track carrier COD remittance batches line-by-line and score customer return/refusal history before warehouse dispatch.',
    },
    {
      icon: FileText,
      title: isVi ? 'Hóa đơn Điện tử Nghị định 70/2025' : 'Vietnam Decree 70/2025 E-Invoicing',
      detail: isVi
        ? 'Sinh XML đầy đủ dòng hàng hóa (<DSHHDVu><HHDVu>) cho cả Doanh nghiệp VAT (8%/10%) và Hộ kinh doanh, kèm adapter truyền MISA meInvoice, Viettel S-Invoice, VNPT Invoice.'
        : 'Full line-item XML (<DSHHDVu><HHDVu>) supporting enterprise VAT (8%/10%) and household businesses, with MISA meInvoice, Viettel S-Invoice, and VNPT Invoice connectors.',
    },
    {
      icon: ShoppingBag,
      title: isVi ? 'Đồng bộ Sàn Shopee, TikTok Shop & Lazada 2 Chiều' : 'Shopee, TikTok Shop & Lazada 2-Way Sync',
      detail: isVi
        ? 'Đồng bộ tồn kho và đơn hàng từ đa sàn về một sổ cái tồn kho PostgreSQL 16 duy nhất, tránh oversell trong các đợt mega sale.'
        : 'Synchronize inventory and orders across major SEA marketplaces into one atomic PostgreSQL 16 ledger to eliminate flash-sale oversells.',
    },
    {
      icon: PackageCheck,
      title: isVi ? 'Đơn nháp Chat/Zalo, POS & Thông báo Zalo ZNS' : 'Chat/Zalo Draft Orders, POS & Zalo ZNS',
      detail: isVi
        ? 'Tạo đơn nháp nhanh từ tư vấn Facebook/Zalo, chuyển đổi nguyên tử sang đơn thật, bán tại quầy bằng POS Terminal và gửi thông báo đơn hàng qua Zalo ZNS.'
        : 'Create draft orders from chat/social sales, convert atomically to live orders, run retail counters via POS Terminal, and send order alerts via Zalo ZNS.',
    },
  ];

  return (
    <>
      <section className="fq-section fq-section-canvas fq-grid-pattern">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="fq-eyebrow">{isVi ? 'GIẢI PHÁP VIỆT NAM & ĐÔNG NAM Á' : 'VIETNAM & SOUTHEAST ASIA SOLUTION'}</div>
          <h1 className="fq-page-title" style={{ maxWidth: '22ch' }}>
            {isVi
              ? 'Xây từ lõi cho thực tế vận hành TMĐT tại Việt Nam & ĐNA.'
              : 'Engineered from the core for Vietnam & SEA commerce.'}
          </h1>
          <p className="fq-lead">
            {isVi
              ? 'Không cần chắp vá hàng chục plugin rời rạc. Toàn bộ thanh toán QR, đối soát COD, giao vận nội địa, hóa đơn Nghị định 70 và đồng bộ sàn đều nằm sẵn trong lõi Rust và giao diện song ngữ EN/VI.'
              : 'No brittle third-party plugin stacks. Regional QR payments, COD reconciliation, Vietnamese carriers, Decree 70 e-invoicing, and marketplace sync ship natively in the Rust core and bilingual EN/VI apps.'}
          </p>
        </div>
      </section>

      <section className="fq-section fq-section-surface">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
          <div className="fq-hairline-grid fq-grid-3">
            {capabilities.map((cap) => {
              const Icon = cap.icon;
              return (
                <div key={cap.title} className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <Icon size={20} color="#047857" aria-hidden="true" />
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{cap.title}</h2>
                  <p style={{ fontSize: '0.87rem', color: 'var(--fq-text-secondary)' }}>{cap.detail}</p>
                </div>
              );
            })}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <Link to={to('/solutions/enterprise')} className="fq-btn fq-btn-primary">
              <span>{isVi ? 'Xem giải pháp Doanh nghiệp B2B' : 'Explore Enterprise B2B Solution'}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link to={to('/cloud')} className="fq-btn fq-btn-secondary">
              <span>{isVi ? 'Đăng ký chờ vùng ap-southeast (Cloud)' : 'Join ap-southeast Cloud Waitlist'}</span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
};
