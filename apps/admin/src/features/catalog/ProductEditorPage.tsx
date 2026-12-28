import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ImagePlus, Plus, Save, Trash2, Upload } from 'lucide-react';
import type { AdminCategoryItem, Product } from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useAdminI18n } from '../i18n/AdminI18nContext';
import { useToast } from '../../components/ToastContext';
import { createIdempotencyKey, extractApiError, type FormattedApiError } from '../../lib/sdk';
import { formatMoney, parseMoneyToMinor } from '../../lib/money';
import { Badge, ErrorBanner, LoadingSkeleton, PageHeader, StatusBadge } from '../../components/ui';

interface DraftVariant {
  sku: string;
  title: string;
  priceInput: string;
  weightGrams: string;
  requiresShipping: boolean;
  trackInventory: boolean;
  allowBackorder: boolean;
}

export const ProductEditorPage: React.FC = () => {
  const { productId } = useParams<{ productId: string }>();
  const isNew = !productId || productId === 'new';
  const navigate = useNavigate();
  const { client, user } = useAuth();
  const { locale } = useAdminI18n();
  const isVi = locale === 'vi-VN';
  const { pushToast } = useToast();
  const currency = user?.store_currency ?? 'USD';
  const [uploadingImage, setUploadingImage] = useState(false);

  const [product, setProduct] = useState<Product | null>(null);
  const [categories, setCategories] = useState<readonly AdminCategoryItem[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<FormattedApiError | null>(null);

  const [title, setTitle] = useState('');
  const [handle, setHandle] = useState('');
  const [descriptionHtml, setDescriptionHtml] = useState('');
  const [status, setStatus] = useState('active');
  const [taxClass, setTaxClass] = useState('standard');
  const [variants, setVariants] = useState<DraftVariant[]>([
    {
      sku: '',
      title: 'Default',
      priceInput: '49.00',
      weightGrams: '250',
      requiresShipping: true,
      trackInventory: true,
      allowBackorder: false,
    },
  ]);

  // Media & attribute forms for existing product
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaMime, setMediaMime] = useState('image/webp');
  const [mediaAlt, setMediaAlt] = useState('');
  const [mediaByteSize, setMediaByteSize] = useState<number>(1024);
  const [mediaSha256, setMediaSha256] = useState<string>('');
  const [mediaStorageKey, setMediaStorageKey] = useState<string>('');
  const [attrKey, setAttrKey] = useState('');
  const [attrValue, setAttrValue] = useState('');

  // Persisted variant CRUD state (existing product)
  const [newVarSku, setNewVarSku] = useState('');
  const [newVarTitle, setNewVarTitle] = useState('');
  const [newVarPrice, setNewVarPrice] = useState('49.00');
  const [newVarWeight, setNewVarWeight] = useState('250');
  const [editingVariantId, setEditingVariantId] = useState<string | null>(null);
  const [editVarTitle, setEditVarTitle] = useState('');
  const [editVarPrice, setEditVarPrice] = useState('');

  const load = useCallback(async () => {
    try {
      const catRes = await client.adminListCategories({ limit: 100 });
      setCategories(catRes.items);
    } catch {
      // Categories list optional if permission limited
    }
    if (isNew || !productId) return;
    setLoading(true);
    setError(null);
    try {
      const p = await client.adminGetProduct(productId);
      setProduct(p);
      setTitle(p.title);
      setHandle(p.handle);
      setDescriptionHtml(p.description_html ?? '');
      setStatus(p.status);
      const existingCatIds = (p.categories ?? []).map((c) => c.id);
      if (existingCatIds.length > 0) {
        setSelectedCategoryIds(existingCatIds);
      }
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client, isNew, productId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      if (isNew) {
        const parsedVariants = variants.map((v) => {
          const minor = parseMoneyToMinor(v.priceInput, currency);
          if (minor === null || minor < 0) {
            throw new Error(`Invalid price '${v.priceInput}' for SKU '${v.sku}'`);
          }
          return {
            sku: v.sku.trim(),
            title: v.title.trim() || 'Default',
            price: { amount_minor: minor, currency },
            requires_shipping: v.requiresShipping,
            track_inventory: v.trackInventory,
            allow_backorder: v.allowBackorder,
            weight_grams: Math.max(0, Number.parseInt(v.weightGrams || '0', 10) || 0),
          };
        });

        const created = await client.adminCreateProduct(createIdempotencyKey('prod'), {
          title: title.trim(),
          handle: handle.trim().toLowerCase(),
          description_html: descriptionHtml.trim() || null,
          status,
          tax_class: taxClass,
          variants: parsedVariants,
        });

        if (selectedCategoryIds.length > 0) {
          await client.adminAssociateProductCategories(created.id, {
            category_ids: selectedCategoryIds,
          });
        }
        pushToast(`Product "${created.title}" created.`, 'success');
        navigate(`/products/${created.id}`, { replace: true });
      } else if (product) {
        const updated = await client.adminUpdateProduct(product.id, {
          title: title.trim(),
          handle: handle.trim().toLowerCase(),
          description_html: descriptionHtml.trim() || null,
          status,
          expected_version: product.version ?? 1,
        });
        setProduct(updated);
        pushToast(`Product "${updated.title}" saved (version ${updated.version ?? 1}).`, 'success');
      }
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleAddMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product || !mediaUrl.trim()) return;
    setError(null);
    try {
      let digest = mediaSha256.trim();
      if (digest.length !== 64 && typeof crypto !== 'undefined' && crypto.subtle) {
        const encoded = new TextEncoder().encode(mediaUrl.trim());
        const hashBuf = await crypto.subtle.digest('SHA-256', encoded);
        digest = Array.from(new Uint8Array(hashBuf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      }
      await client.adminAddProductMedia(product.id, {
        storage_key: mediaStorageKey.trim() || `products/${product.id}/${Date.now()}.webp`,
        public_url: mediaUrl.trim(),
        mime_type: mediaMime as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif',
        byte_size: Math.max(1, mediaByteSize),
        alt_text: mediaAlt.trim() || product.title,
        sha256_hex: digest.length === 64 ? digest : 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      });
      setMediaUrl('');
      setMediaAlt('');
      setMediaSha256('');
      setMediaStorageKey('');
      setMediaByteSize(1024);
      pushToast('Product media added.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const handleSetAttribute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product || !attrKey.trim()) return;
    setError(null);
    try {
      await client.adminSetProductAttributes(product.id, {
        attributes: [{ attribute_id: attrKey.trim(), value_text: attrValue.trim() }],
      });
      setAttrKey('');
      setAttrValue('');
      pushToast('Product attribute saved.', 'success');
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const handleSaveCategories = async () => {
    if (!product) return;
    setError(null);
    try {
      await client.adminAssociateProductCategories(product.id, {
        category_ids: selectedCategoryIds,
      });
      pushToast('Product categories updated.', 'success');
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const handleDeleteProduct = async () => {
    if (!product) return;
    setError(null);
    try {
      await client.adminDeleteProduct(product.id);
      pushToast(`Product "${product.title}" archived/deleted.`, 'default');
      navigate('/products', { replace: true });
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const handleAddPersistedVariant = async () => {
    if (!product || !newVarSku.trim()) return;
    const minor = parseMoneyToMinor(newVarPrice, currency);
    if (minor === null || minor < 0) {
      setError(extractApiError(new Error('Variant price must be a valid non-negative amount')));
      return;
    }
    setError(null);
    try {
      await client.adminCreateProductVariant(product.id, {
        sku: newVarSku.trim(),
        title: newVarTitle.trim() || 'Variant',
        price_minor: minor,
        currency,
        weight_grams: Math.max(0, Number.parseInt(newVarWeight || '0', 10) || 0),
        requires_shipping: true,
        track_inventory: true,
      });
      setNewVarSku('');
      setNewVarTitle('');
      pushToast('Variant added to product.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const handleSaveVariantEdit = async (variantId: string) => {
    if (!product) return;
    const minor = parseMoneyToMinor(editVarPrice, currency);
    if (minor === null || minor < 0) {
      setError(extractApiError(new Error('Variant price must be a valid non-negative amount')));
      return;
    }
    setError(null);
    try {
      await client.adminUpdateProductVariant(product.id, variantId, {
        title: editVarTitle.trim() || undefined,
        price_minor: minor,
        currency,
      });
      setEditingVariantId(null);
      pushToast('Variant updated.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const handleDeleteVariant = async (variantId: string, sku: string) => {
    if (!product) return;
    setError(null);
    try {
      await client.adminDeleteProductVariant(product.id, variantId);
      pushToast(`Variant "${sku}" deleted.`, 'default');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  return (
    <div className="stack-lg">
      <PageHeader
        title={isNew ? 'Create Product' : product?.title ?? 'Edit Product'}
        subtitle={
          isNew
            ? 'Define product metadata, variants, pricing in integer minor units, and shipping rules.'
            : `Optimistic lock version: ${product?.version ?? 1}`
        }
        actions={
          <div className="row">
            {product && <StatusBadge status={product.status} />}
            {product && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => void handleDeleteProduct()}
              >
                <Trash2 size={14} aria-hidden="true" />
                Delete Product
              </button>
            )}
            <Link to="/products" className="btn btn-secondary btn-sm">
              <ArrowLeft size={14} aria-hidden="true" />
              Back to Products
            </Link>
          </div>
        }
      />

      <ErrorBanner error={error} />

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : (
        <div className="grid-main-aside">
          <form className="stack-md" onSubmit={onSubmit}>
            <div className="card stack-md">
              <h2 className="card-title">General Information</h2>
              <div className="grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="prod-title">
                    Product Title
                  </label>
                  <input
                    id="prod-title"
                    className="input"
                    value={title}
                    onChange={(e) => {
                      const v = e.target.value;
                      setTitle(v);
                      if (isNew && !handle) {
                        setHandle(
                          v
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, '-')
                            .replace(/^-|-$/g, '')
                        );
                      }
                    }}
                    placeholder="Merino Wool Travel Hoodie"
                    required
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="prod-handle">
                    URL Handle
                  </label>
                  <input
                    id="prod-handle"
                    className="input mono"
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                    placeholder="merino-wool-travel-hoodie"
                    required
                  />
                </div>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="prod-desc">
                  Description (Sanitized HTML)
                </label>
                <textarea
                  id="prod-desc"
                  className="textarea"
                  value={descriptionHtml}
                  onChange={(e) => setDescriptionHtml(e.target.value)}
                  placeholder="<p>Crafted from 100% Australian merino wool.</p>"
                />
              </div>

              <div className="grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="prod-status">
                    Publication Status
                  </label>
                  <select
                    id="prod-status"
                    className="select"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    <option value="draft">Draft</option>
                    <option value="active">Active (Published)</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>

                {isNew && (
                  <div className="field">
                    <label className="field-label" htmlFor="prod-tax-class">
                      Tax Class
                    </label>
                    <select
                      id="prod-tax-class"
                      className="select"
                      value={taxClass}
                      onChange={(e) => setTaxClass(e.target.value)}
                    >
                      <option value="standard">Standard</option>
                      <option value="reduced">Reduced</option>
                      <option value="zero">Zero-Rated</option>
                      <option value="exempt">Exempt</option>
                    </select>
                  </div>
                )}
              </div>
            </div>

            {isNew ? (
              <div className="card stack-md">
                <div className="row-between">
                  <h2 className="card-title">Variants ({currency})</h2>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      setVariants((prev) => [
                        ...prev,
                        {
                          sku: '',
                          title: `Variant ${prev.length + 1}`,
                          priceInput: '49.00',
                          weightGrams: '250',
                          requiresShipping: true,
                          trackInventory: true,
                          allowBackorder: false,
                        },
                      ])
                    }
                  >
                    <Plus size={14} aria-hidden="true" />
                    Add Variant
                  </button>
                </div>

                {variants.map((v, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: 14,
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                    className="stack-sm"
                  >
                    <div className="row-between">
                      <strong>Variant #{idx + 1}</strong>
                      {variants.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          Remove
                        </button>
                      )}
                    </div>
                    <div className="grid-3">
                      <div className="field">
                        <label className="field-label" htmlFor={`v-sku-${idx}`}>
                          SKU
                        </label>
                        <input
                          id={`v-sku-${idx}`}
                          className="input mono"
                          value={v.sku}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, sku: e.target.value } : item))
                            )
                          }
                          placeholder="MW-HOOD-M"
                          required
                        />
                      </div>
                      <div className="field">
                        <label className="field-label" htmlFor={`v-title-${idx}`}>
                          Variant Title
                        </label>
                        <input
                          id={`v-title-${idx}`}
                          className="input"
                          value={v.title}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, title: e.target.value } : item
                              )
                            )
                          }
                          required
                        />
                      </div>
                      <div className="field">
                        <label className="field-label" htmlFor={`v-price-${idx}`}>
                          Price ({currency})
                        </label>
                        <input
                          id={`v-price-${idx}`}
                          className="input mono"
                          value={v.priceInput}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, priceInput: e.target.value } : item
                              )
                            )
                          }
                          required
                        />
                      </div>
                    </div>
                    <div className="row">
                      <div className="field" style={{ width: 140 }}>
                        <label className="field-label" htmlFor={`v-wt-${idx}`}>
                          Weight (grams)
                        </label>
                        <input
                          id={`v-wt-${idx}`}
                          type="number"
                          min={0}
                          className="input mono"
                          value={v.weightGrams}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, weightGrams: e.target.value } : item
                              )
                            )
                          }
                        />
                      </div>
                      <label className="row" style={{ marginTop: 18 }}>
                        <input
                          type="checkbox"
                          checked={v.requiresShipping}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, requiresShipping: e.target.checked } : item
                              )
                            )
                          }
                        />
                        <span>Physical (Requires Shipping)</span>
                      </label>
                      <label className="row" style={{ marginTop: 18 }}>
                        <input
                          type="checkbox"
                          checked={v.trackInventory}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, trackInventory: e.target.checked } : item
                              )
                            )
                          }
                        />
                        <span>Track Inventory</span>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            ) : product ? (
              <div className="card stack-md">
                <h2 className="card-title">Persisted Variants ({product.variants.length})</h2>
                {product.variants.map((v) => (
                  <div
                    key={v.id}
                    className="stack-xs"
                    style={{
                      padding: 12,
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <div>
                        <div className="mono" style={{ fontWeight: 600 }}>
                          {v.sku}
                        </div>
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                          {v.title} &bull; ID: <span className="mono">{v.id}</span>
                        </div>
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        <span className="num" style={{ fontWeight: 700 }}>
                          {formatMoney(v.price.amount_minor, v.price.currency)}
                        </span>
                        <Badge variant={(v.available_quantity ?? 0) > 0 ? 'success' : 'warning'}>
                          {v.available_quantity ?? 0} avail
                        </Badge>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setEditingVariantId(v.id);
                            setEditVarTitle(v.title);
                            setEditVarPrice(
                              v.price.currency === 'VND' || v.price.currency === 'JPY'
                                ? String(v.price.amount_minor)
                                : (v.price.amount_minor / 100).toFixed(2)
                            );
                          }}
                        >
                          Edit
                        </button>
                        {product.variants.length > 1 && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            aria-label={`Delete variant ${v.sku}`}
                            onClick={() => void handleDeleteVariant(v.id, v.sku)}
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                    {editingVariantId === v.id && (
                      <div className="row" style={{ gap: 8, flexWrap: 'wrap', paddingTop: 6 }}>
                        <input
                          className="input"
                          style={{ flex: 1, minWidth: 140 }}
                          value={editVarTitle}
                          onChange={(e) => setEditVarTitle(e.target.value)}
                          placeholder="Variant title"
                        />
                        <input
                          className="input mono"
                          style={{ width: 130 }}
                          value={editVarPrice}
                          onChange={(e) => setEditVarPrice(e.target.value)}
                          placeholder={`Price (${currency})`}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void handleSaveVariantEdit(v.id)}
                        >
                          Save Variant
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setEditingVariantId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                ))}

                <div
                  className="stack-xs"
                  style={{
                    paddingTop: 12,
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <strong style={{ fontSize: '0.88rem' }}>Add New Variant</strong>
                  <div className="grid-3">
                    <input
                      className="input mono"
                      value={newVarSku}
                      onChange={(e) => setNewVarSku(e.target.value)}
                      placeholder="SKU (e.g. HOOD-XL-BLK)"
                    />
                    <input
                      className="input"
                      value={newVarTitle}
                      onChange={(e) => setNewVarTitle(e.target.value)}
                      placeholder="Title (e.g. Black / XL)"
                    />
                    <input
                      className="input mono"
                      value={newVarPrice}
                      onChange={(e) => setNewVarPrice(e.target.value)}
                      placeholder={`Price (${currency})`}
                    />
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    <input
                      type="number"
                      min={0}
                      className="input mono"
                      style={{ width: 140 }}
                      value={newVarWeight}
                      onChange={(e) => setNewVarWeight(e.target.value)}
                      placeholder="Weight (g)"
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void handleAddPersistedVariant()}
                    >
                      <Plus size={14} aria-hidden="true" />
                      Add Variant
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Save size={16} aria-hidden="true" />
                {saving ? 'Saving...' : isNew ? 'Create Product' : 'Save Changes'}
              </button>
            </div>
          </form>

          <aside className="stack-md">
            <div className="card stack-sm">
              <h2 className="card-title">Categories</h2>
              {categories.length === 0 ? (
                <p className="field-hint">
                  No categories yet. <Link to="/categories">Create one</Link>.
                </p>
              ) : (
                <>
                  {categories.map((c) => (
                    <label key={c.id} className="row">
                      <input
                        type="checkbox"
                        checked={selectedCategoryIds.includes(c.id)}
                        onChange={(e) =>
                          setSelectedCategoryIds((prev) =>
                            e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                          )
                        }
                      />
                      <span>{c.name}</span>
                    </label>
                  ))}
                  {!isNew && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void handleSaveCategories()}
                    >
                      Save Category Links
                    </button>
                  )}
                </>
              )}
            </div>

            {!isNew && product && (
              <>
                <form className="card stack-sm" onSubmit={handleAddMedia}>
                  <h2 className="card-title">{isVi ? 'Ảnh sản phẩm (Tải lên hoặc dán URL)' : 'Attach Media'}</h2>
                  <div className="field">
                    <label className="field-label" htmlFor="media-file-upload">
                      <Upload size={13} aria-hidden="true" style={{ marginRight: 4 }} />
                      {isVi ? 'Tải ảnh trực tiếp từ máy / điện thoại (PNG, JPG, WebP)' : 'Upload image directly from device (PNG, JPG, WebP)'}
                    </label>
                    <input
                      id="media-file-upload"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="input"
                      disabled={uploadingImage}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file || typeof client.adminUploadMedia !== 'function') return;
                        setUploadingImage(true);
                        setError(null);
                        try {
                          const dataUrl = await new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onload = () => resolve(String(reader.result ?? ''));
                            reader.onerror = () => reject(new Error('Failed to read file'));
                            reader.readAsDataURL(file);
                          });
                          const uploaded = await client.adminUploadMedia({
                            filename: file.name,
                            content_base64: dataUrl,
                          });
                          setMediaUrl(uploaded.public_url);
                          setMediaMime(uploaded.mime_type);
                          setMediaByteSize(uploaded.size_bytes);
                          setMediaSha256(uploaded.sha256);
                          setMediaStorageKey(`media/${uploaded.id}/${uploaded.filename}`);
                          if (!mediaAlt.trim()) setMediaAlt(file.name);
                          pushToast(
                            isVi
                              ? `Đã tải ảnh "${uploaded.filename}" thành công!`
                              : `Uploaded "${uploaded.filename}" cleanly!`,
                            'success'
                          );
                        } catch (err) {
                          setError(extractApiError(err));
                        } finally {
                          setUploadingImage(false);
                        }
                      }}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="media-url">
                      {isVi ? 'Đường dẫn ảnh (URL)' : 'HTTPS Media URL'}
                    </label>
                    <input
                      id="media-url"
                      className="input"
                      placeholder="https://cdn.ferqora.app/img/hoodie.webp"
                      value={mediaUrl}
                      onChange={(e) => setMediaUrl(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="media-mime">
                      Allowed MIME Type
                    </label>
                    <select
                      id="media-mime"
                      className="select"
                      value={mediaMime}
                      onChange={(e) => setMediaMime(e.target.value)}
                    >
                      <option value="image/webp">image/webp</option>
                      <option value="image/jpeg">image/jpeg</option>
                      <option value="image/png">image/png</option>
                      <option value="image/avif">image/avif</option>
                    </select>
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="media-alt">
                      Alt Text (WCAG)
                    </label>
                    <input
                      id="media-alt"
                      className="input"
                      value={mediaAlt}
                      onChange={(e) => setMediaAlt(e.target.value)}
                      placeholder="Front studio shot of Merino Hoodie"
                    />
                  </div>
                  <button type="submit" className="btn btn-secondary btn-sm">
                    <ImagePlus size={14} aria-hidden="true" />
                    Add Media Asset
                  </button>
                  {product.media && product.media.length > 0 && (
                    <div className="stack-xs" style={{ marginTop: 8 }}>
                      <span className="field-hint">Attached Media ({product.media.length})</span>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                        {product.media.map((m) => (
                          <div key={m.id} style={{ border: '1px solid var(--border-subtle)', borderRadius: 6, padding: 4, textAlign: 'center' }}>
                            <img src={m.url} alt={m.alt_text ?? product.title} style={{ width: '100%', height: 56, objectFit: 'cover', borderRadius: 4 }} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </form>

                <form className="card stack-sm" onSubmit={handleSetAttribute}>
                  <h2 className="card-title">Typed Attributes</h2>
                  <div className="field">
                    <label className="field-label" htmlFor="attr-k">
                      Attribute Code
                    </label>
                    <input
                      id="attr-k"
                      className="input mono"
                      value={attrKey}
                      onChange={(e) => setAttrKey(e.target.value)}
                      placeholder="material"
                      required
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="attr-v">
                      Value
                    </label>
                    <input
                      id="attr-v"
                      className="input"
                      value={attrValue}
                      onChange={(e) => setAttrValue(e.target.value)}
                      placeholder="100% Merino Wool"
                      required
                    />
                  </div>
                  <button type="submit" className="btn btn-secondary btn-sm">
                    Save Attribute
                  </button>
                </form>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
