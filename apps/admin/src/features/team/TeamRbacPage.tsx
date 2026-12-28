import React, { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, MailPlus, RefreshCw, Shield, Trash2, Users } from 'lucide-react';
import type {
  AdminSessionView,
  RbacRoleView,
  StaffInviteView,
  StaffUserView,
} from '@ferqora/sdk';
import { Badge, PageHeader, ResponsiveTable, StatusBadge } from '../../components/ui';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/ToastContext';

type TeamTab = 'staff' | 'invites' | 'roles' | 'sessions';

export const TeamRbacPage: React.FC = () => {
  const { client, ensureStepUp } = useAuth();
  const { pushToast } = useToast();
  const [tab, setTab] = useState<TeamTab>('staff');
  const [staff, setStaff] = useState<readonly StaffUserView[]>([]);
  const [roles, setRoles] = useState<readonly RbacRoleView[]>([]);
  const [invites, setInvites] = useState<readonly StaffInviteView[]>([]);
  const [sessions, setSessions] = useState<readonly AdminSessionView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRoleId, setInviteRoleId] = useState('');
  const [createdInviteToken, setCreatedInviteToken] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, rRes, iRes, sRes] = await Promise.all([
        client.adminListStaffUsers(),
        client.adminListRoles(),
        client.adminListStaffInvites(),
        client.adminListSessions(),
      ]);
      setStaff(uRes.items ?? []);
      setRoles(rRes.items ?? []);
      setInvites(iRes.items ?? []);
      setSessions(sRes.items ?? []);
      if (!inviteRoleId && (rRes.items?.length ?? 0) > 0) {
        setInviteRoleId(rRes.items[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load team and RBAC data');
    } finally {
      setLoading(false);
    }
  }, [client, inviteRoleId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const onUpdateStaffRole = async (member: StaffUserView, roleId: string) => {
    const ok = await ensureStepUp(`changing role for ${member.email}`);
    if (!ok) return;
    setError(null);
    try {
      await client.adminUpdateStaffUser(member.id, { role_id: roleId });
      pushToast(`Updated role for ${member.email}.`, 'success');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update staff role');
    }
  };

  const onToggleStaffActive = async (member: StaffUserView) => {
    const ok = await ensureStepUp(
      `${member.membership_active ? 'deactivating' : 'reactivating'} ${member.email}`
    );
    if (!ok) return;
    setError(null);
    try {
      await client.adminUpdateStaffUser(member.id, { active: !member.membership_active });
      pushToast(
        `${member.email} ${member.membership_active ? 'deactivated' : 'reactivated'}.`,
        'default'
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle staff membership');
    }
  };

  const onCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !inviteRoleId) return;
    const ok = await ensureStepUp(`inviting staff member ${inviteEmail.trim()}`);
    if (!ok) return;
    setError(null);
    try {
      const created = await client.adminCreateStaffInvite({
        email: inviteEmail.trim(),
        role_id: inviteRoleId,
      });
      setCreatedInviteToken(created.invite_token);
      setInviteEmail('');
      pushToast(`Staff invite created for ${created.email}.`, 'success');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create staff invite');
    }
  };

  const onRevokeInvite = async (inv: StaffInviteView) => {
    setError(null);
    try {
      await client.adminRevokeStaffInvite(inv.id);
      pushToast(`Invite for ${inv.email} revoked.`, 'default');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke invite');
    }
  };

  const onRevokeSession = async (sess: AdminSessionView) => {
    setError(null);
    try {
      await client.adminRevokeSession(sess.id);
      pushToast(`Session revoked for ${sess.email}.`, 'default');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke session');
    }
  };

  return (
    <div className="stack-lg" data-testid="team-rbac-page">
      <PageHeader
        title="Team, RBAC Roles & Active Sessions"
        subtitle="Manage store staff memberships, role-based permissions, pending staff invitations, and live MFA sessions."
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
          aria-selected={tab === 'staff'}
          className={`tab ${tab === 'staff' ? 'active' : ''}`}
          onClick={() => setTab('staff')}
        >
          <Users size={14} aria-hidden="true" />
          Staff Members ({staff.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'invites'}
          className={`tab ${tab === 'invites' ? 'active' : ''}`}
          onClick={() => setTab('invites')}
        >
          <MailPlus size={14} aria-hidden="true" />
          Invites ({invites.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'roles'}
          className={`tab ${tab === 'roles' ? 'active' : ''}`}
          onClick={() => setTab('roles')}
        >
          <Shield size={14} aria-hidden="true" />
          RBAC Roles ({roles.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'sessions'}
          className={`tab ${tab === 'sessions' ? 'active' : ''}`}
          onClick={() => setTab('sessions')}
        >
          <KeyRound size={14} aria-hidden="true" />
          Active Sessions ({sessions.length})
        </button>
      </div>

      {error && (
        <div className="banner banner-danger" role="alert">
          {error}
        </div>
      )}

      {tab === 'staff' && (
        <div className="card">
          <ResponsiveTable
            rows={staff}
            rowKey={(m) => m.id}
            emptyTitle="No staff members found"
            emptyDescription="Invite team members in the Invites tab to collaborate on store operations."
            columns={[
              {
                key: 'user',
                header: 'Staff Member',
                render: (m) => (
                  <div>
                    <strong>{m.full_name}</strong>
                    <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {m.email}
                    </div>
                  </div>
                ),
              },
              {
                key: 'role',
                header: 'Assigned Role',
                render: (m) => (
                  <select
                    className="select"
                    aria-label={`Role for ${m.email}`}
                    value={m.role_id}
                    onChange={(e) => void onUpdateStaffRole(m, e.target.value)}
                    style={{ maxWidth: 220 }}
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.code})
                      </option>
                    ))}
                  </select>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (m) => (
                  <StatusBadge status={m.membership_active ? 'active' : 'disabled'} />
                ),
              },
              {
                key: 'login',
                header: 'Last Login',
                render: (m) =>
                  m.last_login_at ? new Date(m.last_login_at).toLocaleString() : 'Never',
              },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                render: (m) => (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void onToggleStaffActive(m)}
                  >
                    {m.membership_active ? 'Deactivate' : 'Reactivate'}
                  </button>
                ),
              },
            ]}
          />
        </div>
      )}

      {tab === 'invites' && (
        <div className="stack-md">
          {createdInviteToken && (
            <div className="banner banner-info row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong>One-Time Invite Token:</strong>{' '}
                <code className="mono" data-testid="created-invite-token">
                  {createdInviteToken}
                </code>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(createdInviteToken);
                  pushToast('Invite token copied.', 'success');
                }}
              >
                <Copy size={13} aria-hidden="true" />
                Copy Token
              </button>
            </div>
          )}

          <form className="card row" style={{ gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }} onSubmit={onCreateInvite}>
            <label className="field" style={{ flex: 1, minWidth: 220 }}>
              <span className="field-label">Invitee Email</span>
              <input
                type="email"
                className="input"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="ops-lead@yourstore.com"
                required
              />
            </label>
            <label className="field" style={{ minWidth: 200 }}>
              <span className="field-label">Role</span>
              <select
                className="select"
                value={inviteRoleId}
                onChange={(e) => setInviteRoleId(e.target.value)}
                required
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="btn btn-primary btn-sm">
              <MailPlus size={14} aria-hidden="true" />
              Send Invite (Step-Up MFA)
            </button>
          </form>

          <div className="card">
            <ResponsiveTable
              rows={invites}
              rowKey={(i) => i.id}
              emptyTitle="No staff invitations"
              emptyDescription="Invitations expire automatically after 7 days unless accepted or revoked."
              columns={[
                { key: 'email', header: 'Email', render: (i) => <strong>{i.email}</strong> },
                { key: 'role', header: 'Role', render: (i) => <Badge variant="neutral">{i.role_name}</Badge> },
                {
                  key: 'state',
                  header: 'State',
                  render: (i) => (
                    <StatusBadge
                      status={i.accepted_at ? 'completed' : i.revoked_at ? 'revoked' : 'pending'}
                    />
                  ),
                },
                {
                  key: 'expires',
                  header: 'Expires',
                  render: (i) => new Date(i.expires_at).toLocaleDateString(),
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  align: 'right',
                  render: (i) =>
                    !i.accepted_at && !i.revoked_at ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => void onRevokeInvite(i)}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        Revoke
                      </button>
                    ) : null,
                },
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'roles' && (
        <div className="stack-md">
          {roles.map((role) => (
            <div key={role.id} className="card stack-xs">
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <strong>{role.name}</strong>{' '}
                  <code className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {role.code}
                  </code>
                </div>
                <Badge variant={role.is_system ? 'success' : 'neutral'}>
                  {role.is_system ? 'System Role' : 'Custom Role'}
                </Badge>
              </div>
              {role.description && (
                <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                  {role.description}
                </p>
              )}
              <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                {role.permissions.map((perm) => (
                  <code
                    key={perm}
                    className="mono"
                    style={{
                      fontSize: '0.75rem',
                      padding: '2px 7px',
                      borderRadius: 4,
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-default)',
                    }}
                  >
                    {perm}
                  </code>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'sessions' && (
        <div className="card">
          <ResponsiveTable
            rows={sessions}
            rowKey={(s) => s.id}
            emptyTitle="No active sessions"
            emptyDescription="Active staff authentication sessions for this store appear here."
            columns={[
              { key: 'email', header: 'Staff Email', render: (s) => <strong>{s.email}</strong> },
              {
                key: 'mfa',
                header: 'MFA',
                render: (s) => (
                  <Badge variant={s.mfa_verified ? 'success' : 'warning'}>
                    {s.mfa_verified ? 'Verified' : 'Pending'}
                  </Badge>
                ),
              },
              {
                key: 'ua',
                header: 'Client',
                render: (s) => (
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    {s.user_agent?.slice(0, 48) || 'API / Browser'}
                  </span>
                ),
              },
              {
                key: 'exp',
                header: 'Expires',
                render: (s) => new Date(s.expires_at).toLocaleString(),
              },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                render: (s) => (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => void onRevokeSession(s)}
                  >
                    Revoke Session
                  </button>
                ),
              },
            ]}
          />
        </div>
      )}
    </div>
  );
};
