import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Building2, FileSpreadsheet, KeyRound, Layers, MonitorSmartphone, ShieldAlert } from 'lucide-react';
import { localizeRoute } from '../config/site';
import { useDocumentMeta, useWebI18n } from '../i18n';

export const EnterpriseSolutionPage: React.FC = () => {
  const { locale, isVi } = useWebI18n();
  const to = (route: string) => localizeRoute(route, locale);

  useDocumentMeta(
    isVi ? 'Giải pháp Doanh nghiệp B2B & Đa kênh | FERQORA' : 'Enterprise B2B & Omnichannel | FERQORA',
    isVi
      ? 'Tổ chức B2B, công nợ Net 15/30/60, Báo giá, Combo nguyên tử, POS đồng bộ offline, SSO OIDC/SAML + SCIM, Peppol UBL 2.1 và SIEM FQMF2.'
      : 'B2B Organizations, Net 15/30/60 terms, Quotes, atomic bundles, offline POS registers, OIDC/SAML SSO with instant SCIM revocation, Peppol UBL 2.1, and SIEM.'
  );

  const items = [
    {
      icon: Building2,
      title: isVi ? 'Tổ chức B2B, Công nợ Net & Báo giá' : 'B2B Organizations, Net Terms & Quotes',
      desc: isVi
        ? 'Quản lý công ty khách hàng, phân quyền thành viên duyệt đơn, hạn mức tín dụng Net 15/30/60, bảng giá hợp đồng riêng, hoàn thuế ngược VAT/TIN và quy trình Báo giá (Draft → Approved → Order).'
        : 'Manage company accounts, approver roles, Net 15/30/60 credit ceilings, contract price lists, B2B VAT/TIN reverse-charge, and structured Quotes (Draft → Approved → Order).',
    },
    {
      icon: Layers,
      title: isVi ? 'Sản phẩm Combo & Đa kho Nguyên tử' : 'Composite Bundles & Multi-Warehouse Routing',
      desc: isVi
        ? 'Giữ chỗ nguyên tử toàn bộ linh kiện cấu thành combo theo thứ tự khóa cố định; hết 1 thành phần lập tức chặn bán toàn combo, không trừ kho dở dang.'
        : 'Atomically reserve every child component in deterministic lock order; if any single child lacks stock, the entire bundle blocks with zero partial deduction.',
    },
    {
      icon: MonitorSmartphone,
      title: isVi ? 'Kênh POS Tại quầy & Đồng bộ Offline' : 'Retail POS Channel & Offline Sync',
      desc: isVi
        ? 'Quản lý quầy thu ngân (pos_registers), ca làm việc (pos_shifts), đồng bộ đơn offline có Idempotency-Key chống trùng và đối soát tiền mặt cuối ca.'
        : 'Dedicated POS registers and shifts with idempotent offline replay protection and shift-close cash/card reconciliation.',
    },
    {
      icon: KeyRound,
      title: isVi ? 'OIDC/SAML SSO & Thu hồi Phiên SCIM Tức thì' : 'OIDC/SAML SSO & Instant SCIM Revocation',
      desc: isVi
        ? 'Tích hợp nhà cung cấp định danh doanh nghiệp chuẩn PKCE RFC 7636; khi nhân sự nghỉ việc và bị vô hiệu hóa qua SCIM, mọi phiên Admin bị thu hồi ngay lập tức.'
        : 'Federated identity with RFC 7636 PKCE OIDC/SAML login; deprovisioning a staff member via SCIM immediately revokes active Admin sessions.',
    },
    {
      icon: ShieldAlert,
      title: isVi ? 'Xuất SIEM FQMF2 & Hóa đơn Peppol UBL 2.1' : 'SIEM FQMF2 Export & EU Peppol UBL 2.1',
      desc: isVi
        ? 'Đẩy nhật ký kiểm toán bất biến định dạng NDJSON chuẩn hóa ra hệ thống SIEM doanh nghiệp và sinh hóa đơn chuẩn châu Âu Peppol UBL 2.1.'
        : 'Stream immutable audit trails in standardized FQMF2 NDJSON format to enterprise SIEM pipelines and generate EU Peppol UBL 2.1 XML invoices.',
    },
    {
      icon: FileSpreadsheet,
      title: isVi ? 'Di trú Chuẩn Đối soát từ Hệ thống Cũ (CSV/ERP)' : 'Reconciled Legacy CSV & ERP Migration',
      desc: isVi
        ? 'Lệnh ferqora migrate-import nhập đơn hàng lịch sử chống trùng SHA-256 và tự động xác minh khớp 100% tổng giá trị sổ cái theo minor units.'
        : 'ferqora migrate-import ingests legacy catalog and historical order snapshots with SHA-256 idempotency and exact minor-unit total reconciliation.',
    },
  ];

  return (
    <>
      <section className="fq-section fq-section-canvas fq-grid-pattern">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="fq-eyebrow">{isVi ? 'DOANH NGHIỆP B2B & ĐA KÊNH' : 'ENTERPRISE B2B & OMNICHANNEL'}</div>
          <h1 className="fq-page-title" style={{ maxWidth: '22ch' }}>
            {isVi
              ? 'Năng lực Enterprise v2.0 nằm ngay trong mã nguồn mở.'
              : 'Enterprise v2.0 capabilities built directly into the open core.'}
          </h1>
          <p className="fq-lead">
            {isVi
              ? 'Không cần trả hàng chục nghìn đô tiền bản quyền chỉ để có SSO, B2B Quotes hay Multi-Warehouse. Mọi tính năng Enterprise v2.0 đều mở hoàn toàn dưới giấy phép Apache-2.0.'
              : 'No five-figure enterprise license tax just to unlock SSO, B2B Quotes, or multi-warehouse routing. Every Enterprise v2.0 domain ships open-source under Apache-2.0.'}
          </p>
        </div>
      </section>

      <section className="fq-section fq-section-surface">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
          <div className="fq-hairline-grid fq-grid-3">
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <Icon size={20} color="#047857" aria-hidden="true" />
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{item.title}</h2>
                  <p style={{ fontSize: '0.87rem', color: 'var(--fq-text-secondary)' }}>{item.desc}</p>
                </div>
              );
            })}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <Link to={to('/pricing')} className="fq-btn fq-btn-primary">
              <span>{isVi ? 'So sánh Tự Host & Cloud (Sắp ra mắt)' : 'Compare Self-Hosted vs Cloud (Coming Soon)'}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link to={to('/security')} className="fq-btn fq-btn-secondary">
              <span>{isVi ? 'Xem Trung tâm Bảo mật' : 'View Security & Trust Center'}</span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
};
