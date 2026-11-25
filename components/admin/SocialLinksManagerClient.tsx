'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Activity, Plus, Save, Trash2 } from 'lucide-react';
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
  const [isActive, setIsActive] = useState(false);
  const [ownerApproved, setOwnerApproved] = useState(false);
  const [busy, setBusy] = useState(false);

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
          sortOrder: links.length + 1,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to add link.');
      toast.success(`Added ${label}.`);
      setUrl('');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed.');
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
              Official HTTPS URL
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
              <span>Owner Approved for Public Footer</span>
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
            {links.map((link) => (
              <div
                key={link.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#0E0B1F]">
                    {link.platform}: {link.label}
                  </p>
                  <p className="truncate font-mono text-xs text-[#200C78]">{link.url}</p>
                  <p className="mt-1 font-mono text-[11px] uppercase text-[#5C586E]">
                    {link.is_active ? 'Active' : 'Inactive'} ·{' '}
                    {link.owner_approved ? 'Owner Approved' : 'Unapproved'} · Last Probe:{' '}
                    {link.last_check_status || 'Not checked'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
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
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
