'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Home,
  Loader2,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import type { ApplicantFileMeta } from '@/components/apply/ApplicationWizard';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  MAX_APPLICATION_FILE_BYTES,
  MAX_RESUME_FILE_BYTES,
} from '@/lib/recruiting/validation';

interface MissingItemFormProps {
  token: string;
  referenceNumber: string;
  applicantName: string;
  requestedItems: string[];
  dotMedicalUploadEnabled: boolean;
  existingFiles: ApplicantFileMeta[];
}

export function MissingItemForm({
  token,
  referenceNumber,
  applicantName,
  requestedItems,
  dotMedicalUploadEnabled,
  existingFiles,
}: MissingItemFormProps) {
  const [files, setFiles] = useState<ApplicantFileMeta[]>(existingFiles);
  const [applicantNote, setApplicantNote] = useState('');
  const [confirmItemsAddressed, setConfirmItemsAddressed] = useState(false);
  const [uploadingKind, setUploadingKind] = useState<'resume' | 'dot_medical_card' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  async function handleFileUpload(
    event: React.ChangeEvent<HTMLInputElement>,
    fileKind: 'resume' | 'dot_medical_card'
  ) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setError(null);
    if (!ALLOWED_UPLOAD_MIME_TYPES.includes(file.type as (typeof ALLOWED_UPLOAD_MIME_TYPES)[number])) {
      setError('Unsupported format. Upload PDF, DOCX, JPG, or PNG only.');
      return;
    }
    const maxBytes = fileKind === 'resume' ? MAX_RESUME_FILE_BYTES : MAX_APPLICATION_FILE_BYTES;
    if (file.size === 0 || file.size > maxBytes) {
      setError(`File must be under ${Math.round(maxBytes / (1024 * 1024))} MB.`);
      return;
    }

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
          mimeType: file.type,
          byteSize: file.size,
        }),
      });
      const urlData = await urlRes.json();
      if (!urlRes.ok) {
        setError(urlData.error || 'Unable to start secure upload.');
        return;
      }

      const supabase = createSupabaseBrowserClient();
      if (supabase && urlData.uploadToken) {
        const { error: uploadErr } = await supabase.storage
          .from('applicant-files')
          .uploadToSignedUrl(urlData.storagePath, urlData.uploadToken, file);
        if (uploadErr) {
          setError(uploadErr.message || 'File upload failed.');
          return;
        }
      } else {
        const putRes = await fetch(urlData.signedUrl, {
          method: 'PUT',
          headers: { 'Content-Type': file.type },
          body: file,
        });
        if (!putRes.ok) {
          setError('File storage upload failed.');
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
          mimeType: file.type,
          byteSize: file.size,
        }),
      });
      const confirmData = await confirmRes.json();
      if (!confirmRes.ok) {
        setError(confirmData.error || 'File verification failed.');
        return;
      }

      setFiles((prev) => [confirmData.file as ApplicantFileMeta, ...prev]);
    } catch {
      setError('Unexpected error while uploading requested file.');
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
            <li>Provide requested clarification or updated resume attachment.</li>
          )}
        </ul>
      </div>

      <div className="border border-[#F4640C]/40 bg-[#F7F6F2] p-4 text-xs text-[#0E0B1F] flex items-start gap-2">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B34100]" aria-hidden="true" />
        <span>
          Do NOT upload driver&apos;s license images, SSN cards, dates of birth, or MVR/drug-screen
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

      <div className="flex flex-wrap gap-3">
        <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299]">
          {uploadingKind === 'resume' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Upload className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{uploadingKind === 'resume' ? 'Uploading...' : 'Upload Document / Resume'}</span>
          <input
            type="file"
            accept=".pdf,.docx,.jpg,.jpeg,.png"
            disabled={uploadingKind !== null}
            onChange={(e) => handleFileUpload(e, 'resume')}
            className="sr-only"
          />
        </label>

        {dotMedicalUploadEnabled && (
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 border border-[#0E0B1F] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#F7F6F2]">
            {uploadingKind === 'dot_medical_card' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {uploadingKind === 'dot_medical_card' ? 'Uploading...' : 'Upload DOT Medical Card'}
            </span>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              disabled={uploadingKind !== null}
              onChange={(e) => handleFileUpload(e, 'dot_medical_card')}
              className="sr-only"
            />
          </label>
        )}
      </div>

      {files.length > 0 && (
        <ul className="divide-y divide-[#DDD9CF] border border-[#DDD9CF]">
          {files.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
              <span className="flex items-center gap-2 font-medium text-[#0E0B1F]">
                <FileText className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
                {f.original_filename}
              </span>
              <span className="font-mono text-[#5C586E] tabular-nums">
                {Math.max(1, Math.round(f.byte_size / 1024))} KB
              </span>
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
        disabled={submitting || uploadingKind !== null}
        className="inline-flex min-h-[44px] items-center gap-2 bg-[#200C78] px-6 py-3 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299] disabled:opacity-60"
      >
        {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <span>{submitting ? 'Submitting...' : 'Submit Requested Items'}</span>
      </button>
    </form>
  );
}
