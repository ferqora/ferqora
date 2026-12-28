import React, { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Plus, Radio, RefreshCw, Trash2 } from 'lucide-react';
import type { ApiKeyView, SalesChannelView } from '@ferqora/sdk';
import { Badge, PageHeader, ResponsiveTable, StatusBadge } from '../../components/ui';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/ToastContext';

type TabKey = 'channels' | 'api_keys';

export const SalesChannelsApiKeysPage: React.FC = () => {
  const { client, user, ensureStepUp } = useAuth();
  const { pushToast } = useToast();
  const [tab, setTab] = useState<TabKey>('channels');
  const [channels, setChannels] = useState<readonly SalesChannelView[]>([]);
  const [apiKeys, setApiKeys] = useState<readonly ApiKeyView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create channel state
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [channelType, setChannelType] = useState('web_storefront');
  const [currency, setCurrency] = useState(user?.store_currency ?? 'USD');

  // Create API key state
  const [keyName, setKeyName] = useState('');
  const [keyType, setKeyType] = useState<'storefront_public' | 'integration_scoped' | 'admin_secret'>(
    'storefront_public'
  );
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>([]);
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [chRes, keyRes] = await Promise.all([
        client.adminListSalesChannels(),
        client.adminListApiKeys(),
      ]);
      setChannels(chRes.items ?? []);
      setApiKeys(keyRes.items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load sales channels and API keys');
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const onCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    setError(null);
    try {
      await client.adminCreateSalesChannel({
        code: code.trim().toLowerCase(),
        name: name.trim(),
        channel_type: channelType,
        default_currency: currency.trim().toUpperCase(),
      });
      setCode('');
      setName('');
      pushToast('Sales channel created.', 'success');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create sales channel');
    }
  };

  const onToggleChannel = async (ch: SalesChannelView) => {
    setError(null);
    try {
      await client.adminUpdateSalesChannel(ch.id, { active: !ch.active });
      pushToast(`Sales channel "${ch.name}" ${ch.active ? 'paused' : 'activated'}.`, 'success');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update sales channel');
    }
  };

  const onCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim()) return;
    const ok = await ensureStepUp(`creating ${keyType} API key`);
    if (!ok) return;
    setError(null);
    try {
      const created = await client.adminCreateApiKey({
        name: keyName.trim(),
        key_type: keyType,
        sales_channel_ids: selectedChannelIds,
      });
      setCreatedRawKey(created.raw_key);
      setKeyName('');
      setSelectedChannelIds([]);
      pushToast('API key created. Copy the raw key now, it will not be shown again.', 'success');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create API key');
    }
  };

  const onRevokeKey = async (key: ApiKeyView) => {
    const ok = await ensureStepUp(`revoking API key "${key.name}"`);
    if (!ok) return;
    setError(null);
    try {
      await client.adminRevokeApiKey(key.id);
      pushToast(`API key "${key.name}" revoked.`, 'default');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke API key');
    }
  };

  const toggleChannelSelection = (id: string) => {
    setSelectedChannelIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="stack-lg" data-testid="sales-channels-api-keys-page">
      <PageHeader
        title="Sales Channels & API Keys"
        subtitle="Manage multi-channel storefronts (Web, Mobile, POS, B2B) and scoped publishable or secret API keys."
        actions={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void loadAll()}
            disabled={loading}
          >
            <RefreshCw size={14} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'channels'}
          className={`tab ${tab === 'channels' ? 'active' : ''}`}
          onClick={() => setTab('channels')}
        >
          <Radio size={14} aria-hidden="true" />
          Sales Channels ({channels.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'api_keys'}
          className={`tab ${tab === 'api_keys' ? 'active' : ''}`}
          onClick={() => setTab('api_keys')}
        >
          <KeyRound size={14} aria-hidden="true" />
          API Keys ({apiKeys.length})
        </button>
      </div>

      {error && (
        <div className="banner banner-danger" role="alert">
          {error}
        </div>
      )}

      {tab === 'channels' && (
        <div className="stack-md">
          <form className="card stack-sm" onSubmit={onCreateChannel}>
            <h2 className="card-title">Create Sales Channel</h2>
            <div className="grid-2">
              <label className="field">
                <span className="field-label">Channel Code</span>
                <input
                  className="input mono"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="mobile-ios"
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Display Name</span>
                <input
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Mobile App (iOS & Android)"
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Channel Type</span>
                <select
                  className="select"
                  value={channelType}
                  onChange={(e) => setChannelType(e.target.value)}
                >
                  <option value="web_storefront">Web Storefront</option>
                  <option value="headless_api">Headless / Mobile API</option>
                  <option value="pos">POS Retail Counter</option>
                  <option value="b2b_portal">B2B Wholesale Portal</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Default Currency</span>
                <input
                  className="input mono"
                  maxLength={3}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                />
              </label>
            </div>
            <div>
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={14} aria-hidden="true" />
                Create Channel
              </button>
            </div>
          </form>

          <div className="card">
            <ResponsiveTable
              rows={channels}
              rowKey={(c) => c.id}
              emptyTitle="No sales channels yet"
              emptyDescription="Create your first sales channel above to scope publishable API keys and catalog visibility."
              columns={[
                {
                  key: 'name',
                  header: 'Channel',
                  render: (c) => (
                    <div>
                      <strong>{c.name}</strong>
                      <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {c.code}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'type',
                  header: 'Type',
                  render: (c) => <Badge variant="neutral">{c.channel_type}</Badge>,
                },
                {
                  key: 'currency',
                  header: 'Currency',
                  render: (c) => <code className="mono">{c.default_currency}</code>,
                },
                {
                  key: 'products',
                  header: 'Assigned Products',
                  align: 'right',
                  render: (c) => <span className="num">{c.product_count ?? 0}</span>,
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (c) => <StatusBadge status={c.active ? 'active' : 'disabled'} />,
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  align: 'right',
                  render: (c) => (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void onToggleChannel(c)}
                    >
                      {c.active ? 'Pause' : 'Activate'}
                    </button>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'api_keys' && (
        <div className="stack-md">
          {createdRawKey && (
            <div className="banner banner-info row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong>One-Time API Key Secret:</strong>{' '}
                <code className="mono" data-testid="created-api-key">
                  {createdRawKey}
                </code>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(createdRawKey);
                  pushToast('API key copied to clipboard.', 'success');
                }}
              >
                <Copy size={13} aria-hidden="true" />
                Copy Key
              </button>
            </div>
          )}

          <form className="card stack-sm" onSubmit={onCreateApiKey}>
            <h2 className="card-title">Generate Scoped API Key</h2>
            <div className="grid-2">
              <label className="field">
                <span className="field-label">Key Name</span>
                <input
                  className="input"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  placeholder="Headless Next.js Storefront Key"
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Key Type</span>
                <select
                  className="select"
                  value={keyType}
                  onChange={(e) => setKeyType(e.target.value as typeof keyType)}
                >
                  <option value="storefront_public">Publishable Storefront Key (pk_live_...)</option>
                  <option value="integration_scoped">Scoped Integration Key (ik_live_...)</option>
                  <option value="admin_secret">Secret Admin Key (sk_live_...)</option>
                </select>
              </label>
            </div>
            {channels.length > 0 && (
              <div className="stack-xs">
                <span className="field-label">Link to Sales Channels (optional)</span>
                <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
                  {channels.map((ch) => (
                    <label key={ch.id} className="row" style={{ gap: 6, fontSize: '0.85rem' }}>
                      <input
                        type="checkbox"
                        checked={selectedChannelIds.includes(ch.id)}
                        onChange={() => toggleChannelSelection(ch.id)}
                      />
                      {ch.name}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div>
              <button type="submit" className="btn btn-primary btn-sm">
                <KeyRound size={14} aria-hidden="true" />
                Create API Key (Step-Up MFA)
              </button>
            </div>
          </form>

          <div className="card">
            <ResponsiveTable
              rows={apiKeys}
              rowKey={(k) => k.id}
              emptyTitle="No API keys created"
              emptyDescription="Generate a publishable storefront key or secret integration key above."
              columns={[
                {
                  key: 'name',
                  header: 'Key',
                  render: (k) => (
                    <div>
                      <strong>{k.name}</strong>
                      <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {k.key_prefix}***
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'type',
                  header: 'Type',
                  render: (k) => (
                    <Badge variant={k.key_type === 'storefront_public' ? 'success' : 'warning'}>
                      {k.key_type}
                    </Badge>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (k) => (
                    <StatusBadge status={k.revoked_at ? 'revoked' : 'active'} />
                  ),
                },
                {
                  key: 'created',
                  header: 'Created',
                  render: (k) => new Date(k.created_at).toLocaleDateString(),
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  align: 'right',
                  render: (k) =>
                    !k.revoked_at ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => void onRevokeKey(k)}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        Revoke
                      </button>
                    ) : (
                      <span className="text-muted">Revoked</span>
                    ),
                },
              ]}
            />
          </div>
        </div>
      )}
    </div>
  );
};
