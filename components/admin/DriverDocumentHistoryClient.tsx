'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ExternalLink, FileText, ShieldAlert } from 'lucide-react';
import {
  DRIVER_DOCUMENT_STATUS_LABELS,
  formatDocumentStateLabel,
  type DriverDocumentStatus,
} from '@/lib/compliance/documents';
import type {
  AdminDriverDocumentRow,
  PortalDocumentItem,
} from '@/lib/compliance/documents-server';
import { DriverDocumentReviewDialog } from '@/components/admin/DriverDocumentReviewDialog';

interface DriverDocumentHistoryClientProps {
  items: PortalDocumentItem[];
  history: AdminDriverDocumentRow[];
  authorizedManagement: boolean;
  currentUserId: string;
}

function stateBadgeClasses(state: PortalDocumentItem['state']): string {
  switch (state) {
    case 'verified':
      return 'border-[#15803D]/30 bg-[#DCFCE7] text-[#15803D]';
    case 'expiring':
      return 'border-[#B45309]/30 bg-[#FEF3C7] text-[#92400E]';
    case 'pending_review':
      return 'border-[#200C78]/30 bg-[#EEF2FF] text-[#200C78]';
    case 'rejected':
    case 'expired':
      return 'border-[#B91C1C]/30 bg-[#FEE2E2] text-[#7F1D1D]';
    case 'upload_required':
    default:
      return 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]';
  }
}

function statusBadgeClasses(status: DriverDocumentStatus): string {
  switch (status) {
    case 'verified':
      return 'border-[#15803D]/30 bg-[#DCFCE7] text-[#15803D]';
    case 'pending_review':
      return 'border-[#B45309]/30 bg-[#FEF3C7] text-[#92400E]';
    case 'rejected':
      return 'border-[#B91C1C]/30 bg-[#FEE2E2] text-[#7F1D1D]';
    case 'superseded':
    default:
      return 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]';
  }
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function DriverDocumentHistoryClient({
  items,
  history,
  authorizedManagement,
  currentUserId,
}: DriverDocumentHistoryClientProps) {
  const router = useRouter();
  const [reviewDoc, setReviewDoc] = useState<AdminDriverDocumentRow | null>(null);

  return (
    <div className="space-y-6">
      {!authorizedManagement && (
        <div className="flex items-start gap-2.5 border border-[#B45309]/40 bg-[#FEF3C7] p-4 text-xs text-[#92400E]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold">Needs authorized management</p>
            <p className="mt-0.5">
              You can inspect this driver&apos;s document history and view watermarked copies. Only
              active authorized management may verify or reject documents.
            </p>
          </div>
        </div>
      )}

      {/* Current compliance summary */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
          Required &amp; Submitted Document Status
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((item) => (
            <div key={item.documentTypeId} className="border border-[#DDD9CF] bg-[#FFFFFF] p-4 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-sm text-[#0E0B1F]">{item.name}</p>
                  <p className="text-[11px] text-[#5C586E]">
                    {item.isRequired ? 'Required' : 'Optional / Previously submitted'}
                    {item.mandatoryQualification ? ' · Expired means restricted' : ''}
                  </p>
                </div>
                <span
                  className={`inline-flex border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${stateBadgeClasses(
                    item.state
                  )}`}
                >
                  {formatDocumentStateLabel(item.state, item.daysLeft)}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#5C586E]">
                <span>
                  Expiry:{' '}
                  <strong className="font-mono text-[#0E0B1F]">
                    {item.expirationDate || '—'}
                  </strong>
                </span>
                {item.issueDate && (
                  <span>
                    Issued: <strong className="font-mono text-[#0E0B1F]">{item.issueDate}</strong>
                  </span>
                )}
              </div>
              {item.hasPendingReplacement && (
                <p className="border border-[#200C78]/30 bg-[#EEF2FF] px-2.5 py-1.5 text-[11px] text-[#1E1B4B]">
                  Replacement submitted and waiting for review. The verified version above stays in
                  force until verified.
                </p>
              )}
              {item.rejectionReason && (
                <p className="border border-[#B91C1C]/30 bg-[#FEE2E2] px-2.5 py-1.5 text-[11px] text-[#7F1D1D]">
                  Latest rejection: {item.rejectionReason}
                </p>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Full version history */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
          All Uploaded Versions ({history.length})
        </h2>

        {history.length === 0 ? (
          <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-8 text-center">
            <FileText className="mx-auto h-7 w-7 text-[#5C586E]" aria-hidden="true" />
            <p className="mt-2 text-sm font-bold text-[#0E0B1F]">No documents uploaded yet</p>
            <p className="mt-1 text-xs text-[#5C586E]">
              When this driver uploads documents in the portal, every version will appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#DDD9CF] bg-[#FFFFFF]">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead className="border-b border-[#DDD9CF] bg-[#F7F6F2] text-[11px] uppercase tracking-wider text-[#5C586E]">
                <tr>
                  <th className="px-4 py-3 font-bold">Document &amp; Version</th>
                  <th className="px-4 py-3 font-bold">Status</th>
                  <th className="px-4 py-3 font-bold">Dates</th>
                  <th className="px-4 py-3 font-bold">Uploaded</th>
                  <th className="px-4 py-3 font-bold">Reviewed By</th>
                  <th className="px-4 py-3 font-bold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDD9CF]">
                {history.map((row) => (
                  <tr key={row.id} className="hover:bg-[#F7F6F2]/70">
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#0E0B1F]">
                        {row.documentTypeName}{' '}
                        <span className="font-mono text-[11px] text-[#5C586E]">v{row.version}</span>
                      </p>
                      {row.rejectionReason && (
                        <p className="mt-0.5 text-[11px] text-[#7F1D1D]">
                          Reason: {row.rejectionReason}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${statusBadgeClasses(
                          row.status
                        )}`}
                      >
                        {DRIVER_DOCUMENT_STATUS_LABELS[row.status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#0E0B1F]">
                      <p>Exp: {row.expirationDate || '—'}</p>
                      {row.issueDate && <p className="text-[#5C586E]">Iss: {row.issueDate}</p>}
                    </td>
                    <td className="px-4 py-3 text-[#5C586E]">{formatDateTime(row.uploadedAt)}</td>
                    <td className="px-4 py-3 text-[#5C586E]">
                      {row.reviewerName ? (
                        <div>
                          <p className="font-medium text-[#0E0B1F]">{row.reviewerName}</p>
                          <p className="text-[11px]">{formatDateTime(row.reviewedAt)}</p>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <a
                          href={`/api/admin/driver-documents/${row.id}/file?inline=1`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[34px] items-center gap-1 border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#0E0B1F] hover:bg-[#F7F6F2]"
                        >
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          <span>View</span>
                        </a>
                        {row.status === 'pending_review' && (
                          <button
                            type="button"
                            onClick={() => setReviewDoc(row)}
                            className="min-h-[34px] bg-[#200C78] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755]"
                          >
                            Review
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <DriverDocumentReviewDialog
        document={reviewDoc}
        authorizedManagement={authorizedManagement}
        currentUserId={currentUserId}
        onClose={() => setReviewDoc(null)}
        onReviewed={() => router.refresh()}
      />
    </div>
  );
}
