import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, FileText, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import type { StorefrontCmsPageView } from '@ferqora/sdk';
import { PageHeader, ResponsiveTable, StatusBadge } from '../../components/ui';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/ToastContext';

export const CmsPagesPage: React.FC = () => {
  const { client } = useAuth();
  const { pushToast } = useToast();
  const [pages, setPages] = useState<readonly StorefrontCmsPageView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [handle, setHandle] = useState('');
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<'draft' | 'published' | 'archived'>('published');
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [bodyHtml, setBodyHtml] = useState('');

  const storefrontUrl = (
    (import.meta.env.VITE_STOREFRONT_URL as string | undefined) ??
    (import.meta.env.DEV ? 'http://127.0.0.1:5176' : '')
  ).replace(/\/+$/, '');

  const loadPages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await client.adminListCmsPages();
      setPages(res.items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load CMS pages');
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void loadPages();
  }, [loadPages]);

  const startEdit = (p: StorefrontCmsPageView) => {
    setHandle(p.handle);
    setTitle(p.title);
    setStatus(
      p.status === 'draft' || p.status === 'archived' ? p.status : 'published'
    );
    setSeoTitle(p.seo_title ?? '');
    setSeoDescription(p.seo_description ?? '');
    setBodyHtml(p.body_html);
  };

  const resetForm = () => {
    setHandle('');
    setTitle('');
    setStatus('published');
    setSeoTitle('');
    setSeoDescription('');
    setBodyHtml('');
  };

  const onSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handle.trim() || !title.trim()) return;
    setError(null);
    try {
      await client.adminUpsertCmsPage({
        handle: handle.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
        title: title.trim(),
        body_html: bodyHtml,
        status,
        seo_title: seoTitle.trim() || undefined,
        seo_description: seoDescription.trim() || undefined,
      });
      pushToast(`CMS page "${title.trim()}" saved.`, 'success');
      resetForm();
      await loadPages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save CMS page');
    }
  };

  const onDelete = async (p: StorefrontCmsPageView) => {
    setError(null);
    try {
      await client.adminDeleteCmsPage(p.id);
      pushToast(`CMS page "${p.title}" deleted.`, 'default');
      await loadPages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete CMS page');
    }
  };

  return (
    <div className="stack-lg" data-testid="cms-pages-page">
      <PageHeader
        title="Storefront Content & Policy Pages"
        subtitle="Author and publish About, Shipping Policy, Returns Policy, Terms, and custom landing pages rendered live at /pages/:handle."
        actions={
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={resetForm}>
              <Plus size={14} aria-hidden="true" />
              New Page
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void loadPages()}
              disabled={loading}
            >
              <RefreshCw size={14} aria-hidden="true" />
              Refresh
            </button>
          </div>
        }
      />

      {error && (
        <div className="banner banner-danger" role="alert">
          {error}
        </div>
      )}

      <form className="card stack-sm" onSubmit={onSave}>
        <div className="row" style={{ gap: 8 }}>
          <FileText size={16} aria-hidden="true" />
          <h2 className="card-title">{handle ? `Edit Page: /pages/${handle}` : 'Create CMS Page'}</h2>
        </div>
        <div className="grid-3">
          <label className="field">
            <span className="field-label">URL Handle</span>
            <input
              className="input mono"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="shipping-policy"
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Page Title</span>
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Shipping & Delivery Policy"
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Status</span>
            <select
              className="select"
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
            >
              <option value="published">Published (Live on Storefront)</option>
              <option value="draft">Draft (Hidden)</option>
              <option value="archived">Archived</option>
            </select>
          </label>
        </div>
        <div className="grid-2">
          <label className="field">
            <span className="field-label">SEO Title (optional)</span>
            <input
              className="input"
              value={seoTitle}
              onChange={(e) => setSeoTitle(e.target.value)}
              placeholder="Shipping & Delivery | Store Name"
            />
          </label>
          <label className="field">
            <span className="field-label">SEO Description (optional)</span>
            <input
              className="input"
              value={seoDescription}
              onChange={(e) => setSeoDescription(e.target.value)}
              placeholder="Summary shown in search engine results."
            />
          </label>
        </div>
        <label className="field">
          <span className="field-label">Page Content (Sanitized HTML / Text)</span>
          <textarea
            className="textarea mono"
            rows={7}
            value={bodyHtml}
            onChange={(e) => setBodyHtml(e.target.value)}
            placeholder="<h2>Shipping Times</h2><p>Orders ship within 1 to 2 business days.</p>"
            required
          />
        </label>
        <div className="row" style={{ gap: 8 }}>
          <button type="submit" className="btn btn-primary btn-sm">
            <Save size={14} aria-hidden="true" />
            Save Page
          </button>
        </div>
      </form>

      <div className="card">
        <ResponsiveTable
          rows={pages}
          rowKey={(p) => p.id}
          emptyTitle="No CMS pages published"
          emptyDescription="Create About, Shipping Policy, or Returns Policy pages above."
          columns={[
            {
              key: 'title',
              header: 'Title',
              render: (p) => (
                <div>
                  <strong>{p.title}</strong>
                  <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    /pages/{p.handle}
                  </div>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (p) => <StatusBadge status={p.status} />,
            },
            {
              key: 'updated',
              header: 'Updated',
              render: (p) => (p.updated_at ? new Date(p.updated_at).toLocaleDateString() : '-'),
            },
            {
              key: 'actions',
              header: 'Actions',
              align: 'right',
              render: (p) => (
                <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => startEdit(p)}
                  >
                    Edit
                  </button>
                  {p.status === 'published' && (
                    <a
                      href={`${storefrontUrl}/pages/${encodeURIComponent(p.handle)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-sm"
                    >
                      <ExternalLink size={13} aria-hidden="true" />
                      Preview
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => void onDelete(p)}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
};
