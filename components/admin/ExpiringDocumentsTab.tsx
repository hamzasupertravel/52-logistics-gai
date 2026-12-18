'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Clock,
  Download,
  FileWarning,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AdminDocumentTypeRow,
  AdminTerminalOption,
  ExpiringComplianceCategory,
  ExpiringComplianceItem,
  ExpiringComplianceSummary,
} from '@/lib/compliance/documents-server';
import { RELEASE_STATUS_LABELS, type ReleaseStatus } from '@/lib/domain/release-gate';

const CATEGORY_LABELS: Record<ExpiringComplianceCategory, string> = {
  expired: 'Expired',
  expiring: 'Expiring ≤ 90 days',
  pending_over_3_days: 'Pending > 3 days',
  upload_required: 'Upload required',
};

function categoryBadgeClasses(cat: ExpiringComplianceCategory): string {
  switch (cat) {
    case 'expired':
      return 'border-[#B91C1C]/40 bg-[#FEE2E2] text-[#7F1D1D]';
    case 'expiring':
      return 'border-[#B45309]/40 bg-[#FEF3C7] text-[#92400E]';
    case 'pending_over_3_days':
      return 'border-[#200C78]/30 bg-[#EEF2FF] text-[#200C78]';
    case 'upload_required':
    default:
      return 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]';
  }
}

function releaseBadgeClasses(status: ReleaseStatus): string {
  switch (status) {
    case 'released':
      return 'border-[#15803D]/30 bg-[#DCFCE7] text-[#15803D]';
    case 'restricted':
      return 'border-[#B45309]/40 bg-[#FEF3C7] text-[#92400E]';
    case 'suspended':
    case 'pending_investigation':
      return 'border-[#B91C1C]/40 bg-[#FEE2E2] text-[#7F1D1D]';
    case 'not_released':
    default:
      return 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]';
  }
}

function formatDetail(item: ExpiringComplianceItem): string {
  if (item.category === 'expired') {
    const daysOver = item.daysLeft !== null ? Math.abs(item.daysLeft) : null;
    if (daysOver === 1) return 'Expired 1 day ago';
    if (daysOver !== null) return `Expired ${daysOver} days ago`;
    return 'Expired';
  }
  if (item.category === 'expiring') {
    if (item.daysLeft === 0) return 'Expires today';
    if (item.daysLeft === 1) return 'Expires in 1 day';
    if (item.daysLeft !== null) return `Expires in ${item.daysLeft} days`;
    return 'Expiring soon';
  }
  if (item.category === 'pending_over_3_days') {
    if (item.daysPending !== null) return `Waiting ${item.daysPending} days for review`;
    return 'Waiting > 3 days';
  }
  return 'Not uploaded yet';
}

export function ExpiringDocumentsTab({
  terminals,
  docTypes,
}: {
  terminals: AdminTerminalOption[];
  docTypes: AdminDocumentTypeRow[];
}) {
  const [terminalId, setTerminalId] = useState('all');
  const [typeKey, setTypeKey] = useState('all');
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [summary, setSummary] = useState<ExpiringComplianceSummary | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  const queryKey = `${terminalId}|${typeKey}|${refreshNonce}`;
  const loading = loadedKey !== queryKey;

  useEffect(() => {
    const controller = new AbortController();
    const sp = new URLSearchParams({ terminalId, typeKey });

    fetch(`/api/admin/driver-documents/expiring?${sp.toString()}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Unable to load expiring documents.');
        if (controller.signal.aborted) return;
        setSummary({
          today: json.today,
          counts: json.counts,
          items: json.items || [],
        });
        setLoadedKey(queryKey);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setLoadedKey(queryKey);
        toast.error(err instanceof Error ? err.message : 'Unable to load expiring documents.');
      });

    return () => controller.abort();
  }, [terminalId, typeKey, queryKey]);

  const exportParams = new URLSearchParams({ terminalId, typeKey });
  const exportHref = `/api/admin/driver-documents/expiring/export?${exportParams.toString()}`;
  const counts = summary?.counts ?? {
    expired: 0,
    expiring: 0,
    pendingOver3Days: 0,
    uploadRequired: 0,
    total: 0,
  };
  const items = summary?.items ?? [];

  return (
    <div className="space-y-4">
      {/* Live counts */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="border border-[#B91C1C]/30 bg-[#FFFFFF] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#7F1D1D]">
            <span>Expired</span>
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#7F1D1D]">
            {counts.expired}
          </p>
        </div>

        <div className="border border-[#B45309]/30 bg-[#FFFFFF] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#92400E]">
            <span>Expiring ≤ 90 days</span>
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#92400E]">
            {counts.expiring}
          </p>
        </div>

        <div className="border border-[#200C78]/30 bg-[#FFFFFF] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#200C78]">
            <span>Pending &gt; 3 days</span>
            <Clock className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#200C78]">
            {counts.pendingOver3Days}
          </p>
        </div>

        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#5C586E]">
            <span>Required not uploaded</span>
            <FileWarning className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0E0B1F]">
            {counts.uploadRequired}
          </p>
        </div>
      </div>

      {/* Filters & Export */}
      <div className="flex flex-wrap items-end justify-between gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-4">
        <div className="flex flex-wrap gap-3">
          <div className="min-w-[200px]">
            <label
              htmlFor="expiring-filter-terminal"
              className="block text-[11px] font-bold uppercase tracking-wider text-[#5C586E]"
            >
              Terminal
            </label>
            <select
              id="expiring-filter-terminal"
              value={terminalId}
              onChange={(e) => setTerminalId(e.target.value)}
              className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1.5 text-xs"
            >
              <option value="all">All terminals &amp; Flex</option>
              <option value="__flex__">Flex drivers</option>
              <option value="__unassigned__">Unassigned terminal</option>
              {terminals.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-[200px]">
            <label
              htmlFor="expiring-filter-type"
              className="block text-[11px] font-bold uppercase tracking-wider text-[#5C586E]"
            >
              Document Type
            </label>
            <select
              id="expiring-filter-type"
              value={typeKey}
              onChange={(e) => setTypeKey(e.target.value)}
              className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1.5 text-xs"
            >
              <option value="all">All types</option>
              {docTypes.map((t) => (
                <option key={t.id} value={t.key}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => setRefreshNonce((n) => n + 1)}
            className="inline-flex min-h-[38px] items-center gap-1.5 border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0E0B1F] hover:bg-[#F7F6F2] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <a
            href={exportHref}
            className="inline-flex min-h-[38px] items-center gap-1.5 bg-[#200C78] px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </a>
        </div>
      </div>

      {/* Results table */}
      {loading && !summary ? (
        <p className="text-xs text-[#5C586E]">Loading expiring documents compliance view...</p>
      ) : items.length === 0 ? (
        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-8 text-center">
          <p className="text-sm font-bold text-[#0E0B1F]">No items match these filters</p>
          <p className="mt-1 text-xs text-[#5C586E]">
            Active drivers have no expired, expiring within 90 days, pending over 3 days, or
            missing required documents for this selection.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-[#DDD9CF] bg-[#FFFFFF]">
          <table className="w-full min-w-[900px] border-collapse text-left text-xs">
            <thead className="border-b border-[#DDD9CF] bg-[#F7F6F2] text-[11px] uppercase tracking-wider text-[#5C586E]">
              <tr>
                <th className="px-4 py-3 font-bold">Driver</th>
                <th className="px-4 py-3 font-bold">Terminal</th>
                <th className="px-4 py-3 font-bold">Document</th>
                <th className="px-4 py-3 font-bold">Status</th>
                <th className="px-4 py-3 font-bold">Expiration</th>
                <th className="px-4 py-3 font-bold">Release Status</th>
                <th className="px-4 py-3 font-bold text-right">Links</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDD9CF]">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-[#F7F6F2]/70">
                  <td className="px-4 py-3">
                    <Link
                      href={item.documentsHref}
                      className="font-bold text-[#200C78] hover:underline"
                    >
                      {item.driverName}
                    </Link>
                    <p className="font-mono text-[11px] text-[#5C586E]">{item.driverEmail}</p>
                  </td>
                  <td className="px-4 py-3 text-[#5C586E]">{item.terminalName}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#0E0B1F]">{item.documentTypeName}</p>
                    {item.mandatoryQualification && (
                      <p className="text-[10px] font-bold uppercase text-[#B91C1C]">Mandatory</p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${categoryBadgeClasses(
                        item.category
                      )}`}
                    >
                      {CATEGORY_LABELS[item.category]}
                    </span>
                    <p className="mt-1 text-[11px] text-[#5C586E]">{formatDetail(item)}</p>
                  </td>
                  <td className="px-4 py-3 font-mono text-[#0E0B1F]">
                    {item.expirationDate || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${releaseBadgeClasses(
                        item.releaseStatus
                      )}`}
                    >
                      {RELEASE_STATUS_LABELS[item.releaseStatus]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <Link
                        href={item.documentsHref}
                        className="inline-flex min-h-[32px] items-center border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#0E0B1F] hover:bg-[#F7F6F2]"
                      >
                        Documents
                      </Link>
                      <Link
                        href={item.releaseFlowHref}
                        className="inline-flex min-h-[32px] items-center border border-[#200C78] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#200C78] hover:bg-[#EEF2FF]"
                      >
                        Release flow
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
