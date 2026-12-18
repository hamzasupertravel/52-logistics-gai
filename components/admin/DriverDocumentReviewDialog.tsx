'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AdminDriverDocumentRow } from '@/lib/compliance/documents-server';

interface DriverDocumentReviewDialogProps {
  document: AdminDriverDocumentRow | null;
  authorizedManagement: boolean;
  currentUserId: string;
  onClose: () => void;
  onReviewed: () => void;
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

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DriverDocumentReviewDialog(props: DriverDocumentReviewDialogProps) {
  if (!props.document) return null;
  return (
    <DriverDocumentReviewDialogInner
      key={props.document.id}
      document={props.document}
      authorizedManagement={props.authorizedManagement}
      currentUserId={props.currentUserId}
      onClose={props.onClose}
      onReviewed={props.onReviewed}
    />
  );
}

function DriverDocumentReviewDialogInner({
  document: doc,
  authorizedManagement,
  currentUserId,
  onClose,
  onReviewed,
}: Omit<DriverDocumentReviewDialogProps, 'document'> & {
  document: AdminDriverDocumentRow;
}) {
  const [expirationDate, setExpirationDate] = useState(doc.expirationDate || '');
  const [issueDate, setIssueDate] = useState(doc.issueDate || '');
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  const isSelf = doc.driverId === currentUserId;
  const canAct = authorizedManagement && !isSelf && doc.status === 'pending_review';
  const fileUrl = `/api/admin/driver-documents/${doc.id}/file?inline=1`;
  const downloadUrl = `/api/admin/driver-documents/${doc.id}/file`;

  async function handleVerify() {
    if (!canAct) return;
    if (doc.requiresExpiry && !expirationDate.trim()) {
      setError('Enter an expiration date before verifying this document.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/driver-documents/${doc.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          expirationDate: expirationDate.trim() || null,
          issueDate: issueDate.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Verification failed.');
        return;
      }
      toast.success(json.message || 'Document verified.');
      onReviewed();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify document.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReject() {
    if (!doc || !canAct) return;
    const trimmed = rejectReason.trim();
    if (trimmed.length < 3) {
      setError('Enter a clear rejection reason (at least 3 characters).');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/driver-documents/${doc.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reject',
          reason: trimmed,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Rejection failed.');
        return;
      }
      toast.success(json.message || 'Document rejected.');
      onReviewed();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reject document.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E0B1F]/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-doc-title"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto border-2 border-[#0E0B1F] bg-[#FFFFFF]">
        <div className="flex items-start justify-between gap-4 border-b border-[#DDD9CF] bg-[#F7F6F2] px-5 py-4">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#5C586E]">
              Document Review · Version {doc.version}
            </p>
            <h2 id="review-doc-title" className="text-lg font-bold text-[#0E0B1F]">
              {doc.documentTypeName}
            </h2>
            <p className="text-xs text-[#5C586E]">
              {doc.driverName}
              {doc.driverEmployeeCode ? ` · #${doc.driverEmployeeCode}` : ''} ·{' '}
              {doc.isFlex ? 'Flex driver' : doc.terminalName}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close review dialog"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center border border-[#DDD9CF] bg-[#FFFFFF] text-[#0E0B1F] hover:bg-[#F7F6F2]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {!authorizedManagement && (
            <div className="flex items-start gap-2.5 border border-[#B45309]/40 bg-[#FEF3C7] p-3 text-xs text-[#92400E]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-bold">Needs authorized management</p>
                <p className="mt-0.5">
                  You may inspect this submission and open the watermarked copy, but only active
                  administrators marked as authorized management can verify or reject documents.
                </p>
              </div>
            </div>
          )}

          {isSelf && (
            <div className="flex items-start gap-2.5 border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>You cannot review your own document. Another authorized administrator must review it.</p>
            </div>
          )}

          {doc.currentVerifiedDocument && (
            <div className="border border-[#200C78]/30 bg-[#EEF2FF] p-3 text-xs text-[#1E1B4B]">
              <p className="font-bold">
                Replacement submission — currently verified v{doc.currentVerifiedDocument.version}{' '}
                remains in force
              </p>
              <p className="mt-1">
                Current verified expiration:{' '}
                <span className="font-mono font-semibold">
                  {doc.currentVerifiedDocument.expirationDate || 'No expiry'}
                </span>
                {doc.currentVerifiedDocument.issueDate
                  ? ` · Issued ${doc.currentVerifiedDocument.issueDate}`
                  : ''}
                . Verifying this new version moves v{doc.currentVerifiedDocument.version} to
                history automatically.
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border border-[#DDD9CF] bg-[#F7F6F2] p-3">
            <div className="text-xs text-[#5C586E] space-y-0.5">
              <p>
                Submitted: <span className="font-medium text-[#0E0B1F]">{formatDateTime(doc.uploadedAt)}</span>
              </p>
              <p className="font-mono text-[11px]">
                {doc.mimeType} · {formatFileSize(doc.byteSize)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] items-center gap-2 bg-[#200C78] px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755]"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open watermarked file</span>
              </a>
              <a
                href={downloadUrl}
                className="inline-flex min-h-[38px] items-center gap-2 border border-[#200C78] bg-[#FFFFFF] px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#200C78] hover:bg-[#F7F6F2]"
              >
                <span>Download copy</span>
              </a>
            </div>
          </div>

          <p className="text-[11px] text-[#5C586E]">
            The file is streamed directly from private storage with your name, role, email, and UTC
            timestamp watermarked on every page. HEIC photos are converted to watermarked JPEG when
            supported.
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="review-exp-date"
                className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]"
              >
                Expiration Date {doc.requiresExpiry ? <span className="text-[#B91C1C]">*</span> : '(optional)'}
              </label>
              <input
                id="review-exp-date"
                type="date"
                value={expirationDate}
                disabled={!canAct || busy}
                onChange={(e) => setExpirationDate(e.target.value)}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm disabled:bg-[#F7F6F2] disabled:text-[#5C586E]"
              />
              <p className="mt-1 text-[11px] text-[#5C586E]">
                Driver entered:{' '}
                <span className="font-mono">{doc.expirationDate || 'None'}</span>. If you adjust
                this date to match the document, your date wins and both dates are recorded in the
                audit log.
              </p>
            </div>
            <div>
              <label
                htmlFor="review-issue-date"
                className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]"
              >
                Issue Date {doc.requiresIssueDate ? '(submitted)' : '(optional)'}
              </label>
              <input
                id="review-issue-date"
                type="date"
                value={issueDate}
                disabled={!canAct || busy}
                onChange={(e) => setIssueDate(e.target.value)}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 font-mono text-sm disabled:bg-[#F7F6F2] disabled:text-[#5C586E]"
              />
              <p className="mt-1 text-[11px] text-[#5C586E]">
                Driver entered: <span className="font-mono">{doc.issueDate || 'None'}</span>
              </p>
            </div>
          </div>

          {showRejectForm && (
            <div className="space-y-2 border border-[#B91C1C]/40 bg-[#FEE2E2]/40 p-4">
              <label
                htmlFor="review-reject-reason"
                className="block text-xs font-bold uppercase tracking-wider text-[#7F1D1D]"
              >
                Rejection Reason (required, 3–500 characters)
              </label>
              <textarea
                id="review-reject-reason"
                rows={3}
                maxLength={500}
                value={rejectReason}
                disabled={!canAct || busy}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Explain plainly what the driver needs to fix (e.g. 'Photo is cut off on the right edge; upload a clear full photo'). Do not type document numbers."
                className="w-full border border-[#B91C1C]/40 bg-[#FFFFFF] p-2.5 text-sm text-[#0E0B1F]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[#7F1D1D]">
                  {rejectReason.trim().length}/500 characters
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setShowRejectForm(false);
                      setError(null);
                    }}
                    className="min-h-[36px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0E0B1F]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!canAct || busy || rejectReason.trim().length < 3}
                    onClick={handleReject}
                    className="inline-flex min-h-[36px] items-center gap-1.5 bg-[#B91C1C] px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-[#FFFFFF] hover:bg-[#991B1B] disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Confirm Reject</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs font-medium text-[#7F1D1D]"
            >
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DDD9CF] pt-4">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="min-h-[40px] border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#0E0B1F] hover:bg-[#F7F6F2]"
            >
              Close
            </button>
            <div className="flex flex-wrap gap-2">
              {!showRejectForm && (
                <button
                  type="button"
                  disabled={!canAct || busy}
                  onClick={() => {
                    setShowRejectForm(true);
                    setError(null);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-2 border border-[#B91C1C] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reject</span>
                </button>
              )}
              <button
                type="button"
                disabled={!canAct || busy}
                onClick={handleVerify}
                className="inline-flex min-h-[40px] items-center gap-2 bg-[#15803D] px-5 py-2 text-xs font-bold uppercase tracking-wider text-[#FFFFFF] hover:bg-[#166534] disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busy ? 'Saving...' : 'Verify'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
