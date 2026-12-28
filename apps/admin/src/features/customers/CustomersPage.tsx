import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, Eye, Plus, ShieldAlert, Trash2, Users, UserX } from 'lucide-react';
import type {
  AdminCustomerDetailResponse,
  AdminCustomerListItem,
  CustomerAddressView,
  CustomerGroupView,
  CustomerNoteView,
  CustomerStoreCreditView,
} from '@ferqora/sdk';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/ToastContext';
import { createIdempotencyKey, extractApiError, type FormattedApiError } from '../../lib/sdk';
import { formatDateTime, formatMoney, parseMoneyToMinor } from '../../lib/money';
import { hasPermission } from '../../lib/permissions';
import {
  Badge,
  ErrorBanner,
  LoadingSkeleton,
  Modal,
  PageHeader,
  ResponsiveTable,
  StatusBadge,
} from '../../components/ui';

export const CustomersPage: React.FC = () => {
  const { client, user, ensureStepUp } = useAuth();
  const { pushToast } = useToast();
  const canManage = hasPermission(user?.permissions, 'customers.manage');
  const storeCurrency = user?.store_currency ?? 'USD';

  const [tab, setTab] = useState<'customers' | 'groups'>('customers');
  const [items, setItems] = useState<readonly AdminCustomerListItem[]>([]);
  const [groups, setGroups] = useState<readonly CustomerGroupView[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FormattedApiError | null>(null);

  // Create customer modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newFirst, setNewFirst] = useState('');
  const [newLast, setNewLast] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Customer detail modal state
  const [detail, setDetail] = useState<AdminCustomerDetailResponse | null>(null);
  const [detailAddresses, setDetailAddresses] = useState<readonly CustomerAddressView[]>([]);
  const [detailNotes, setDetailNotes] = useState<readonly CustomerNoteView[]>([]);
  const [detailCredit, setDetailCredit] = useState<CustomerStoreCreditView | null>(null);
  const [creditKind, setCreditKind] = useState<'grant' | 'adjustment' | 'redeem'>('grant');
  const [creditAmountInput, setCreditAmountInput] = useState('10.00');
  const [creditNote, setCreditNote] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [assignGroupId, setAssignGroupId] = useState('');

  // Create group form
  const [groupCode, setGroupCode] = useState('');
  const [groupName, setGroupName] = useState('');

  const [confirmAnon, setConfirmAnon] = useState<AdminCustomerDetailResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, grpRes] = await Promise.all([
        client.adminListCustomers({
          limit: 50,
          ...(search.trim() ? { search: search.trim() } : {}),
        }),
        typeof client.adminListCustomerGroups === 'function'
          ? client.adminListCustomerGroups().catch(() => ({ items: [] as CustomerGroupView[] }))
          : Promise.resolve({ items: [] as CustomerGroupView[] }),
      ]);
      setItems(res.items);
      setGroups(grpRes.items);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [client, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const openDetail = async (id: string) => {
    setError(null);
    try {
      const [d, addrs, notes, credit] = await Promise.all([
        client.adminGetCustomer(id),
        typeof client.adminListCustomerAddresses === 'function'
          ? client.adminListCustomerAddresses(id).catch(() => ({ items: [] as CustomerAddressView[] }))
          : Promise.resolve({ items: [] as CustomerAddressView[] }),
        typeof client.adminListCustomerNotes === 'function'
          ? client.adminListCustomerNotes(id).catch(() => ({ items: [] as CustomerNoteView[] }))
          : Promise.resolve({ items: [] as CustomerNoteView[] }),
        typeof client.adminGetCustomerStoreCredit === 'function'
          ? client.adminGetCustomerStoreCredit(id, storeCurrency).catch(() => null)
          : Promise.resolve(null),
      ]);
      setDetail(d);
      setDetailAddresses(addrs.items);
      setDetailNotes(notes.items);
      setDetailCredit(credit);
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const onCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await client.adminCreateCustomer({
        email: newEmail.trim(),
        first_name: newFirst.trim() || undefined,
        last_name: newLast.trim() || undefined,
        phone: newPhone.trim() || undefined,
        password: newPassword.trim() || undefined,
      });
      setCreateOpen(false);
      setNewEmail('');
      setNewFirst('');
      setNewLast('');
      setNewPhone('');
      setNewPassword('');
      pushToast('Customer created.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const onRecordStoreCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const minor = parseMoneyToMinor(creditAmountInput, storeCurrency);
    if (minor === null || minor <= 0) {
      pushToast('Enter a positive amount for store credit.', 'danger');
      return;
    }
    const ok = await ensureStepUp(`recording store credit for ${detail.email}`);
    if (!ok) return;
    setError(null);
    try {
      const delta = creditKind === 'redeem' ? -minor : minor;
      await client.adminRecordCustomerStoreCredit(
        detail.id,
        {
          entry_kind: creditKind,
          currency: storeCurrency,
          amount_delta_minor: delta,
          idempotency_key: createIdempotencyKey('scred'),
          note: creditNote.trim() || undefined,
        },
        'true'
      );
      setCreditNote('');
      pushToast('Store credit ledger entry recorded.', 'success');
      await openDetail(detail.id);
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const onAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !noteBody.trim()) return;
    try {
      await client.adminAddCustomerNote(detail.id, noteBody.trim());
      setNoteBody('');
      pushToast('Customer note added.', 'success');
      await openDetail(detail.id);
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const onCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupCode.trim() || !groupName.trim()) return;
    setError(null);
    try {
      await client.adminCreateCustomerGroup({ code: groupCode.trim(), name: groupName.trim() });
      setGroupCode('');
      setGroupName('');
      pushToast('Customer group created.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const onAnonymize = async () => {
    if (!confirmAnon) return;
    const ok = await ensureStepUp(`irreversibly anonymizing customer ${confirmAnon.id}`);
    if (!ok) return;
    setSubmitting(true);
    setError(null);
    try {
      await client.adminAnonymizeCustomer(confirmAnon.id, createIdempotencyKey('gdpr'));
      setConfirmAnon(null);
      setDetail(null);
      pushToast('Customer PII anonymized. Immutable accounting totals preserved.', 'success');
      await load();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="stack-lg">
      <PageHeader
        title="Customers, Groups & Privacy"
        subtitle="Full customer CRM, saved addresses, customer groups, store credit double-entry ledger, and GDPR anonymization."
        actions={
          canManage ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
              <Plus size={14} aria-hidden="true" />
              New Customer
            </button>
          ) : null
        }
      />

      <div className="tabs" role="tablist">
        <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'customers'} onClick={() => setTab('customers')}>
          Customers ({items.length})
        </button>
        <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'groups'} onClick={() => setTab('groups')}>
          <Users size={14} aria-hidden="true" style={{ marginRight: 6 }} />
          Customer Groups ({groups.length})
        </button>
      </div>

      <ErrorBanner error={error} onRetry={() => void load()} />

      {tab === 'customers' ? (
        <div className="card">
          <div className="row" style={{ marginBottom: 16 }}>
            <div className="field" style={{ flex: 1, maxWidth: 380 }}>
              <label className="sr-only" htmlFor="cust-search">
                Search customers
              </label>
              <input
                id="cust-search"
                className="input"
                placeholder="Search customers by name or email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {loading ? (
            <LoadingSkeleton rows={4} />
          ) : (
            <ResponsiveTable
              rows={items}
              rowKey={(c) => c.id}
              emptyTitle="No customers found"
              emptyDescription="Registered customers will appear here with masked contact information in list views."
              columns={[
                { key: 'name', header: 'Customer', render: (c) => <strong>{c.display_name}</strong> },
                {
                  key: 'email',
                  header: 'Masked Contact',
                  render: (c) => <span className="mono">{c.masked_email}</span>,
                },
                {
                  key: 'orders',
                  header: 'Orders',
                  align: 'right',
                  render: (c) => <Badge variant="neutral">{c.order_count}</Badge>,
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (c) => <StatusBadge status={c.anonymized_at ? 'anonymized' : c.status} />,
                },
                {
                  key: 'act',
                  header: 'Profile',
                  align: 'right',
                  render: (c) => (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void openDetail(c.id)}
                    >
                      <Eye size={14} aria-hidden="true" />
                      Inspect
                    </button>
                  ),
                },
              ]}
            />
          )}
        </div>
      ) : (
        <div className="card stack-md">
          {canManage && (
            <form onSubmit={onCreateGroup} className="row" style={{ gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <label className="field">
                <span className="field-label">Group Code</span>
                <input className="input mono" value={groupCode} onChange={(e) => setGroupCode(e.target.value)} placeholder="vip-members" required />
              </label>
              <label className="field">
                <span className="field-label">Group Name</span>
                <input className="input" value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="VIP Members" required />
              </label>
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={14} aria-hidden="true" />
                Create Group
              </button>
            </form>
          )}
          <ResponsiveTable
            rows={groups}
            rowKey={(g) => g.id}
            emptyTitle="No customer groups yet"
            emptyDescription="Create groups (e.g. VIP, Wholesale) for targeted price lists and promotions."
            columns={[
              { key: 'name', header: 'Name', render: (g) => <strong>{g.name}</strong> },
              { key: 'code', header: 'Code', render: (g) => <code className="mono">{g.code}</code> },
              { key: 'members', header: 'Members', align: 'right', render: (g) => <Badge variant="neutral">{g.member_count}</Badge> },
              {
                key: 'act',
                header: 'Actions',
                align: 'right',
                render: (g) =>
                  canManage ? (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={async () => {
                        await client.adminDeleteCustomerGroup(g.id);
                        pushToast(`Group "${g.name}" deleted.`, 'success');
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
        </div>
      )}

      <Modal open={createOpen} title="Create Customer" onClose={() => setCreateOpen(false)}>
        <form className="stack-md" onSubmit={onCreateCustomer}>
          <label className="field">
            <span className="field-label">Email *</span>
            <input type="email" className="input" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required />
          </label>
          <div className="grid-2">
            <label className="field">
              <span className="field-label">First Name</span>
              <input className="input" value={newFirst} onChange={(e) => setNewFirst(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Last Name</span>
              <input className="input" value={newLast} onChange={(e) => setNewLast(e.target.value)} />
            </label>
          </div>
          <label className="field">
            <span className="field-label">Phone</span>
            <input className="input" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Initial Portal Password (optional, min 8 chars)</span>
            <input type="password" className="input" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </label>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Customer'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(detail)} title="Customer Profile & CRM" onClose={() => setDetail(null)} size="lg">
        {detail && (
          <div className="stack-md">
            <div className="grid-2">
              <div>
                <div className="field-hint">Email</div>
                <div className="mono">{detail.email}</div>
              </div>
              <div>
                <div className="field-hint">Phone</div>
                <div className="mono">{detail.phone ?? '-'}</div>
              </div>
              <div>
                <div className="field-hint">Status</div>
                <StatusBadge status={detail.anonymized_at ? 'anonymized' : detail.status} />
              </div>
              <div>
                <div className="field-hint">Joined</div>
                <div className="num">{formatDateTime(detail.created_at)}</div>
              </div>
            </div>

            {canManage && groups.length > 0 && !detail.anonymized_at && (
              <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
                <label className="field" style={{ flex: 1 }}>
                  <span className="field-label">Assign to Customer Group</span>
                  <select className="select" value={assignGroupId} onChange={(e) => setAssignGroupId(e.target.value)}>
                    <option value="">Select group...</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>{g.name} ({g.code})</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!assignGroupId}
                  onClick={async () => {
                    await client.adminAddCustomerToGroup(assignGroupId, detail.id);
                    pushToast('Customer added to group.', 'success');
                    await load();
                  }}
                >
                  Add to Group
                </button>
              </div>
            )}

            {/* Store Credit Double-Entry Ledger */}
            <div className="card stack-sm" style={{ background: 'var(--bg-canvas)' }}>
              <div className="row-between">
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <CreditCard size={15} aria-hidden="true" />
                  Store Credit ({storeCurrency})
                </strong>
                <Badge variant="success">
                  Balance: {formatMoney(detailCredit?.balance_minor ?? 0, storeCurrency)}
                </Badge>
              </div>
              {canManage && !detail.anonymized_at && (
                <form onSubmit={onRecordStoreCredit} className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <select className="select" style={{ width: 130 }} value={creditKind} onChange={(e) => setCreditKind(e.target.value as 'grant' | 'adjustment' | 'redeem')}>
                    <option value="grant">Grant (+)</option>
                    <option value="adjustment">Adjust (+)</option>
                    <option value="redeem">Debit (-)</option>
                  </select>
                  <input className="input mono" style={{ width: 110 }} value={creditAmountInput} onChange={(e) => setCreditAmountInput(e.target.value)} required />
                  <input className="input" style={{ flex: 1, minWidth: 140 }} placeholder="Reason / Note" value={creditNote} onChange={(e) => setCreditNote(e.target.value)} />
                  <button type="submit" className="btn btn-secondary btn-sm">Record Entry</button>
                </form>
              )}
            </div>

            {/* Saved Addresses */}
            <div>
              <h3 style={{ fontSize: '0.95rem', marginBottom: 8 }}>Saved Addresses ({detailAddresses.length})</h3>
              {detailAddresses.length === 0 ? (
                <p className="field-hint">No saved addresses recorded.</p>
              ) : (
                <div className="stack-xs">
                  {detailAddresses.map((a) => (
                    <div key={a.id} className="row-between" style={{ fontSize: '0.84rem', padding: 8, border: '1px solid var(--border-subtle)', borderRadius: 6 }}>
                      <span>
                        <strong>{a.recipient_name}</strong>: {a.line1}, {a.city} ({a.country_code})
                      </span>
                      {canManage && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={async () => {
                            await client.adminDeleteCustomerAddress(detail.id, a.id);
                            await openDetail(detail.id);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Internal Staff Notes */}
            <div className="stack-xs">
              <h3 style={{ fontSize: '0.95rem' }}>Internal Notes ({detailNotes.length})</h3>
              {canManage && (
                <form onSubmit={onAddNote} className="row" style={{ gap: 8 }}>
                  <input className="input" style={{ flex: 1 }} placeholder="Add internal CRM note..." value={noteBody} onChange={(e) => setNoteBody(e.target.value)} required />
                  <button type="submit" className="btn btn-secondary btn-sm">Add Note</button>
                </form>
              )}
              {detailNotes.map((n) => (
                <div key={n.id} className="row-between" style={{ fontSize: '0.84rem' }}>
                  <span>{n.body}</span>
                  <span className="field-hint">{formatDateTime(n.created_at)}</span>
                </div>
              ))}
            </div>

            <h3 style={{ fontSize: '0.95rem' }}>Recent Orders ({detail.recent_orders.length})</h3>
            <ResponsiveTable
              rows={detail.recent_orders}
              rowKey={(o) => o.id}
              emptyTitle="No orders"
              emptyDescription="This customer has not placed any orders yet."
              columns={[
                {
                  key: 'num',
                  header: 'Order',
                  render: (o) => (
                    <Link to={`/orders/${o.id}`} className="mono" onClick={() => setDetail(null)}>
                      {o.order_number}
                    </Link>
                  ),
                },
                { key: 'pay', header: 'Payment', render: (o) => <StatusBadge status={o.payment_status} /> },
                {
                  key: 'tot',
                  header: 'Total',
                  align: 'right',
                  render: (o) => (
                    <span className="num">{formatMoney(o.total_minor, o.currency)}</span>
                  ),
                },
              ]}
            />

            {canManage && !detail.anonymized_at && (
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    const nextStatus = detail.status === 'active' ? 'disabled' : 'active';
                    await client.adminUpdateCustomer(detail.id, { status: nextStatus });
                    pushToast(`Customer marked ${nextStatus}.`, 'success');
                    await openDetail(detail.id);
                    await load();
                  }}
                >
                  {detail.status === 'active' ? 'Disable Account' : 'Enable Account'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => setConfirmAnon(detail)}
                >
                  <UserX size={14} aria-hidden="true" />
                  Anonymize Customer (GDPR)
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(confirmAnon)}
        title="Confirm Irreversible GDPR Anonymization"
        onClose={() => setConfirmAnon(null)}
      >
        {confirmAnon && (
          <div className="stack-md">
            <div className="banner banner-danger">
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                <div>
                  <strong>Irreversible Action:</strong> Scrubbing{' '}
                  <code className="mono">{confirmAnon.email}</code> permanently removes personal
                  identifiers and saved addresses. Immutable financial order totals and statutory
                  tax/audit ledgers are retained for accounting integrity.
                </div>
              </div>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setConfirmAnon(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={submitting}
                onClick={() => void onAnonymize()}
              >
                {submitting ? 'Anonymizing...' : 'Confirm Anonymization (Step-Up MFA)'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
