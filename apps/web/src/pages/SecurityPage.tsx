import React from 'react';
import { ArrowUpRight, CheckCircle2, Clock, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { SITE_CONFIG, VERIFIED_METRICS } from '../config/site';
import { useDocumentMeta, useWebI18n } from '../i18n';

export const SecurityPage: React.FC = () => {
  const { isVi } = useWebI18n();

  useDocumentMeta(
    isVi ? 'Trung tâm Bảo mật & Tin cậy | FERQORA' : 'Security & Trust Center | FERQORA',
    isVi
      ? 'Kiến trúc bảo mật FERQORA: 0 unsafe Rust, mã hóa AEAD FQMF2, ranh giới PCI DSS SAQ A, sao lưu RPO/RTO và tiến độ kiểm định độc lập minh bạch.'
      : 'FERQORA security architecture: 0 unsafe Rust blocks, FQMF2 AEAD encryption, PCI DSS SAQ A boundary, encrypted backups, and transparent external audit gates.'
  );

  const controls = [
    {
      icon: ShieldCheck,
      title: isVi ? 'An toàn Bộ nhớ & Chuỗi cung ứng Sạch' : 'Memory Safety & Clean Supply Chain',
      desc: isVi
        ? `${VERIFIED_METRICS.unsafeBlocks} khối unsafe toàn workspace (#![forbid(unsafe_code)]), 0 gói copyleft, Dockerfile chốt 5 base image đa kiến trúc và 84 gói Alpine ký số RSA.`
        : `${VERIFIED_METRICS.unsafeBlocks} unsafe blocks workspace-wide (#![forbid(unsafe_code)]), 0 copyleft violations, 5 pinned multi-arch base images, and 84 RSA-verified Alpine APK artifacts.`,
    },
    {
      icon: KeyRound,
      title: isVi ? 'Mã hóa Tại chỗ FQMF2 (ChaCha20-Poly1305)' : 'FQMF2 AEAD Encryption at Rest',
      desc: isVi
        ? 'Mọi bí mật SMTP, khóa tích hợp và bản sao lưu (ferqora.backup.envelope.v2) đều được mã hóa AEAD với FERQORA_MASTER_KEY; không lưu plaintext trong DB hay log.'
        : 'All provider secrets, SMTP credentials, and backups (ferqora.backup.envelope.v2) use ChaCha20-Poly1305 AEAD keyed by FERQORA_MASTER_KEY, with zero plaintext secrets in DB or logs.',
    },
    {
      icon: Lock,
      title: isVi ? 'Xác thực Nhân sự, RBAC & Ranh giới PCI SAQ A' : 'Staff Auth, Step-Up MFA & PCI SAQ A Boundary',
      desc: isVi
        ? 'Argon2id + bắt buộc TOTP MFA + step-up MFA cho thao tác tài chính nhạy cảm. Thanh toán thẻ được tokenize trực tiếp ở Stripe Elements; số thẻ PAN/CVV không bao giờ chạm máy chủ FERQORA.'
        : 'Argon2id + mandatory Owner TOTP MFA + step-up MFA on sensitive refunds/settings. Card details tokenize inside Stripe Elements; raw PAN/CVV never touches FERQORA servers.',
    },
  ];

  const gates = [
    {
      name: isVi ? 'Kiểm thử nội bộ OWASP ASVS L2, IDOR, SSRF & AEAD DR' : 'Automated OWASP ASVS L2, IDOR, SSRF & AEAD DR Drills',
      status: 'VERIFIED_IN_CI',
      detail: isVi ? 'Đang chạy tự động trên PostgreSQL 16 release & quarterly audit script.' : 'Continuously verified on PostgreSQL 16 release binaries and quarterly DR scripts.',
    },
    {
      name: isVi ? 'Kiểm thử Xâm nhập Độc lập 16 Miền (External Pentest, M1.5)' : 'Independent 16-Domain External Penetration Test (M1.5)',
      status: 'EXTERNAL_GATE_PENDING',
      detail: isVi ? 'Bắt buộc hoàn tất trước khi gắn nhãn v1.0.0 GA.' : 'Required before tagging v1.0.0 stable GA.',
    },
    {
      name: isVi ? 'Chứng nhận PCI DSS v4.0.1 SAQ A (QSA AoC, M4.5)' : 'PCI DSS v4.0.1 SAQ A QSA Attestation (M4.5)',
      status: 'EXTERNAL_GATE_PENDING',
      detail: isVi ? 'Bắt buộc hoàn tất trước khi kích hoạt thương mại FERQORA Cloud.' : 'Required prior to commercial FERQORA Cloud activation.',
    },
    {
      name: isVi ? 'Phê duyệt Pháp lý ToS, Privacy, DPA (GDPR/PDPL/CCPA) & Nhãn hiệu' : 'Legal Counsel Sign-Off on ToS, DPA (GDPR/PDPL/CCPA) & Trademark',
      status: 'EXTERNAL_GATE_PENDING',
      detail: isVi ? 'Đang theo dõi công khai trong hồ sơ tuân thủ trước khi mở bán Cloud.' : 'Tracked in compliance ledger prior to public commercial launch.',
    },
  ];

  return (
    <>
      <section className="fq-section fq-section-canvas fq-grid-pattern">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="fq-eyebrow">{isVi ? 'TRUNG TÂM BẢO MẬT & TIN CẬY' : 'SECURITY & TRUST CENTER'}</div>
          <h1 className="fq-page-title" style={{ maxWidth: '22ch' }}>
            {isVi
              ? 'Bảo mật có thể kiểm chứng bằng mã nguồn. Minh bạch mọi cổng kiểm định.'
              : 'Verifiable in source code. Transparent on external audit gates.'}
          </h1>
          <p className="fq-lead">
            {isVi
              ? 'Chúng tôi phân tách rõ ràng giữa các kiểm soát kỹ thuật đã xác minh trong codebase với các chứng nhận bên thứ ba (Pentest, PCI QSA, Legal DPA) đang chờ hoàn tất trước khi thương mại hóa Cloud.'
              : 'We clearly separate technical controls verified in source code from third-party attestations (independent pentest, PCI QSA, legal DPA) that remain pending before commercial Cloud launch.'}
          </p>
          <div>
            <a
              href={`${SITE_CONFIG.githubDocsBase}/SECURITY.md`}
              target="_blank"
              rel="noopener noreferrer"
              className="fq-btn fq-btn-secondary"
            >
              <span>{isVi ? 'Đọc chính sách báo lỗ hổng SECURITY.md' : 'Read Vulnerability Disclosure Policy (SECURITY.md)'}</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>

      <section className="fq-section fq-section-surface">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
          <div className="fq-hairline-grid fq-grid-3">
            {controls.map((c) => {
              const Icon = c.icon;
              return (
                <div key={c.title} className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <Icon size={20} color="#047857" aria-hidden="true" />
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{c.title}</h2>
                  <p style={{ fontSize: '0.87rem', color: 'var(--fq-text-secondary)' }}>{c.desc}</p>
                </div>
              );
            })}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <h2 className="fq-section-title" style={{ fontSize: '1.5rem' }}>
              {isVi ? 'Bảng Trạng thái Kiểm định & Tuân thủ' : 'Audit & Compliance Gate Ledger'}
            </h2>
            <div className="fq-table-wrap">
              <table className="fq-table">
                <thead>
                  <tr>
                    <th>{isVi ? 'Hạng mục' : 'Gate / Control'}</th>
                    <th>{isVi ? 'Trạng thái' : 'Status'}</th>
                    <th>{isVi ? 'Chi tiết' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody>
                  {gates.map((g) => (
                    <tr key={g.name}>
                      <td style={{ fontWeight: 600 }}>{g.name}</td>
                      <td>
                        {g.status === 'VERIFIED_IN_CI' ? (
                          <span className="fq-pill fq-pill-emerald">
                            <CheckCircle2 size={13} aria-hidden="true" />
                            VERIFIED
                          </span>
                        ) : (
                          <span className="fq-pill fq-pill-warn">
                            <Clock size={13} aria-hidden="true" />
                            PENDING
                          </span>
                        )}
                      </td>
                      <td style={{ color: 'var(--fq-text-secondary)' }}>{g.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </>
  );
};
