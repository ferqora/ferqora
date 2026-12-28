import React, { useCallback, useEffect, useState } from 'react';
import { Layers, Pencil, Plus, Trash2 } from 'lucide-react';
import type { AdminCategoryItem, ProductCollectionView } from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/ToastContext';
import { extractApiError, type FormattedApiError } from '../../lib/sdk';
import { hasPermission } from '../../lib/permissions';
import {
  Badge,
  ErrorBanner,
  LoadingSkeleton,
  Modal,
  PageHeader,
  ResponsiveTable,
} from '../../components/ui';

export const CategoriesPage: React.FC = () => {
  const { client, user } = useAuth();
  const { pushToast } = useToast();
  const [tab, setTab] = useState<'categories' | 'collections'>('categories');
  const [items, setItems] = useState<readonly AdminCategoryItem[]>([]);
  const [collections, setCollections] = useState<readonly ProductCollectionView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FormattedApiError | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editCat, setEditCat] = useState<AdminCategoryItem | null>(null);
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [saving, setSaving] = useState(false);

  const [colOpen, setColOpen] = useState(false);
  const [colTitle, setColTitle] = useState('');
  const [colHandle, setColHandle] = useState('');
  const [colDesc, setColDesc] = useState('');

  const canWrite = hasPermission(user?.permissions, 'catalog.write');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, colRes] = await Promise.all([
        client.adminListCategories({ limit: 100 }),
        typeof client.adminListCollections === 'function'
          ? client.adminListCollections().catch(() => ({ items: [] as ProductCollectionView[] }))
          : Promise.resolve({ items: [] as ProductCollectionView[] }),
      ]);
      setItems(res.items);
      setCollections(colRes.items);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const onSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (editCat) {
        await client.adminUpdateCategory(editCat.id, {
          name: name.trim(),
          description: description.trim() || undefined,
          image_url: imageUrl.trim() || undefined,
        });
        pushToast(`Category "${name.trim()}" updated.`, 'success');
      } else {
        const created = await client.adminCreateCategory({
          name: name.trim(),
          handle: handle.trim().toLowerCase(),
          description: description.trim() || null,
        });
        if (imageUrl.trim() && typeof client.adminUpdateCategory === 'function') {
          await client.adminUpdateCategory(created.id, { image_url: imageUrl.trim() });
        }
        pushToast(`Category "${created.name}" created.`, 'success');
      }
      setModalOpen(false);
      setEditCat(null);
      setName('');
      setHandle('');
      setDescription('');
      setImageUrl('');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const onCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await client.adminCreateCollection({
        handle: colHandle.trim().toLowerCase(),
        title: colTitle.trim(),
        description: colDesc.trim() || undefined,
      });
      setColOpen(false);
      setColTitle('');
      setColHandle('');
      setColDesc('');
      pushToast('Collection created.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack-lg">
      <PageHeader
        title="Categories & Collections"
        subtitle="Organize products into storefront categories, curated collections, and taxonomy trees."
        actions={
          canWrite ? (
            <div className="row">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setColOpen(true)}>
                <Layers size={14} aria-hidden="true" />
                New Collection
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setEditCat(null);
                  setName('');
                  setHandle('');
                  setDescription('');
                  setImageUrl('');
                  setModalOpen(true);
                }}
              >
                <Plus size={14} aria-hidden="true" />
                New Category
              </button>
            </div>
          ) : null
        }
      />

      <div className="tabs" role="tablist">
        <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'categories'} onClick={() => setTab('categories')}>
          Categories ({items.length})
        </button>
        <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'collections'} onClick={() => setTab('collections')}>
          Collections ({collections.length})
        </button>
      </div>

      <ErrorBanner error={error} onRetry={() => void load()} />

      <div className="card">
        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : tab === 'categories' ? (
          <ResponsiveTable
            rows={items}
            rowKey={(c) => c.id}
            emptyTitle="No categories created"
            emptyDescription="Create product categories to organize your catalog and storefront navigation."
            columns={[
              { key: 'name', header: 'Name', render: (c) => <strong>{c.name}</strong> },
              { key: 'handle', header: 'Handle', render: (c) => <span className="mono">/{c.handle}</span> },
              { key: 'desc', header: 'Description', render: (c) => c.description ?? '-' },
              {
                key: 'active',
                header: 'Status',
                render: (c) => (
                  <Badge variant={c.active ? 'success' : 'neutral'}>
                    {c.active ? 'Active' : 'Inactive'}
                  </Badge>
                ),
              },
              {
                key: 'act',
                header: 'Actions',
                align: 'right',
                render: (c) =>
                  canWrite ? (
                    <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditCat(c);
                          setName(c.name);
                          setHandle(c.handle);
                          setDescription(c.description ?? '');
                          setImageUrl((c as AdminCategoryItem & { image_url?: string | null }).image_url ?? '');
                          setModalOpen(true);
                        }}
                      >
                        <Pencil size={13} aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={async () => {
                          await client.adminDeleteCategory(c.id);
                          pushToast(`Category "${c.name}" deleted.`, 'success');
                          await load();
                        }}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                  ) : null,
              },
            ]}
          />
        ) : (
          <ResponsiveTable
            rows={collections}
            rowKey={(c) => c.id}
            emptyTitle="No collections created"
            emptyDescription="Create curated collections (e.g. Seasonal Drops, Essentials) for editorial storefront merchandising."
            columns={[
              { key: 'title', header: 'Collection', render: (c) => <strong>{c.title}</strong> },
              { key: 'handle', header: 'Handle', render: (c) => <span className="mono">/{c.handle}</span> },
              { key: 'count', header: 'Products', align: 'right', render: (c) => <Badge variant="neutral">{c.product_count}</Badge> },
              {
                key: 'act',
                header: 'Actions',
                align: 'right',
                render: (c) =>
                  canWrite ? (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={async () => {
                        await client.adminDeleteCollection(c.id);
                        pushToast(`Collection "${c.title}" deleted.`, 'success');
                        await load();
                      }}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      Delete
                    </button>
                  ) : null,
              },
            ]}
          />
        )}
      </div>

      <Modal open={modalOpen} title={editCat ? 'Edit Category' : 'Create Category'} onClose={() => setModalOpen(false)}>
        <form className="stack-md" onSubmit={onSaveCategory}>
          <div className="field">
            <label className="field-label" htmlFor="cat-name">Category Name</label>
            <input
              id="cat-name"
              className="input"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!editCat && !handle) {
                  setHandle(
                    e.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, '')
                  );
                }
              }}
              placeholder="Outerwear"
              required
            />
          </div>
          {!editCat && (
            <div className="field">
              <label className="field-label" htmlFor="cat-handle">Handle</label>
              <input id="cat-handle" className="input mono" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="outerwear" required />
            </div>
          )}
          <div className="field">
            <label className="field-label" htmlFor="cat-desc">Description</label>
            <textarea id="cat-desc" className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="cat-img">Cover Image URL (optional)</label>
            <input id="cat-img" className="input mono" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://..." />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : editCat ? 'Save Category' : 'Create Category'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={colOpen} title="Create Product Collection" onClose={() => setColOpen(false)}>
        <form className="stack-md" onSubmit={onCreateCollection}>
          <label className="field">
            <span className="field-label">Collection Title</span>
            <input
              className="input"
              value={colTitle}
              onChange={(e) => {
                setColTitle(e.target.value);
                if (!colHandle) {
                  setColHandle(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
                }
              }}
              placeholder="Summer 2026"
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Handle</span>
            <input className="input mono" value={colHandle} onChange={(e) => setColHandle(e.target.value)} placeholder="summer-2026" required />
          </label>
          <label className="field">
            <span className="field-label">Description</span>
            <textarea className="textarea" value={colDesc} onChange={(e) => setColDesc(e.target.value)} />
          </label>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setColOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>Create Collection</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
