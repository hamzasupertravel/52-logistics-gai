'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FileText,
  Home,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { createSupabaseBrowserPublicClient } from '@/lib/supabase/client';
import type { ApplicantFileMeta } from '@/components/apply/ApplicationWizard';
import {
  DOCUMENT_IMAGE_UPLOAD_MIME_TYPES,
  formatApplicationFileKindLabel,
  getResumeUploadValidationError,
  MAX_APPLICATION_FILE_BYTES,
  MAX_RESUME_FILE_BYTES,
  resolveUploadMimeType,
  toTypedUploadFile,
  type ApplicantUploadableFileKind,
} from '@/lib/recruiting/validation';

interface MissingItemFormProps {
  token: string;
  referenceNumber: string;
  applicantName: string;
  requestedItems: string[];
  cdlUploadEnabled?: boolean;
  dotMedicalUploadEnabled?: boolean;
  existingFiles: ApplicantFileMeta[];
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MissingItemForm({
  token,
  referenceNumber,
  applicantName,
  requestedItems,
  existingFiles,
}: MissingItemFormProps) {
  const [files, setFiles] = useState<ApplicantFileMeta[]>(existingFiles);
  const [applicantNote, setApplicantNote] = useState('');
  const [confirmItemsAddressed, setConfirmItemsAddressed] = useState(false);
  const [uploadingKind, setUploadingKind] = useState<ApplicantUploadableFileKind | null>(null);
  const [failedKinds, setFailedKinds] = useState<Partial<Record<ApplicantUploadableFileKind, string>>>({});
  const [removingFileId, setRemovingFileId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  async function deleteUploadedFile(fileId: string): Promise<boolean> {
    setRemovingFileId(fileId);
    try {
      const res = await fetch('/api/applications/file', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          purpose: 'missing_item',
          fileId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Unable to remove uploaded file.');
        return false;
      }
      setFiles((prev) => prev.filter((f) => f.id !== fileId));
      return true;
    } catch {
      setError('Network error while removing file.');
      return false;
    } finally {
      setRemovingFileId(null);
    }
  }

  async function handleFileUpload(
    event: React.ChangeEvent<HTMLInputElement>,
    fileKind: ApplicantUploadableFileKind,
    replaceExisting: boolean = false
  ) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setError(null);
    setFailedKinds((prev) => {
      if (!prev[fileKind]) return prev;
      const next = { ...prev };
      delete next[fileKind];
      return next;
    });

    const mimeType = resolveUploadMimeType(file);
    if (fileKind === 'resume') {
      const resumeErr = getResumeUploadValidationError(file);
      if (resumeErr) {
        setFailedKinds((prev) => ({ ...prev, resume: resumeErr }));
        setError(resumeErr);
        return;
      }
    } else if (!DOCUMENT_IMAGE_UPLOAD_MIME_TYPES.includes(mimeType as never)) {
      const msg = `Unsupported format for ${formatApplicationFileKindLabel(fileKind)}. Upload PDF, JPG, PNG, or HEIC.`;
      setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
      setError(msg);
      return;
    }

    const maxBytes = fileKind === 'resume' ? MAX_RESUME_FILE_BYTES : MAX_APPLICATION_FILE_BYTES;
    if (file.size === 0 || file.size > maxBytes) {
      const msg = `File must be under ${Math.round(maxBytes / (1024 * 1024))} MB.`;
      setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
      setError(msg);
      return;
    }

    const previousIdsToReplace = replaceExisting
      ? files.filter((f) => f.file_kind === fileKind).map((f) => f.id)
      : [];

    setUploadingKind(fileKind);
    try {
      const urlRes = await fetch('/api/applications/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          purpose: 'missing_item',
          fileKind,
          originalFilename: file.name,
          mimeType,
          byteSize: file.size,
        }),
      });
      const urlData = await urlRes.json();
      if (!urlRes.ok) {
        const msg = urlData.error || 'Unable to start secure upload.';
        setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
        setError(msg);
        return;
      }

      const uploadBody = toTypedUploadFile(file, mimeType);
      const supabase = createSupabaseBrowserPublicClient();
      if (supabase && urlData.uploadToken) {
        const { error: uploadErr } = await supabase.storage
          .from('applicant-files')
          .uploadToSignedUrl(urlData.storagePath, urlData.uploadToken, uploadBody);
        if (uploadErr) {
          const msg = uploadErr.message || 'File upload failed.';
          setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
          setError(msg);
          return;
        }
      } else {
        const putRes = await fetch(urlData.signedUrl, {
          method: 'PUT',
          headers: { 'Content-Type': mimeType },
          body: uploadBody,
        });
        if (!putRes.ok) {
          const msg = 'File storage upload failed.';
          setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
          setError(msg);
          return;
        }
      }

      const confirmRes = await fetch('/api/applications/upload-confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          purpose: 'missing_item',
          fileKind,
          storagePath: urlData.storagePath,
          originalFilename: file.name,
          mimeType,
          byteSize: file.size,
        }),
      });
      const confirmData = await confirmRes.json();
      if (!confirmRes.ok) {
        const msg = confirmData.error || 'File verification failed.';
        setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
        setError(msg);
        return;
      }

      const confirmedFile = confirmData.file as ApplicantFileMeta;
      setFiles((prev) => [confirmedFile, ...prev]);

      for (const oldId of previousIdsToReplace) {
        await deleteUploadedFile(oldId);
      }
    } catch {
      const msg = 'Unexpected error while uploading requested file.';
      setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
      setError(msg);
    } finally {
      setUploadingKind(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (!confirmItemsAddressed) {
      setError('Check the confirmation box before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/applications/missing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          applicantNote,
          confirmItemsAddressed: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Unable to submit requested items.');
        setSubmitting(false);
        return;
      }
      setCompleted(true);
    } catch {
      setError('Network error while submitting requested items.');
      setSubmitting(false);
    }
  }

  if (completed) {
    return (
      <div className="border border-[#15803D]/40 bg-[#FFFFFF] p-6 sm:p-8 space-y-4">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#15803D]" aria-hidden="true" />
          <div>
            <h2 className="text-lg font-bold text-[#0E0B1F]">
              Requested Items Received
            </h2>
            <p className="mt-1 text-sm text-[#5C586E]">
              Thank you{applicantName ? `, ${applicantName}` : ''}. Your follow-up for reference{' '}
              <span className="font-mono font-semibold text-[#0E0B1F] tabular-nums">
                {referenceNumber}
              </span>{' '}
              has been recorded for recruiting review. This single-use link is now closed.
            </p>
          </div>
        </div>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2 bg-[#0E0B1F] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#200C78]"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            <span>Home</span>
          </Link>
        </div>
      </div>
    );
  }

  const uploadCards: Array<{
    kind: ApplicantUploadableFileKind;
    title: string;
    formatNote: string;
    accept: string;
    allowCamera: boolean;
  }> = [
    {
      kind: 'cdl_front',
      title: formatApplicationFileKindLabel('cdl_front'),
      formatNote: 'PDF, JPG, PNG, or HEIC · Max 15 MB',
      accept: 'image/*,application/pdf',
      allowCamera: true,
    },
    {
      kind: 'cdl_back',
      title: formatApplicationFileKindLabel('cdl_back'),
      formatNote: 'PDF, JPG, PNG, or HEIC · Max 15 MB',
      accept: 'image/*,application/pdf',
      allowCamera: true,
    },
    {
      kind: 'dot_medical_card',
      title: formatApplicationFileKindLabel('dot_medical_card'),
      formatNote: 'PDF, JPG, PNG, or HEIC · Max 15 MB',
      accept: 'image/*,application/pdf',
      allowCamera: true,
    },
    {
      kind: 'resume',
      title: formatApplicationFileKindLabel('resume'),
      formatNote: 'PDF or Word (.docx) · Max 10 MB. Save older .doc files as PDF or .docx first.',
      accept: '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      allowCamera: false,
    },
  ];

  return (
    <form onSubmit={handleSubmit} className="space-y-6 border border-[#DDD9CF] bg-[#FFFFFF] p-6 sm:p-8">
      <div className="border-b border-[#DDD9CF] pb-4">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#B34100]">
          Application Follow-Up — {referenceNumber}
        </p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase leading-none text-[#0E0B1F]">
          Submit Requested Items
        </h1>
        {applicantName && (
          <p className="mt-1.5 text-sm text-[#5C586E]">Applicant: {applicantName}</p>
        )}
      </div>

      <div className="border border-[#200C78]/25 bg-[#F7F6F2] p-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
          Items Requested by Recruiting
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#0E0B1F]">
          {requestedItems.length > 0 ? (
            requestedItems.map((item, idx) => <li key={idx}>{item}</li>)
          ) : (
            <li>Provide requested clarification or updated document attachment.</li>
          )}
        </ul>
      </div>

      <div className="border border-[#F4640C]/40 bg-[#F7F6F2] p-4 text-xs text-[#0E0B1F] flex items-start gap-2">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B34100]" aria-hidden="true" />
        <span>
          Do NOT upload SSN cards, birth certificates, dates of birth, or MVR/Clearinghouse/drug-screen
          records.
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 border border-[#B91C1C]/40 bg-[#FFFFFF] p-3.5 text-sm text-[#B91C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {uploadCards.map((card) => {
          const latestFile = files.find((f) => f.file_kind === card.kind);
          const isUploading = uploadingKind === card.kind;
          const failMessage = failedKinds[card.kind];
          const isRemoving = latestFile && removingFileId === latestFile.id;
          const statusLabel = isUploading
            ? 'Uploading'
            : failMessage
              ? 'Upload Failed'
              : latestFile
                ? 'Successfully Uploaded'
                : 'Not Uploaded';
          return (
            <div
              key={card.kind}
              className={`border p-4 space-y-2.5 ${
                failMessage
                  ? 'border-[#B91C1C]/50 bg-[#FFFFFF]'
                  : latestFile
                    ? 'border-[#15803D]/50 bg-[#FFFFFF]'
                    : 'border-[#DDD9CF] bg-[#F7F6F2]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#0E0B1F]">
                    {card.title} <span className="text-xs font-semibold text-[#5C586E]">(Required)</span>
                  </h3>
                  <p className="font-mono text-[11px] text-[#5C586E]">{card.formatNote}</p>
                </div>
                <span
                  className={`shrink-0 border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                    isUploading
                      ? 'border-[#200C78]/40 bg-[#EDE9FE] text-[#200C78]'
                      : failMessage
                        ? 'border-[#B91C1C]/40 bg-[#FEE2E2] text-[#B91C1C]'
                        : latestFile
                          ? 'border-[#15803D]/40 bg-[#DCFCE7] text-[#14532D]'
                          : 'border-[#B34100]/40 bg-[#FFEDD5] text-[#9A3412]'
                  }`}
                >
                  {statusLabel}
                </span>
              </div>

              {failMessage && (
                <p className="text-xs font-medium text-[#B91C1C]">{failMessage}</p>
              )}

              {latestFile && (
                <div className="flex items-center justify-between gap-2 border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1.5 text-xs">
                  <span className="truncate font-semibold text-[#0E0B1F]">
                    {latestFile.original_filename}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-[#5C586E] tabular-nums">
                    {formatBytes(latestFile.byte_size)}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 bg-[#200C78] px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299]">
                  {isUploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : latestFile ? (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {isUploading ? 'Uploading...' : latestFile ? 'Replace' : `Upload ${card.title}`}
                  </span>
                  <input
                    type="file"
                    accept={card.accept}
                    disabled={uploadingKind !== null || removingFileId !== null}
                    onChange={(e) => handleFileUpload(e, card.kind, Boolean(latestFile))}
                    className="sr-only"
                  />
                </label>

                {card.allowCamera && (
                  <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 border border-[#0E0B1F] bg-[#FFFFFF] px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#F7F6F2]">
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Take Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      disabled={uploadingKind !== null || removingFileId !== null}
                      onChange={(e) => handleFileUpload(e, card.kind, Boolean(latestFile))}
                      className="sr-only"
                    />
                  </label>
                )}

                {latestFile && (
                  <button
                    type="button"
                    disabled={isRemoving || uploadingKind !== null}
                    onClick={() => deleteUploadedFile(latestFile.id)}
                    className="inline-flex min-h-[40px] items-center gap-1 border border-[#B91C1C]/40 bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-bold uppercase tracking-wider text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-50"
                  >
                    {isRemoving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Remove</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {files.length > 0 && (
        <ul className="divide-y divide-[#DDD9CF] border border-[#DDD9CF]">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
              <span className="flex items-center gap-2 font-medium text-[#0E0B1F]">
                <FileText className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
                {f.original_filename}
              </span>
              <div className="flex items-center gap-3">
                <span className="font-mono text-[#5C586E] tabular-nums">
                  {formatApplicationFileKindLabel(f.file_kind)} · {formatBytes(f.byte_size)}
                </span>
                <button
                  type="button"
                  disabled={removingFileId === f.id || uploadingKind !== null}
                  onClick={() => deleteUploadedFile(f.id)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C] hover:underline disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Remove</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div>
        <label
          htmlFor="applicantNote"
          className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
        >
          Clarification / Applicant Note
        </label>
        <textarea
          id="applicantNote"
          rows={4}
          value={applicantNote}
          onChange={(e) => setApplicantNote(e.target.value)}
          className="mt-1.5 w-full border border-[#DDD9CF] bg-[#FFFFFF] p-3 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none"
          placeholder="Provide any requested employment, availability, endorsement, or schedule details."
        />
      </div>

      <label className="flex min-h-[44px] cursor-pointer items-start gap-3 border border-[#DDD9CF] bg-[#F7F6F2] p-3.5 text-sm">
        <input
          type="checkbox"
          checked={confirmItemsAddressed}
          onChange={(e) => setConfirmItemsAddressed(e.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 accent-[#200C78]"
        />
        <span>
          I confirm that the information and uploads provided here are accurate and complete. *
        </span>
      </label>

      <button
        type="submit"
        disabled={submitting || uploadingKind !== null || removingFileId !== null}
        className="inline-flex min-h-[44px] items-center gap-2 bg-[#200C78] px-6 py-3 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299] disabled:opacity-60"
      >
        {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <span>{submitting ? 'Submitting...' : 'Submit Requested Items'}</span>
      </button>
    </form>
  );
}

