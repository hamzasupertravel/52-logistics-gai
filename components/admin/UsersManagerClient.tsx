'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Copy, KeyRound, ShieldAlert, UserMinus, UserPlus, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { StartOffboardingModal } from '@/components/admin/StartOffboardingModal';

export interface AdminUserProfileRow {
  id: string;
  email: string;
  full_name: string;
  role: 'driver' | 'recruiter' | 'content_manager' | 'admin' | 'temp_developer';
  account_status: 'invited' | 'active' | 'inactive_disabled';
  authorized_management: boolean;
  expires_at: string | null;
  mfa_enrolled: boolean;
  last_login_at: string | null;
}

export interface PendingInvitationRow {
  id: string;
  email: string;
  full_name: string;
  target_role: string;
  authorized_management: boolean;
  expires_at: string;
  created_at: string;
}

interface UsersManagerClientProps {
  currentUserId: string;
  authorizedManagement?: boolean;
  users: AdminUserProfileRow[];
  pendingInvites: PendingInvitationRow[];
  isStaging: boolean;
}

export function UsersManagerClient({
  currentUserId,
  authorizedManagement = false,
  users,
  pendingInvites,
  isStaging,
}: UsersManagerClientProps) {
  const router = useRouter();
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<AdminUserProfileRow['role']>('driver');
  const [inviteMgmt, setInviteMgmt] = useState(false);
  const [inviteTempExpiry, setInviteTempExpiry] = useState('');
  const [stagingSetupUrl, setStagingSetupUrl] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);

  const [editingUser, setEditingUser] = useState<AdminUserProfileRow | null>(null);
  const [editRole, setEditRole] = useState<AdminUserProfileRow['role']>('driver');
  const [editStatus, setEditStatus] = useState<AdminUserProfileRow['account_status']>('active');
  const [editMgmt, setEditMgmt] = useState(false);
  const [editExpiresAt, setEditExpiresAt] = useState('');
  const [editReason, setEditReason] = useState('');
  const [savingUser, setSavingUser] = useState(false);
  const [offboardTarget, setOffboardTarget] = useState<{ id: string; label: string } | null>(null);

  function openEdit(u: AdminUserProfileRow) {
    setEditingUser(u);
    setEditRole(u.role);
    setEditStatus(u.account_status);
    setEditMgmt(u.authorized_management);
    setEditExpiresAt(u.expires_at ? u.expires_at.slice(0, 16) : '');
    setEditReason('');
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviting(true);
    setStagingSetupUrl(null);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'invite',
          email: inviteEmail,
          fullName: inviteName,
          targetRole: inviteRole,
          authorizedManagement: inviteMgmt,
          expiresAt:
            inviteRole === 'temp_developer' && inviteTempExpiry
              ? new Date(inviteTempExpiry).toISOString()
              : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to create invitation.');
      if (isStaging && json.stagingSetupUrl) {
        setStagingSetupUrl(json.stagingSetupUrl);
      }
      toast.success(`Invitation created for ${inviteEmail}. ${json.emailNotice || ''}`);
      setInviteEmail('');
      setInviteName('');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invitation failed.');
    } finally {
      setInviting(false);
    }
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUser(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_user',
          userId: editingUser.id,
          role: editRole,
          accountStatus: editStatus,
          authorizedManagement: editMgmt,
          expiresAt: editExpiresAt ? new Date(editExpiresAt).toISOString() : null,
          reason: editReason,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to update user.');
      toast.success(`Updated ${editingUser.email}.`);
      setEditingUser(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingUser(false);
    }
  }

  async function revokeInvite(invitationId: string) {
    try {
      const res = await fetch('/api/admin/users', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke_invite', invitationId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to revoke invite.');
      toast.success('Pending invitation revoked.');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Revoke failed.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Create Single-Use Setup Invitation */}
      <form onSubmit={handleInvite} className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-[#DDD9CF] pb-3">
          <UserPlus className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
          <h2 className="text-base font-bold text-[#0E0B1F]">
            Invite Driver, Staff Member, or Temporary Developer
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Recipient Email
            </label>
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Full Legal Name
            </label>
            <input
              type="text"
              required
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Target Role
            </label>
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as AdminUserProfileRow['role'])}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              <option value="driver">Driver</option>
              <option value="recruiter">Recruiter (MFA Required)</option>
              <option value="content_manager">Content Manager</option>
              <option value="admin">Administrator (MFA Required)</option>
              <option value="temp_developer">Temporary Developer (Expiring)</option>
            </select>
          </div>
          {inviteRole === 'temp_developer' ? (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Temp Account Expires At
              </label>
              <input
                type="datetime-local"
                required
                value={inviteTempExpiry}
                onChange={(e) => setInviteTempExpiry(e.target.value)}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
              />
            </div>
          ) : (
            <div className="flex items-center gap-2 pt-6">
              <input
                id="invite-mgmt"
                type="checkbox"
                checked={inviteMgmt}
                onChange={(e) => setInviteMgmt(e.target.checked)}
                className="h-4 w-4 accent-[#200C78]"
              />
              <label htmlFor="invite-mgmt" className="text-xs font-medium text-[#0E0B1F]">
                Authorized Management Sign-Off
              </label>
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={inviting}
          className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
        >
          <span>{inviting ? 'Generating Invite...' : 'Issue Single-Use Setup Invite'}</span>
        </button>

        {isStaging && stagingSetupUrl && (
          <div className="border border-[#B45309]/50 bg-[#FEF3C7] p-4 space-y-2">
            <p className="text-xs font-bold text-[#0E0B1F]">
              Staging Single-Use Setup Link (Email Delivery Deferred)
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="flex-1 break-all bg-[#FFFFFF] p-2 font-mono text-xs text-[#0E0B1F] border border-[#DDD9CF]">
                {stagingSetupUrl}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(stagingSetupUrl);
                  toast.success('Setup link copied.');
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 border border-[#0E0B1F] bg-[#FFFFFF] px-3 py-1.5 text-xs font-bold text-[#0E0B1F]"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy</span>
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Editing Modal/Drawer Inline Confirmation */}
      {editingUser && (
        <form
          onSubmit={handleSaveUser}
          className="border-2 border-[#200C78] bg-[#FFFFFF] p-6 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#DDD9CF] pb-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[#F4640C]" aria-hidden="true" />
              <h2 className="text-base font-bold text-[#0E0B1F]">
                Confirm Role / Status Change: {editingUser.email}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setEditingUser(null)}
              className="text-xs font-semibold text-[#5C586E] hover:underline"
            >
              Cancel
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Role
              </label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as AdminUserProfileRow['role'])}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
              >
                <option value="driver">Driver</option>
                <option value="recruiter">Recruiter</option>
                <option value="content_manager">Content Manager</option>
                <option value="admin">Administrator</option>
                <option value="temp_developer">Temp Developer</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Account Status
              </label>
              <select
                value={editStatus}
                onChange={(e) =>
                  setEditStatus(e.target.value as AdminUserProfileRow['account_status'])
                }
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
              >
                <option value="invited">Invited</option>
                <option value="active">Active</option>
                <option value="inactive_disabled">Inactive / Disabled</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Expiration (Temp Dev)
              </label>
              <input
                type="datetime-local"
                value={editExpiresAt}
                onChange={(e) => setEditExpiresAt(e.target.value)}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="flex items-center gap-2 pt-6">
              <input
                id="edit-mgmt"
                type="checkbox"
                checked={editMgmt}
                onChange={(e) => setEditMgmt(e.target.checked)}
                className="h-4 w-4 accent-[#200C78]"
              />
              <label htmlFor="edit-mgmt" className="text-xs font-medium text-[#0E0B1F]">
                Authorized Management
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Mandatory Audit Reason
            </label>
            <input
              type="text"
              required
              minLength={3}
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="Explain why this role, management authority, or access state is changing..."
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={savingUser}
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{savingUser ? 'Applying...' : 'Confirm & Apply Access Update'}</span>
          </button>
        </form>
      )}

      {/* Existing Accounts Table */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
            Registered Accounts ({users.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#DDD9CF] text-left text-xs">
            <thead className="bg-[#F7F6F2] text-[#5C586E]">
              <tr>
                <th className="px-4 py-3 font-semibold uppercase">Account</th>
                <th className="px-4 py-3 font-semibold uppercase">Role</th>
                <th className="px-4 py-3 font-semibold uppercase">Status</th>
                <th className="px-4 py-3 font-semibold uppercase">Mgmt Auth</th>
                <th className="px-4 py-3 font-semibold uppercase">MFA</th>
                <th className="px-4 py-3 font-semibold uppercase">Expires</th>
                <th className="px-4 py-3 font-semibold uppercase">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDD9CF]">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#0E0B1F]">{u.full_name || 'Pending Name'}</p>
                    <p className="font-mono text-[11px] text-[#5C586E]">{u.email}</p>
                  </td>
                  <td className="px-4 py-3 font-mono uppercase">{u.role}</td>
                  <td className="px-4 py-3 font-mono uppercase">
                    <span
                      className={
                        u.account_status === 'active'
                          ? 'text-[#15803D]'
                          : u.account_status === 'inactive_disabled'
                          ? 'text-[#B91C1C]'
                          : 'text-[#B45309]'
                      }
                    >
                      {u.account_status}
                    </span>
                  </td>
                  <td className="px-4 py-3">{u.authorized_management ? 'Yes' : 'No'}</td>
                  <td className="px-4 py-3">{u.mfa_enrolled ? 'Enrolled' : 'No'}</td>
                  <td className="px-4 py-3 font-mono tabular-nums">
                    {u.expires_at ? new Date(u.expires_at).toLocaleDateString() : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => openEdit(u)}
                        className="text-xs font-semibold text-[#200C78] hover:underline"
                      >
                        {u.id === currentUserId ? 'View (Self)' : 'Edit Role / Access'}
                      </button>
                      {authorizedManagement && u.id !== currentUserId && (
                        <button
                          type="button"
                          onClick={() =>
                            setOffboardTarget({
                              id: u.id,
                              label: u.full_name ? `${u.full_name} (${u.email})` : u.email,
                            })
                          }
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C] hover:underline"
                        >
                          <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Start offboarding</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pending Invitations */}
      {pendingInvites.length > 0 && (
        <section className="border border-[#DDD9CF] bg-[#FFFFFF]">
          <div className="border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
              Pending Unconsumed Invitations ({pendingInvites.length})
            </h2>
          </div>
          <div className="divide-y divide-[#DDD9CF]">
            {pendingInvites.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div>
                  <p className="font-semibold text-[#0E0B1F]">
                    {inv.full_name} ({inv.email})
                  </p>
                  <p className="font-mono text-[#5C586E] tabular-nums">
                    Role: {inv.target_role} · Expires: {new Date(inv.expires_at).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => revokeInvite(inv.id)}
                  className="inline-flex items-center gap-1 border border-[#B91C1C]/40 px-2.5 py-1 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]"
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Revoke</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      <StartOffboardingModal
        open={Boolean(offboardTarget)}
        targetUserId={offboardTarget?.id || ''}
        targetLabel={offboardTarget?.label || ''}
        onClose={() => setOffboardTarget(null)}
      />
    </div>
  );
}
