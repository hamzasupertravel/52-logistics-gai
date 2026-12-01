'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, FileUp, Save } from 'lucide-react';
import { toast } from 'sonner';

export interface AdminMediaAssetRow {
  id: string;
  original_filename: string;
  asset_set: 'Logo' | 'Set A' | 'Set B' | 'Set C' | 'Set D';
  unit_number: string | null;
  orientation: 'landscape' | 'portrait' | 'square' | 'unknown';
  restrictions: string;
  sha256_checksum: string | null;
  edit_instructions: string;
  edited_filename: string | null;
  page_use: string;
  alt_text: string;
  approval_state: 'pending' | 'hold_owner_confirmation' | 'approved' | 'rejected' | 'archived';
  reuse_limits: string;
  desktop_focal_point: string;
  mobile_focal_point: string;
  derivatives: Record<string, unknown>;
}

const HELD_CITY_FILES = new Set([
  '06-1000272908.jpg',
  '08-1000272902.jpg',
  '09-1000272903.jpg',
]);

export function MediaManagerClient({
  assets,
  isAdmin,
}: {
  assets: AdminMediaAssetRow[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [setFilter, setSetFilter] = useState<'all' | AdminMediaAssetRow['asset_set']>('all');
  const [selectedId, setSelectedId] = useState(assets[0]?.id || '');

  const filtered = useMemo(
    () => (setFilter === 'all' ? assets : assets.filter((a) => a.asset_set === setFilter)),
    [assets, setFilter]
  );

  const selected = assets.find((a) => a.id === selectedId) || filtered[0] || assets[0];
  const [form, setForm] = useState<AdminMediaAssetRow | null>(selected ? { ...selected } : null);
  const [ownerConfirmNote, setOwnerConfirmNote] = useState('');
  const [confirmOverride, setConfirmOverride] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  function selectAsset(a: AdminMediaAssetRow) {
    setSelectedId(a.id);
    setForm({ ...a });
    setOwnerConfirmNote('');
    setConfirmOverride(false);
    setUploadFile(null);
  }

  async function handleMasterUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!form || !uploadFile) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set('id', form.id);
      fd.set('file', uploadFile);
      const res = await fetch('/api/admin/media', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Upload failed.');
      toast.success(
        `Uploaded master file (${json.asset?.sha256_checksum?.slice(0, 12)}...). Sharp inspected dimensions cleanly.`
      );
      if (json.asset) setForm(json.asset);
      setUploadFile(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMetadata(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/media', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: form.id,
          unitNumber: form.unit_number,
          orientation: form.orientation,
          restrictions: form.restrictions,
          editInstructions: form.edit_instructions,
          editedFilename: form.edited_filename,
          pageUse: form.page_use,
          altText: form.alt_text,
          approvalState: form.approval_state,
          reuseLimits: form.reuse_limits,
          desktopFocalPoint: form.desktop_focal_point,
          mobileFocalPoint: form.mobile_focal_point,
          ownerConfirmationNote: ownerConfirmNote || undefined,
          confirmHeldCityOverride: confirmOverride,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Update failed.');
      toast.success(`Updated ${form.original_filename} (${form.approval_state}).`);
      if (json.asset) setForm(json.asset);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  }

  const isHeldCityPhoto = form ? HELD_CITY_FILES.has(form.original_filename) : false;
  const isHistorical338917 = form
    ? form.asset_set === 'Set D' || (form.unit_number || '').includes('338917')
    : false;
  const publicUrls = ((form?.derivatives?.public_urls as Record<string, string>) || {});

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5 border border-[#DDD9CF] bg-[#FFFFFF] p-2">
        {(['all', 'Logo', 'Set A', 'Set B', 'Set C', 'Set D'] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSetFilter(s)}
            className={`min-h-[38px] px-3 py-1.5 text-xs font-bold transition-colors ${
              setFilter === s ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
            }`}
          >
            {s === 'all' ? `All Assets (${assets.length})` : s}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 border border-[#DDD9CF] bg-[#FFFFFF] max-h-[680px] overflow-y-auto">
          <div className="sticky top-0 border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
              Source Register ({filtered.length})
            </h2>
          </div>
          <div className="divide-y divide-[#DDD9CF]">
            {filtered.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => selectAsset(a)}
                className={`w-full px-4 py-3 text-left transition-colors ${
                  form?.id === a.id ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-xs font-bold">{a.original_filename}</p>
                  <span
                    className={`font-mono text-[10px] uppercase ${
                      a.approval_state === 'approved'
                        ? 'text-[#15803D]'
                        : a.approval_state === 'hold_owner_confirmation'
                        ? 'text-[#B91C1C]'
                        : form?.id === a.id
                        ? 'text-[#F4640C]'
                        : 'text-[#5C586E]'
                    }`}
                  >
                    {a.approval_state.replace(/_/g, ' ')}
                  </span>
                </div>
                <p
                  className={`mt-1 text-xs ${
                    form?.id === a.id ? 'text-[#DDD9CF]' : 'text-[#5C586E]'
                  }`}
                >
                  {a.asset_set} {a.unit_number ? `· Unit ${a.unit_number}` : ''} · {a.page_use}
                </p>
              </button>
            ))}
          </div>
        </div>

        {form && (
          <div className="lg:col-span-7 space-y-6">
            {isHistorical338917 && (
              <div
                role="alert"
                className="flex items-start gap-3 border border-[#B45309] bg-[#FEF3C7] p-4 text-xs text-[#78350F]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-bold uppercase">
                    Historical Fleet Archive — Unit 338917 Only
                  </p>
                  <p className="mt-1">
                    These photos belong to Freightliner unit 338917 and are marked historical so
                    they are never presented as current fleet. Current unit 335358 stays in text
                    only.
                  </p>
                </div>
              </div>
            )}

            {isHeldCityPhoto && (
              <div
                role="alert"
                className="flex items-start gap-3 border border-[#B91C1C] bg-[#FEE2E2] p-4 text-xs text-[#7F1D1D]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-bold uppercase">
                    HOLD: Out-of-Footprint Door Lettering Detected
                  </p>
                  <p className="mt-1">
                    Publication of this photo is blocked by default. It may only be approved with
                    explicit owner confirmation checkbox + written note below.
                  </p>
                </div>
              </div>
            )}

            {/* Master upload -> private media-originals + Sharp checksum */}
            <form
              onSubmit={handleMasterUpload}
              className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0E0B1F]">
                  Upload Edited Master Image (Private Storage + SHA-256)
                </h3>
                {form.sha256_checksum && (
                  <span className="font-mono text-[11px] text-[#15803D]">
                    SHA256: {form.sha256_checksum.slice(0, 14)}...
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex-1 min-h-[40px] cursor-pointer flex items-center gap-2 border border-dashed border-[#200C78] bg-[#F7F6F2] px-3 py-2 text-xs text-[#200C78]">
                  <FileUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {uploadFile ? uploadFile.name : 'Select JPG, PNG, WebP, or AVIF master'}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    className="sr-only"
                    onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy || !uploadFile}
                  className="min-h-[40px] bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] disabled:opacity-50"
                >
                  Upload &amp; Inspect
                </button>
              </div>
            </form>

            {/* Metadata & Approval Form */}
            <form
              onSubmit={handleSaveMetadata}
              className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-4">
                <div>
                  <p className="font-mono text-xs uppercase text-[#5C586E]">
                    {form.asset_set} · {form.original_filename}
                  </p>
                  <h2 className="text-lg font-bold text-[#0E0B1F]">Metadata &amp; Approval</h2>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-h-[40px] items-center gap-1.5 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{busy ? 'Processing...' : 'Save & Publish Approved Derivatives'}</span>
                </button>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold uppercase text-[#5C586E]">
                    Approval State
                  </label>
                  <select
                    value={form.approval_state}
                    disabled={!isAdmin}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        approval_state: e.target.value as AdminMediaAssetRow['approval_state'],
                      })
                    }
                    className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm disabled:opacity-60"
                  >
                    <option value="pending">Pending</option>
                    <option value="hold_owner_confirmation">Hold: Owner Confirmation</option>
                    <option value="approved" disabled={isHistorical338917}>
                      Approved (Generate Public WebPs)
                    </option>
                    <option value="rejected">Rejected (Purge Public)</option>
                    <option value="archived">Archived (Historical / Offline)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-[#5C586E]">
                    Unit Number / Subject
                  </label>
                  <input
                    type="text"
                    value={form.unit_number || ''}
                    onChange={(e) => setForm({ ...form, unit_number: e.target.value })}
                    className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-[#5C586E]">
                    Page Placement Use
                  </label>
                  <input
                    type="text"
                    value={form.page_use}
                    onChange={(e) => setForm({ ...form, page_use: e.target.value })}
                    className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-[#5C586E]">
                    Orientation
                  </label>
                  <select
                    value={form.orientation}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        orientation: e.target.value as AdminMediaAssetRow['orientation'],
                      })
                    }
                    className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
                  >
                    <option value="landscape">Landscape</option>
                    <option value="portrait">Portrait</option>
                    <option value="square">Square</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-[#5C586E]">
                    Desktop Focal Point
                  </label>
                  <input
                    type="text"
                    value={form.desktop_focal_point}
                    onChange={(e) => setForm({ ...form, desktop_focal_point: e.target.value })}
                    className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-[#5C586E]">
                    Mobile Focal Point
                  </label>
                  <input
                    type="text"
                    value={form.mobile_focal_point}
                    onChange={(e) => setForm({ ...form, mobile_focal_point: e.target.value })}
                    className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-[#5C586E]">
                  Accessible Alt Text
                </label>
                <input
                  type="text"
                  value={form.alt_text}
                  onChange={(e) => setForm({ ...form, alt_text: e.target.value })}
                  placeholder="Describe the truck, cab, or safety equipment clearly..."
                  className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-[#5C586E]">
                  Edit Instructions &amp; Restrictions
                </label>
                <textarea
                  rows={2}
                  value={form.edit_instructions}
                  onChange={(e) => setForm({ ...form, edit_instructions: e.target.value })}
                  className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
                />
              </div>

              {isHeldCityPhoto && (
                <div className="border border-[#B91C1C]/40 bg-[#F7F6F2] p-4 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-bold text-[#7F1D1D]">
                    <input
                      type="checkbox"
                      checked={confirmOverride}
                      onChange={(e) => setConfirmOverride(e.target.checked)}
                      className="h-4 w-4 accent-[#B91C1C]"
                    />
                    <span>Explicit Owner Override Confirmed for Held Set B Door Lettering</span>
                  </label>
                  <input
                    type="text"
                    value={ownerConfirmNote}
                    onChange={(e) => setOwnerConfirmNote(e.target.value)}
                    placeholder="Written owner confirmation note..."
                    className="min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs"
                  />
                </div>
              )}

              {Object.keys(publicUrls).length > 0 && (
                <div className="border-t border-[#DDD9CF] pt-3">
                  <p className="text-xs font-bold uppercase text-[#15803D]">
                    Published Public WebP Derivatives ({Object.keys(publicUrls).length})
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-[#5C586E]">
                    Widths: {Object.keys(publicUrls).join('px, ')}px
                  </p>
                </div>
              )}
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
