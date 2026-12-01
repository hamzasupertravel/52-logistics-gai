'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Activity, Edit3, Plus, Save, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';

export interface AdminSocialLinkRow {
  id: string;
  platform: string;
  label: string;
  url: string;
  accessible_label: string;
  is_active: boolean;
  owner_approved: boolean;
  sort_order: number;
  last_checked_at: string | null;
  last_check_status: string | null;
  verifier_name?: string | null;
  verified_at?: string | null;
  placement?: string | null;
  campaign_code?: string | null;
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function nowDatetimeLocal(): string {
  return toDatetimeLocalValue(new Date().toISOString());
}

export function SocialLinksManagerClient({
  links,
  isAdmin,
}: {
  links: AdminSocialLinkRow[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [platform, setPlatform] = useState('Indeed');
  const [label, setLabel] = useState('52 Logistics on Indeed');
  const [url, setUrl] = useState('');
  const [accessibleLabel, setAccessibleLabel] = useState('Visit 52 Logistics on Indeed');
  const [verifierName, setVerifierName] = useState('');
  const [verifiedAt, setVerifiedAt] = useState('');
  const [placement, setPlacement] = useState('footer');
  const [campaignCode, setCampaignCode] = useState('');
  const [isActive, setIsActive] = useState(false);
  const [ownerApproved, setOwnerApproved] = useState(false);
  const [busy, setBusy] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
    id: string;
    platform: string;
    label: string;
    url: string;
    accessibleLabel: string;
    verifierName: string;
    verifiedAtLocal: string;
    placement: string;
    campaignCode: string;
    isActive: boolean;
    ownerApproved: boolean;
    sortOrder: number;
  } | null>(null);

  function startEdit(link: AdminSocialLinkRow) {
    setEditingId(link.id);
    setEditForm({
      id: link.id,
      platform: link.platform,
      label: link.label,
      url: link.url,
      accessibleLabel: link.accessible_label,
      verifierName: link.verifier_name || '',
      verifiedAtLocal: toDatetimeLocalValue(link.verified_at),
      placement: link.placement || 'footer',
      campaignCode: link.campaign_code || '',
      isActive: link.is_active,
      ownerApproved: link.owner_approved,
      sortOrder: link.sort_order ?? 0,
    });
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/admin/social-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform,
          label,
          url,
          accessibleLabel,
          isActive,
          ownerApproved,
          verifierName: verifierName || null,
          verifiedAt: verifiedAt ? new Date(verifiedAt).toISOString() : null,
          placement,
          campaignCode: campaignCode.trim() || null,
          sortOrder: links.length + 1,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to add link.');
      toast.success(`Added ${label}.`);
      setUrl('');
      setCampaignCode('');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editForm) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/social-links', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editForm.id,
          platform: editForm.platform,
          label: editForm.label,
          url: editForm.url,
          accessibleLabel: editForm.accessibleLabel,
          isActive: editForm.isActive,
          ownerApproved: editForm.ownerApproved,
          verifierName: editForm.verifierName || null,
          verifiedAt: editForm.verifiedAtLocal
            ? new Date(editForm.verifiedAtLocal).toISOString()
            : null,
          placement: editForm.placement || 'footer',
          campaignCode: editForm.campaignCode.trim() || null,
          sortOrder: editForm.sortOrder,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save link changes.');
      toast.success(`Saved ${editForm.label}.`);
      setEditingId(null);
      setEditForm(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleApproval(link: AdminSocialLinkRow, field: 'is_active' | 'owner_approved') {
    setBusy(true);
    try {
      const nextActive = field === 'is_active' ? !link.is_active : link.is_active;
      const nextApproved = field === 'owner_approved' ? !link.owner_approved : link.owner_approved;
      const res = await fetch('/api/admin/social-links', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: link.id,
          platform: link.platform,
          label: link.label,
          url: link.url,
          accessibleLabel: link.accessible_label,
          isActive: nextActive,
          ownerApproved: nextApproved,
          verifierName: link.verifier_name || null,
          verifiedAt: link.verified_at || null,
          placement: link.placement || 'footer',
          campaignCode: link.campaign_code || null,
          sortOrder: link.sort_order,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Update failed.');
      toast.success('Updated external link state.');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function checkLink(id: string) {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/social-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'check_link', id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Check failed.');
      toast.success(`Link probe result: ${json.checkStatus}`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Check failed.');
    } finally {
      setBusy(false);
    }
  }

  async function removeLink(id: string) {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/social-links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) throw new Error('Delete failed.');
      toast.success('Removed external link.');
      if (editingId === id) {
        setEditingId(null);
        setEditForm(null);
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-[#DDD9CF] pb-3">
          <Plus className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
          <h2 className="text-base font-bold text-[#0E0B1F]">
            Add Verified Social Media or Indeed Link
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold uppercase text-[#5C586E]">
              Platform
            </label>
            <input
              type="text"
              required
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-[#5C586E]">Label</label>
            <input
              type="text"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase text-[#5C586E]">
              Verified Official HTTPS URL
            </label>
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://www.indeed.com/..."
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold uppercase text-[#5C586E]">
              Verifier Name
            </label>
            <input
              type="text"
              value={verifierName}
              onChange={(e) => setVerifierName(e.target.value)}
              placeholder="Owner / Admin who verified"
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-semibold uppercase text-[#5C586E]">
                Verified Timestamp
              </label>
              <button
                type="button"
                onClick={() => setVerifiedAt(nowDatetimeLocal())}
                className="font-mono text-[10px] font-bold uppercase text-[#200C78] underline"
              >
                Use Now
              </button>
            </div>
            <input
              type="datetime-local"
              value={verifiedAt}
              onChange={(e) => setVerifiedAt(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2 py-1 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-[#5C586E]">
              Placement
            </label>
            <select
              value={placement}
              onChange={(e) => setPlacement(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              <option value="footer">Public Footer &amp; Contact</option>
              <option value="careers">Careers &amp; Footer</option>
              <option value="contact">Contact Page Only</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-[#5C586E]">
              Campaign / Source Code (Optional)
            </label>
            <input
              type="text"
              value={campaignCode}
              onChange={(e) => setCampaignCode(e.target.value)}
              placeholder="Optional (e.g. indeed-2026)"
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase text-[#5C586E]">
            Accessible ARIA Label
          </label>
          <input
            type="text"
            required
            value={accessibleLabel}
            onChange={(e) => setAccessibleLabel(e.target.value)}
            className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>

        <div className="flex flex-wrap gap-6 text-xs font-medium text-[#0E0B1F]">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Active</span>
          </label>
          {isAdmin && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ownerApproved}
                onChange={(e) => setOwnerApproved(e.target.checked)}
                className="h-4 w-4 accent-[#200C78]"
              />
              <span>Owner Approved for Public Display</span>
            </label>
          )}
        </div>

        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2]"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add External Link</span>
        </button>
      </form>

      <section className="border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
            Managed Social &amp; Indeed Links ({links.length})
          </h2>
        </div>
        {links.length === 0 ? (
          <p className="p-6 text-sm text-[#5C586E]">
            No social or Indeed links configured yet. Unverified links stay hidden from the public
            footer and careers page.
          </p>
        ) : (
          <div className="divide-y divide-[#DDD9CF]">
            {links.map((link) => {
              const publicVisible =
                link.is_active &&
                link.owner_approved &&
                Boolean(link.verifier_name?.trim()) &&
                Boolean(link.verified_at) &&
                Boolean(link.placement?.trim()) &&
                link.last_check_status === 'ok';
              const isEditing = editingId === link.id && editForm;

              return (
                <div key={link.id} className="p-4 space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-[#0E0B1F]">
                          {link.platform}: {link.label}
                        </p>
                        <span
                          className={`border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                            publicVisible
                              ? 'border-[#15803D]/30 bg-[#DCFCE7] text-[#14532D]'
                              : 'border-[#B45309]/40 bg-[#FEF3C7] text-[#92400E]'
                          }`}
                        >
                          {publicVisible ? 'Publicly Visible' : 'Hidden / Pending Verification'}
                        </span>
                      </div>
                      <p className="truncate font-mono text-xs text-[#200C78]">{link.url}</p>
                      <p className="mt-1 font-mono text-[11px] uppercase text-[#5C586E]">
                        {link.is_active ? 'Active' : 'Inactive'} ·{' '}
                        {link.owner_approved ? 'Owner Approved' : 'Unapproved'} · Placement:{' '}
                        {link.placement || 'footer'}
                        {link.campaign_code ? ` · Campaign: ${link.campaign_code}` : ''} · Probe:{' '}
                        {link.last_check_status || 'Not checked'}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#5C586E]">
                        Verifier: {link.verifier_name || 'Unrecorded'} · Verified At:{' '}
                        {link.verified_at
                          ? new Date(link.verified_at).toLocaleString()
                          : 'Pending verification timestamp'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => (isEditing ? setEditingId(null) : startEdit(link))}
                        className="inline-flex items-center gap-1 border border-[#DDD9CF] px-2.5 py-1.5 text-xs font-semibold text-[#0E0B1F]"
                      >
                        {isEditing ? (
                          <>
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Close Edit</span>
                          </>
                        ) : (
                          <>
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Edit / Verify</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => checkLink(link.id)}
                        className="inline-flex items-center gap-1 border border-[#200C78] px-2.5 py-1.5 text-xs font-semibold text-[#200C78]"
                      >
                        <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Probe</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => toggleApproval(link, 'is_active')}
                        className="border border-[#DDD9CF] px-2.5 py-1.5 text-xs font-semibold text-[#0E0B1F]"
                      >
                        {link.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => toggleApproval(link, 'owner_approved')}
                          className="border border-[#200C78] px-2.5 py-1.5 text-xs font-semibold text-[#200C78]"
                        >
                          {link.owner_approved ? 'Revoke Approval' : 'Approve'}
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => removeLink(link.id)}
                          className="inline-flex items-center gap-1 border border-[#B91C1C]/40 px-2.5 py-1.5 text-xs font-semibold text-[#B91C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing && editForm && (
                    <form
                      onSubmit={handleSaveEdit}
                      className="border border-[#200C78]/30 bg-[#F7F6F2] p-4 space-y-3"
                    >
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                          <label className="block text-[11px] font-semibold uppercase text-[#5C586E]">
                            Platform
                          </label>
                          <input
                            type="text"
                            required
                            value={editForm.platform}
                            onChange={(e) =>
                              setEditForm({ ...editForm, platform: e.target.value })
                            }
                            className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold uppercase text-[#5C586E]">
                            Label
                          </label>
                          <input
                            type="text"
                            required
                            value={editForm.label}
                            onChange={(e) => setEditForm({ ...editForm, label: e.target.value })}
                            className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold uppercase text-[#5C586E]">
                            HTTPS URL
                          </label>
                          <input
                            type="url"
                            required
                            value={editForm.url}
                            onChange={(e) => setEditForm({ ...editForm, url: e.target.value })}
                            className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold uppercase text-[#5C586E]">
                            Verifier Name
                          </label>
                          <input
                            type="text"
                            value={editForm.verifierName}
                            onChange={(e) =>
                              setEditForm({ ...editForm, verifierName: e.target.value })
                            }
                            placeholder="Owner / Admin name"
                            className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <label className="block text-[11px] font-semibold uppercase text-[#5C586E]">
                              Verified Timestamp
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setEditForm({ ...editForm, verifiedAtLocal: nowDatetimeLocal() })
                              }
                              className="font-mono text-[10px] font-bold uppercase text-[#200C78] underline"
                            >
                              Use Now
                            </button>
                          </div>
                          <input
                            type="datetime-local"
                            value={editForm.verifiedAtLocal}
                            onChange={(e) =>
                              setEditForm({ ...editForm, verifiedAtLocal: e.target.value })
                            }
                            className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2 py-1 font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold uppercase text-[#5C586E]">
                            Placement
                          </label>
                          <select
                            value={editForm.placement}
                            onChange={(e) =>
                              setEditForm({ ...editForm, placement: e.target.value })
                            }
                            className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                          >
                            <option value="footer">Public Footer &amp; Contact</option>
                            <option value="careers">Careers &amp; Footer</option>
                            <option value="contact">Contact Page Only</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold uppercase text-[#5C586E]">
                            Campaign Code (Optional)
                          </label>
                          <input
                            type="text"
                            value={editForm.campaignCode}
                            onChange={(e) =>
                              setEditForm({ ...editForm, campaignCode: e.target.value })
                            }
                            placeholder="Optional"
                            className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs"
                          />
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold uppercase text-[#5C586E]">
                            Accessible ARIA Label
                          </label>
                          <input
                            type="text"
                            required
                            value={editForm.accessibleLabel}
                            onChange={(e) =>
                              setEditForm({ ...editForm, accessibleLabel: e.target.value })
                            }
                            className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold uppercase text-[#5C586E]">
                            Sort Order
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={editForm.sortOrder}
                            onChange={(e) =>
                              setEditForm({
                                ...editForm,
                                sortOrder: Number.parseInt(e.target.value || '0', 10) || 0,
                              })
                            }
                            className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <div className="flex flex-wrap gap-4 text-xs font-medium text-[#0E0B1F]">
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={editForm.isActive}
                              onChange={(e) =>
                                setEditForm({ ...editForm, isActive: e.target.checked })
                              }
                              className="h-4 w-4 accent-[#200C78]"
                            />
                            <span>Active</span>
                          </label>
                          {isAdmin && (
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={editForm.ownerApproved}
                                onChange={(e) =>
                                  setEditForm({ ...editForm, ownerApproved: e.target.checked })
                                }
                                className="h-4 w-4 accent-[#200C78]"
                              />
                              <span>Owner Approved</span>
                            </label>
                          )}
                        </div>

                        <button
                          type="submit"
                          disabled={busy}
                          className="inline-flex min-h-[38px] items-center gap-1.5 bg-[#200C78] px-4 py-1.5 text-xs font-bold uppercase text-[#F7F6F2]"
                        >
                          <Save className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Save Verification &amp; Edits</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
