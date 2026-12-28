import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { StorefrontCmsPageView } from '@ferqora/sdk';
import { useI18n } from '../features/i18n/I18nContext';
import { useStorefront } from '../features/theme/ThemeContext';
import { EmptyState } from '../components/States';
import { htmlToPlainParagraphs } from '../lib/safeText';
import { applySeoMetadata } from '../lib/seo';

export default function CmsPage(): React.JSX.Element {
  const { handle } = useParams<{ handle: string }>();
  const { client, theme } = useStorefront();
  const { locale, localizePath } = useI18n();
  const isVi = locale.startsWith('vi');

  const [page, setPage] = useState<StorefrontCmsPageView | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!handle || typeof client.storefrontGetPage !== 'function') {
      setNotFound(true);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setNotFound(false);
    client
      .storefrontGetPage(handle)
      .then((res) => {
        if (!active) return;
        setPage(res);
        applySeoMetadata({
          title: `${res.seo_title || res.title} | ${theme.brandName}`,
          description: res.seo_description || res.title,
          canonicalPath: `/pages/${encodeURIComponent(res.handle)}`,
        });
      })
      .catch(() => {
        if (active) setNotFound(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client, handle, theme.brandName]);

  if (loading) {
    return (
      <div className="sf-card" aria-busy="true">
        <div className="sf-skeleton" style={{ height: 32, width: 260, marginBottom: 14 }} />
        <div className="sf-skeleton" style={{ height: 120, width: '100%' }} />
      </div>
    );
  }

  if (notFound || !page) {
    return (
      <EmptyState
        title={isVi ? 'Không tìm thấy trang nội dung' : 'Page not found'}
        description={isVi ? 'Trang này chưa được xuất bản hoặc không tồn tại.' : 'This content page does not exist or has not been published yet.'}
        action={
          <Link to={localizePath('/')} className="sf-btn sf-btn-primary">
            {isVi ? 'Về trang chủ' : 'Return Home'}
          </Link>
        }
      />
    );
  }

  const paragraphs = htmlToPlainParagraphs(page.body_html);

  return (
    <article className="sf-card" style={{ maxWidth: 820, margin: '0 auto' }} data-testid={`cms-page-${page.handle}`}>
      <nav className="sf-breadcrumbs" aria-label="Breadcrumb">
        <Link to={localizePath('/')}>{isVi ? 'Trang chủ' : 'Home'}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{page.title}</span>
      </nav>
      <h1 style={{ fontSize: 'clamp(24px, 3vw, 34px)', marginBottom: 16 }}>{page.title}</h1>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, lineHeight: 1.75, fontSize: 15 }}>
        {paragraphs.map((p, idx) => (
          <p key={idx} style={{ margin: 0 }}>
            {p}
          </p>
        ))}
      </div>
    </article>
  );
}
