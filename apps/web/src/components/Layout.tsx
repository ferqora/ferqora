import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, ChevronDown, Menu, X } from 'lucide-react';
import { localizeRoute, SITE_CONFIG, VERIFIED_METRICS } from '../config/site';
import { useWebI18n } from '../i18n';
import { FerqoraBrand } from './FerqoraBrand';

type MenuKey = 'platform' | 'developers' | 'solutions' | null;

export const Layout: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => {
  const { locale, canonicalPath, dict } = useWebI18n();
  const location = useLocation();
  const [openMenu, setOpenMenu] = useState<MenuKey>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
    if (location.hash) {
      const targetId = location.hash.slice(1);
      const targetEl = document.getElementById(targetId);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'auto' });
        return;
      }
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [canonicalPath, locale, location.hash]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const to = (route: string) => localizeRoute(route, locale);
  const enHref = localizeRoute(canonicalPath, 'en');
  const viHref = localizeRoute(canonicalPath, 'vi');

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <a href="#main-content" className="fq-skip-link">
        {dict.nav.skipToContent}
      </a>

      <header className="fq-nav" ref={navRef}>
        <div className="fq-container fq-nav-inner">
          <Link to={to('/')} aria-label="FERQORA Home">
            <FerqoraBrand theme="light" size={28} />
          </Link>

          <nav className="fq-nav-links" aria-label="Primary navigation">
            {/* Platform Dropdown */}
            <div className="fq-dropdown">
              <button
                type="button"
                className="fq-nav-trigger"
                aria-expanded={openMenu === 'platform'}
                onClick={() => setOpenMenu(openMenu === 'platform' ? null : 'platform')}
              >
                <span>{dict.nav.platform}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>
              {openMenu === 'platform' ? (
                <div className="fq-dropdown-menu" role="menu">
                  <Link to={to('/features')} className="fq-dropdown-item" role="menuitem">
                    <strong>{dict.nav.platformItems.featuresTitle}</strong>
                    <span>{dict.nav.platformItems.featuresDesc}</span>
                  </Link>
                  <Link to={to('/architecture')} className="fq-dropdown-item" role="menuitem">
                    <strong>{dict.nav.platformItems.archTitle}</strong>
                    <span>{dict.nav.platformItems.archDesc}</span>
                  </Link>
                  <Link to={to('/security')} className="fq-dropdown-item" role="menuitem">
                    <strong>{dict.nav.platformItems.securityTitle}</strong>
                    <span>{dict.nav.platformItems.securityDesc}</span>
                  </Link>
                </div>
              ) : null}
            </div>

            {/* Developers Dropdown */}
            <div className="fq-dropdown">
              <button
                type="button"
                className="fq-nav-trigger"
                aria-expanded={openMenu === 'developers'}
                onClick={() => setOpenMenu(openMenu === 'developers' ? null : 'developers')}
              >
                <span>{dict.nav.developers}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>
              {openMenu === 'developers' ? (
                <div className="fq-dropdown-menu" role="menu">
                  <Link to={to('/developers')} className="fq-dropdown-item" role="menuitem">
                    <strong>{dict.nav.developerItems.ecosystemTitle}</strong>
                    <span>{dict.nav.developerItems.ecosystemDesc}</span>
                  </Link>
                  <Link to={to('/roadmap')} className="fq-dropdown-item" role="menuitem">
                    <strong>{dict.nav.developerItems.roadmapTitle}</strong>
                    <span>{dict.nav.developerItems.roadmapDesc}</span>
                  </Link>
                  <a
                    href={`${SITE_CONFIG.githubDocsBase}/docs/38-self-hosted-community-edition-guide.md`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="fq-dropdown-item"
                    role="menuitem"
                  >
                    <strong>{dict.nav.developerItems.selfHostTitle} ↗</strong>
                    <span>{dict.nav.developerItems.selfHostDesc}</span>
                  </a>
                </div>
              ) : null}
            </div>

            {/* Solutions Dropdown */}
            <div className="fq-dropdown">
              <button
                type="button"
                className="fq-nav-trigger"
                aria-expanded={openMenu === 'solutions'}
                onClick={() => setOpenMenu(openMenu === 'solutions' ? null : 'solutions')}
              >
                <span>{dict.nav.solutions}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>
              {openMenu === 'solutions' ? (
                <div className="fq-dropdown-menu" role="menu">
                  <Link to={to('/solutions/vn-sea')} className="fq-dropdown-item" role="menuitem">
                    <strong>{dict.nav.solutionItems.vnSeaTitle}</strong>
                    <span>{dict.nav.solutionItems.vnSeaDesc}</span>
                  </Link>
                  <Link to={to('/solutions/enterprise')} className="fq-dropdown-item" role="menuitem">
                    <strong>{dict.nav.solutionItems.enterpriseTitle}</strong>
                    <span>{dict.nav.solutionItems.enterpriseDesc}</span>
                  </Link>
                </div>
              ) : null}
            </div>

            <Link
              to={to('/demo')}
              className={`fq-nav-link ${canonicalPath === '/demo' ? 'active' : ''}`}
              data-testid="nav-live-demo"
            >
              <span>{dict.nav.demo}</span>
            </Link>

            <Link
              to={to('/cloud')}
              className={`fq-nav-link ${canonicalPath === '/cloud' ? 'active' : ''}`}
            >
              <span>{dict.nav.cloud}</span>
              {SITE_CONFIG.cloudLaunchStage === 'coming_soon' ? (
                <span className="fq-soon-tag">{dict.nav.soon}</span>
              ) : null}
            </Link>

            <Link
              to={to('/pricing')}
              className={`fq-nav-link ${canonicalPath === '/pricing' ? 'active' : ''}`}
            >
              {dict.nav.pricing}
            </Link>
          </nav>

          <div className="fq-nav-actions">
            <div className="fq-lang-switch" aria-label="Language switcher">
              <Link
                to={enHref}
                className={`fq-lang-btn ${locale === 'en' ? 'active' : ''}`}
                aria-current={locale === 'en' ? 'page' : undefined}
              >
                EN
              </Link>
              <Link
                to={viHref}
                className={`fq-lang-btn ${locale === 'vi' ? 'active' : ''}`}
                aria-current={locale === 'vi' ? 'page' : undefined}
              >
                VI
              </Link>
            </div>

            <a
              href={SITE_CONFIG.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="fq-btn fq-btn-secondary fq-btn-sm fq-nav-desktop-cta"
            >
              <span>{dict.nav.github}</span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>

            {SITE_CONFIG.cloudLaunchStage === 'live' ? (
              <a
                href={SITE_CONFIG.cloudConsoleUrl}
                className="fq-btn fq-btn-primary fq-btn-sm fq-nav-desktop-cta"
              >
                {dict.nav.signInCloud}
              </a>
            ) : (
              <Link
                to={`${to('/')}#self-host`}
                className="fq-btn fq-btn-obsidian fq-btn-sm fq-nav-desktop-cta"
              >
                {dict.nav.deployCta}
              </Link>
            )}

            <button
              type="button"
              className="fq-mobile-toggle"
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((v) => !v)}
            >
              {mobileOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen ? (
          <div
            style={{
              borderTop: '1px solid var(--fq-border-subtle)',
              background: 'var(--fq-bg-surface)',
              padding: '16px 24px 24px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Link to={to('/demo')} className="fq-nav-link">{dict.nav.demo}</Link>
              <Link to={to('/features')} className="fq-nav-link">{dict.nav.platformItems.featuresTitle}</Link>
              <Link to={to('/architecture')} className="fq-nav-link">{dict.nav.platformItems.archTitle}</Link>
              <Link to={to('/developers')} className="fq-nav-link">{dict.nav.developerItems.ecosystemTitle}</Link>
              <Link to={to('/solutions/vn-sea')} className="fq-nav-link">{dict.nav.solutionItems.vnSeaTitle}</Link>
              <Link to={to('/solutions/enterprise')} className="fq-nav-link">{dict.nav.solutionItems.enterpriseTitle}</Link>
              <Link to={to('/cloud')} className="fq-nav-link">
                <span>{dict.nav.cloud}</span>
                <span className="fq-soon-tag">{dict.nav.soon}</span>
              </Link>
              <Link to={to('/pricing')} className="fq-nav-link">{dict.nav.pricing}</Link>
              <Link to={to('/security')} className="fq-nav-link">{dict.nav.security}</Link>
              <Link to={to('/roadmap')} className="fq-nav-link">{dict.nav.roadmap}</Link>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <a
                  href={SITE_CONFIG.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fq-btn fq-btn-secondary fq-btn-sm"
                  style={{ flex: 1 }}
                >
                  {dict.nav.github} ↗
                </a>
                <Link
                  to={to('/cloud')}
                  className="fq-btn fq-btn-primary fq-btn-sm"
                  style={{ flex: 1 }}
                >
                  {dict.common.joinWaitlist}
                </Link>
              </div>
            </div>
          </div>
        ) : null}
      </header>

      <main id="main-content" style={{ flex: 1 }}>
        {children}
      </main>

      <footer className="fq-footer">
        <div className="fq-container">
          <div className="fq-footer-grid">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <FerqoraBrand theme="light" size={26} />
              <p style={{ fontSize: '0.85rem', color: 'var(--fq-text-secondary)', maxWidth: '34ch' }}>
                {dict.footer.tagline}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <span className="fq-pill fq-pill-neutral">{VERIFIED_METRICS.license}</span>
                <span className="fq-pill fq-pill-emerald">{VERIFIED_METRICS.releaseTrack}</span>
              </div>
            </div>

            <div className="fq-footer-col">
              <h4>{dict.footer.productHeading}</h4>
              <div className="fq-footer-links">
                <Link to={to('/demo')}>{dict.nav.demo}</Link>
                <Link to={to('/features')}>{dict.nav.platformItems.featuresTitle}</Link>
                <Link to={to('/architecture')}>{dict.nav.platformItems.archTitle}</Link>
                <Link to={to('/solutions/vn-sea')}>{dict.nav.solutionItems.vnSeaTitle}</Link>
                <Link to={to('/solutions/enterprise')}>{dict.nav.solutionItems.enterpriseTitle}</Link>
              </div>
            </div>

            <div className="fq-footer-col">
              <h4>{dict.footer.developersHeading}</h4>
              <div className="fq-footer-links">
                <Link to={to('/developers')}>{dict.nav.developerItems.ecosystemTitle}</Link>
                <Link to={to('/roadmap')}>{dict.nav.developerItems.roadmapTitle}</Link>
                <a
                  href={`${SITE_CONFIG.githubDocsBase}/specs/openapi-v1.yaml`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  OpenAPI 3.1 Spec ({VERIFIED_METRICS.openApiOperations} ops) ↗
                </a>
                <a
                  href={`${SITE_CONFIG.githubDocsBase}/docs/38-self-hosted-community-edition-guide.md`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {dict.nav.developerItems.selfHostTitle} ↗
                </a>
              </div>
            </div>

            <div className="fq-footer-col">
              <h4>{dict.footer.cloudHeading}</h4>
              <div className="fq-footer-links">
                <Link to={to('/cloud')}>
                  FERQORA Cloud ({dict.common.comingSoon})
                </Link>
                <Link to={to('/pricing')}>{dict.nav.pricing}</Link>
                <Link to={to('/security')}>{dict.nav.platformItems.securityTitle}</Link>
                <a
                  href={`${SITE_CONFIG.githubDocsBase}/SECURITY.md`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  SECURITY.md ↗
                </a>
              </div>
            </div>

            <div className="fq-footer-col">
              <h4>{dict.footer.communityHeading}</h4>
              <div className="fq-footer-links">
                <a href={SITE_CONFIG.githubUrl} target="_blank" rel="noopener noreferrer">
                  GitHub Repository ↗
                </a>
                <a
                  href={`${SITE_CONFIG.githubDocsBase}/CONTRIBUTING.md`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Contributing (DCO 1.1) ↗
                </a>
                <a
                  href={`${SITE_CONFIG.githubDocsBase}/GOVERNANCE.md`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Governance &amp; LTS ↗
                </a>
                <a
                  href={`${SITE_CONFIG.githubDocsBase}/LICENSE`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Apache-2.0 License ↗
                </a>
              </div>
            </div>
          </div>

          <div className="fq-footer-bottom">
            <span>© {new Date().getFullYear()} {dict.footer.copyright}</span>
            <span className="fq-mono" style={{ fontSize: '0.75rem' }}>
              {dict.footer.previewDisclaimer}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};
