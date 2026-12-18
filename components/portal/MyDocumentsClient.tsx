'use client';

import { useState, type ChangeEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { createSupabaseBrowserPublicClient } from '@/lib/supabase/client';
import { resolveUploadMimeType, toTypedUploadFile } from '@/lib/recruiting/validation';
import {
  DRIVER_DOCUMENT_MIME_TYPES,
  MAX_DRIVER_DOCUMENT_BYTES,
  formatDocumentStateLabel,
  type DocumentComplianceState,
} from '@/lib/compliance/documents';
import { formatDriverDocumentReminderText } from '@/lib/compliance/expiry';
import type { PortalDocumentItem } from '@/lib/compliance/documents-server';

type ClientUploadStatus =
  | 'Not Uploaded'
  | 'Uploading'
  | 'Successfully Uploaded'
  | 'Upload Failed';

interface UploadFeedback {
  status: ClientUploadStatus;
  message?: string;
}

function getStateBadgeClasses(state: DocumentComplianceState): string {
  switch (state) {
    case 'verified':
      return 'border-[#15803D]/30 bg-[#DCFCE7] text-[#14532D]';
    case 'pending_review':
      return 'border-[#200C78]/30 bg-[#EEF2FF] text-[#200C78]';
    case 'expiring':
      return 'border-[#B45309]/40 bg-[#FEF3C7] text-[#92400E]';
    case 'expired':
    case 'rejected':
      return 'border-[#B91C1C]/40 bg-[#FEE2E2] text-[#7F1D1D]';
    case 'upload_required':
    default:
      return 'border-[#B45309]/40 bg-[#FEF3C7] text-[#92400E]';
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MyDocumentsClient({
  initialItems,
  today,
  isStaffPreview,
}: {
  initialItems: PortalDocumentItem[];
  today: string;
  isStaffPreview: boolean;
}) {
  const router = useRouter();
  const [items, setItems] = useState<PortalDocumentItem[]>(initialItems);
  const [feedbackByKey, setFeedbackByKey] = useState<Record<string, UploadFeedback>>({});

  // Modal state
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [expirationDate, setExpirationDate] = useState<string>('');
  const [issueDate, setIssueDate] = useState<string>('');
  const [dialogStatus, setDialogStatus] = useState<ClientUploadStatus>('Not Uploaded');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [dialogSuccessMessage, setDialogSuccessMessage] = useState<string | null>(null);

  const activeItem = activeKey
    ? items.find((it) => it.documentTypeKey === activeKey) ?? null
    : null;

  function openUploadDialog(item: PortalDocumentItem) {
    setActiveKey(item.documentTypeKey);
    setSelectedFile(null);
    setExpirationDate('');
    setIssueDate('');
    setDialogStatus('Not Uploaded');
    setDialogError(null);
    setDialogSuccessMessage(null);
  }

  function closeUploadDialog() {
    if (dialogStatus === 'Uploading') return;
    setActiveKey(null);
    setSelectedFile(null);
    setDialogError(null);
    setDialogSuccessMessage(null);
  }

  function handleFilePicked(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;

    const resolvedMime = resolveUploadMimeType(file);
    if (!(DRIVER_DOCUMENT_MIME_TYPES as readonly string[]).includes(resolvedMime)) {
      setSelectedFile(null);
      setDialogStatus('Upload Failed');
      setDialogError(
        'Unsupported file format. Upload only a PDF, JPEG, PNG, HEIC, or HEIF file.'
      );
      return;
    }

    if (file.size <= 0 || file.size > MAX_DRIVER_DOCUMENT_BYTES) {
      setSelectedFile(null);
      setDialogStatus('Upload Failed');
      setDialogError('File size must be between 1 byte and 10 MB.');
      return;
    }

    setSelectedFile(file);
    setDialogStatus('Not Uploaded');
    setDialogError(null);
    setDialogSuccessMessage(null);
  }

  async function refreshList() {
    const res = await fetch('/api/portal/documents', { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { items?: PortalDocumentItem[] };
      if (Array.isArray(json.items)) {
        setItems(json.items);
      }
    }
    router.refresh();
  }

  async function handleSubmitUpload() {
    if (!activeItem || isStaffPreview) return;

    if (!selectedFile) {
      setDialogStatus('Upload Failed');
      setDialogError('Choose a file or take a photo first.');
      return;
    }

    if (activeItem.requiresExpiry && !expirationDate.trim()) {
      setDialogStatus('Upload Failed');
      setDialogError('Expiration date is required for this document type.');
      return;
    }

    const mimeType = resolveUploadMimeType(selectedFile);
    if (!(DRIVER_DOCUMENT_MIME_TYPES as readonly string[]).includes(mimeType)) {
      setDialogStatus('Upload Failed');
      setDialogError(
        'Unsupported file format. Upload only a PDF, JPEG, PNG, HEIC, or HEIF file.'
      );
      return;
    }

    const docKey = activeItem.documentTypeKey;
    setDialogStatus('Uploading');
    setDialogError(null);
    setDialogSuccessMessage(null);
    setFeedbackByKey((prev) => ({
      ...prev,
      [docKey]: { status: 'Uploading' },
    }));

    try {
      // 1. Request short-lived signed upload URL & upload session ID
      const urlRes = await fetch('/api/portal/documents/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentTypeKey: docKey,
          filename: selectedFile.name,
          mimeType,
          byteSize: selectedFile.size,
        }),
      });
      const urlData = await urlRes.json();
      if (!urlRes.ok) {
        throw new Error(urlData.error || 'Could not start document upload.');
      }

      // 2. Upload file bytes directly to the signed private upload URL
      const uploadBody = toTypedUploadFile(selectedFile, urlData.resolvedMimeType || mimeType);
      const supabase = createSupabaseBrowserPublicClient();
      if (supabase && urlData.uploadToken) {
        const { error: uploadErr } = await supabase.storage
          .from('driver-documents')
          .uploadToSignedUrl(urlData.storagePath, urlData.uploadToken, uploadBody);
        if (uploadErr) {
          throw new Error(uploadErr.message || 'Direct file upload failed.');
        }
      } else {
        const putRes = await fetch(urlData.signedUrl, {
          method: 'PUT',
          headers: { 'Content-Type': urlData.resolvedMimeType || mimeType },
          body: uploadBody,
        });
        if (!putRes.ok) {
          throw new Error('File upload failed. Try again.');
        }
      }

      // 3. Server-side file signature, size & date verification
      const confirmRes = await fetch('/api/portal/documents/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uploadId: urlData.uploadId,
          documentTypeKey: docKey,
          issueDate: issueDate.trim() || null,
          expirationDate: expirationDate.trim() || null,
        }),
      });
      const confirmData = await confirmRes.json();
      if (!confirmRes.ok) {
        throw new Error(confirmData.error || 'Document verification failed.');
      }

      const successMsg =
        confirmData.message || 'Document uploaded and waiting for management review.';
      setDialogStatus('Successfully Uploaded');
      setDialogSuccessMessage(successMsg);
      setFeedbackByKey((prev) => ({
        ...prev,
        [docKey]: { status: 'Successfully Uploaded', message: successMsg },
      }));

      await refreshList();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setDialogStatus('Upload Failed');
      setDialogError(msg);
      setFeedbackByKey((prev) => ({
        ...prev,
        [docKey]: { status: 'Upload Failed', message: msg },
      }));
    }
  }

  return (
    <div className="space-y-6">
      {isStaffPreview && (
        <div className="border border-[#200C78]/30 bg-[#FFFFFF] p-4 text-sm text-[#0E0B1F]">
          <p className="font-semibold text-[#200C78]">Staff Preview Mode</p>
          <p className="mt-1 text-xs text-[#5C586E]">
            Only active driver accounts may upload or download personal compliance documents here.
          </p>
        </div>
      )}

      {items.length === 0 ? (
        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 text-sm text-[#5C586E]">
          No required document types are configured at this time.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => {
            const hasUploadedAny = item.versions.length > 0;
            const localFeedback = feedbackByKey[item.documentTypeKey];
            const cardClientStatus: ClientUploadStatus = localFeedback
              ? localFeedback.status
              : hasUploadedAny
                ? 'Successfully Uploaded'
                : 'Not Uploaded';
            const statusLabel = formatDocumentStateLabel(item.state, item.daysLeft);
            const downloadTargetId = item.effectiveDocumentId || item.latestDocumentId;

            return (
              <section
                key={item.documentTypeId}
                className="flex flex-col justify-between border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-[#0E0B1F]">{item.name}</h2>
                      {item.description && (
                        <p className="mt-0.5 text-xs text-[#5C586E]">{item.description}</p>
                      )}
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center border px-2.5 py-1 font-mono text-xs font-semibold ${getStateBadgeClasses(
                        item.state
                      )}`}
                    >
                      {statusLabel}
                    </span>
                  </div>

                  <dl className="grid grid-cols-2 gap-2 border-t border-[#DDD9CF] pt-3 text-xs">
                    <div>
                      <dt className="font-mono uppercase text-[11px] text-[#5C586E]">
                        Expiration Date
                      </dt>
                      <dd className="mt-0.5 font-mono font-semibold text-[#0E0B1F]">
                        {item.expirationDate
                          ? item.expirationDate
                          : item.requiresExpiry
                            ? 'Required on upload'
                            : 'Not required'}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono uppercase text-[11px] text-[#5C586E]">
                        Upload Status
                      </dt>
                      <dd className="mt-0.5 font-mono font-semibold text-[#0E0B1F]">
                        {cardClientStatus}
                      </dd>
                    </div>
                  </dl>

                  {item.state === 'rejected' && item.rejectionReason && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="font-bold">Management Rejection Reason</p>
                        <p className="mt-0.5">{item.rejectionReason}</p>
                      </div>
                    </div>
                  )}

                  {item.state === 'expiring' && item.daysLeft !== null && (
                    <div className="flex items-start gap-2 border border-[#B45309]/40 bg-[#FEF3C7] p-3 text-xs text-[#92400E]">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <p>
                        {formatDriverDocumentReminderText({
                          documentName: item.name,
                          documentTypeKey: item.documentTypeKey,
                          daysLeft: item.daysLeft,
                        })}
                      </p>
                    </div>
                  )}

                  {item.hasPendingReplacement && (
                    <div className="flex items-start gap-2 border border-[#200C78]/30 bg-[#EEF2FF] p-3 text-xs text-[#200C78]">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="font-bold">Replacement submitted — waiting for review</p>
                        <p className="mt-0.5 text-[#0E0B1F]">
                          Your current verified document remains active until management reviews
                          this replacement.
                        </p>
                      </div>
                    </div>
                  )}

                  {localFeedback?.status === 'Upload Failed' && localFeedback.message && (
                    <div
                      role="alert"
                      className="border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]"
                    >
                      {localFeedback.message}
                    </div>
                  )}

                  {localFeedback?.status === 'Successfully Uploaded' && localFeedback.message && (
                    <div className="border border-[#200C78]/20 bg-[#F7F6F2] p-3 text-xs text-[#0E0B1F]">
                      {localFeedback.message}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[#DDD9CF] pt-3">
                  {!isStaffPreview && (
                    <button
                      type="button"
                      onClick={() => openUploadDialog(item)}
                      className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755]"
                    >
                      {hasUploadedAny ? (
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{hasUploadedAny ? 'Replace' : 'Upload'}</span>
                    </button>
                  )}

                  {!isStaffPreview && downloadTargetId && (
                    <a
                      href={`/api/portal/documents/${downloadTargetId}/file`}
                      className="inline-flex min-h-[40px] items-center gap-2 border border-[#DDD9CF] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78] hover:text-[#200C78]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Download Copy</span>
                    </a>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {activeItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="doc-upload-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E0B1F]/60 p-4"
        >
          <div className="w-full max-w-lg border border-[#DDD9CF] bg-[#FFFFFF] p-6 shadow-xl space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#DDD9CF] pb-3">
              <div>
                <h2
                  id="doc-upload-dialog-title"
                  className="text-lg font-bold text-[#0E0B1F]"
                >
                  {activeItem.versions.length > 0 ? 'Replace' : 'Upload'}: {activeItem.name}
                </h2>
                <p className="mt-0.5 text-xs text-[#5C586E]">
                  PDF, JPEG, PNG, HEIC, or HEIF · Max 10 MB
                </p>
              </div>
              <button
                type="button"
                disabled={dialogStatus === 'Uploading'}
                onClick={closeUploadDialog}
                aria-label="Close upload dialog"
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center border border-[#DDD9CF] text-[#5C586E] hover:text-[#0E0B1F] disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center justify-between border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs">
              <span className="font-mono uppercase text-[#5C586E]">Upload Status</span>
              <span
                className={`font-mono font-bold ${
                  dialogStatus === 'Upload Failed'
                    ? 'text-[#B91C1C]'
                    : dialogStatus === 'Successfully Uploaded'
                      ? 'text-[#200C78]'
                      : 'text-[#0E0B1F]'
                }`}
              >
                {dialogStatus}
              </span>
            </div>

            {dialogSuccessMessage ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 border border-[#200C78]/30 bg-[#EEF2FF] p-4 text-sm text-[#0E0B1F]">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#200C78]" aria-hidden="true" />
                  <div>
                    <p className="font-bold text-[#200C78]">Successfully Uploaded</p>
                    <p className="mt-1 text-xs">{dialogSuccessMessage}</p>
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => openUploadDialog(activeItem)}
                    className="inline-flex min-h-[40px] items-center gap-2 border border-[#200C78] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#200C78] hover:bg-[#F7F6F2]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Replace</span>
                  </button>
                  <button
                    type="button"
                    onClick={closeUploadDialog}
                    className="inline-flex min-h-[40px] items-center bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755]"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                    Select Document File or Take a Photo
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 bg-[#200C78] px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755]">
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Choose File</span>
                      <input
                        type="file"
                        accept="application/pdf,image/jpeg,image/png,image/heic,image/heif,.pdf,.jpg,.jpeg,.png,.heic,.heif"
                        disabled={dialogStatus === 'Uploading'}
                        onChange={handleFilePicked}
                        className="sr-only"
                      />
                    </label>

                    <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 border border-[#0E0B1F] bg-[#FFFFFF] px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#F7F6F2]">
                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Take Photo</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        disabled={dialogStatus === 'Uploading'}
                        onChange={handleFilePicked}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {selectedFile && (
                    <div className="flex items-center justify-between gap-2 border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs">
                      <span className="flex items-center gap-2 truncate font-medium text-[#0E0B1F]">
                        <FileText className="h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
                        <span className="truncate">{selectedFile.name}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[#5C586E] tabular-nums">
                        {formatBytes(selectedFile.size)}
                      </span>
                    </div>
                  )}
                </div>

                {activeItem.requiresExpiry && (
                  <div>
                    <label
                      htmlFor="doc-expiration-date"
                      className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]"
                    >
                      Expiration Date <span className="text-[#B91C1C]">*</span>
                    </label>
                    <input
                      id="doc-expiration-date"
                      type="date"
                      required
                      disabled={dialogStatus === 'Uploading'}
                      value={expirationDate}
                      onChange={(e) => setExpirationDate(e.target.value)}
                      className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
                    />
                  </div>
                )}

                {activeItem.requiresIssueDate && (
                  <div>
                    <label
                      htmlFor="doc-issue-date"
                      className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]"
                    >
                      Issue Date (optional)
                    </label>
                    <input
                      id="doc-issue-date"
                      type="date"
                      max={today}
                      disabled={dialogStatus === 'Uploading'}
                      value={issueDate}
                      onChange={(e) => setIssueDate(e.target.value)}
                      className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
                    />
                  </div>
                )}

                {dialogError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{dialogError}</span>
                  </div>
                )}

                <div className="flex flex-wrap justify-end gap-2 border-t border-[#DDD9CF] pt-3">
                  <button
                    type="button"
                    disabled={dialogStatus === 'Uploading'}
                    onClick={closeUploadDialog}
                    className="min-h-[40px] border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#0E0B1F] hover:bg-[#F7F6F2] disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={dialogStatus === 'Uploading'}
                    onClick={handleSubmitUpload}
                    className="inline-flex min-h-[40px] items-center gap-2 bg-[#F4640C] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#FF7824] disabled:opacity-60"
                  >
                    {dialogStatus === 'Uploading' ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        <span>Uploading</span>
                      </>
                    ) : dialogStatus === 'Upload Failed' ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Replace</span>
                      </>
                    ) : (
                      <>
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Upload Document</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
