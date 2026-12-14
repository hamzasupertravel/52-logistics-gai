'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { createSupabaseBrowserPublicClient } from '@/lib/supabase/client';
import type { PublicJob, PublicTerminal } from '@/lib/public/content';
import {
  ACCOMMODATION_OPTIONS,
  ALLOWED_ENDORSEMENTS,
  ALLOWED_UPLOAD_MIME_TYPES,
  CDL_CLASSES,
  CDL_STATUSES,
  CONTACT_EMPLOYER_OPTIONS,
  DOCUMENT_IMAGE_UPLOAD_MIME_TYPES,
  DOT_MEDICAL_STATUSES,
  EMPTY_APPLICATION_FORM,
  evaluateMissingRequiredDocuments,
  FEDEX_ID_STATUSES,
  FLEX_DAYS,
  FLEX_JOB_SLUG,
  FLEX_TERMINAL_PREFERENCES,
  formatApplicationFileKindLabel,
  HOW_HEARD_LABELS,
  HOW_HEARD_OPTIONS,
  MAX_APPLICATION_FILE_BYTES,
  MAX_RESUME_FILE_BYTES,
  PREFERRED_CONTACTS,
  resolveUploadMimeType,
  START_AVAILABILITY,
  SUBMIT_APPLICATION_SCHEMA,
  toTypedUploadFile,
  type ApplicantUploadableFileKind,
  type ApplicationFileKind,
  type ApplicationFormPayload,
} from '@/lib/recruiting/validation';

export interface ApplicantFileMeta {
  id: string;
  file_kind: ApplicationFileKind;
  original_filename: string;
  mime_type: string;
  byte_size: number;
  scan_status: string;
  uploaded_at: string;
}

interface ApplicationWizardProps {
  jobs: PublicJob[];
  activeTerminals?: PublicTerminal[];
  initialJobSlug: string;
  initialData?: Partial<ApplicationFormPayload>;
  initialFiles?: ApplicantFileMeta[];
  initialResumeToken?: string | null;
  initialReferenceNumber?: string | null;
  cdlUploadEnabled: boolean;
  dotMedicalUploadEnabled: boolean;
  voluntaryDemographicsEnabled: boolean;
  certificationText: string;
  isStaging: boolean;
}

const STEPS = [
  { id: 1, label: 'Position & Identity' },
  { id: 2, label: 'Eligibility & CDL' },
  { id: 3, label: 'Safety & Schedule' },
  { id: 4, label: 'Work History' },
  { id: 5, label: 'Documents' },
  { id: 6, label: 'Review & Sign' },
] as const;

const STEP_FIELDS: Record<number, (keyof ApplicationFormPayload)[]> = {
  1: [
    'jobSlug',
    'legalName',
    'email',
    'mobilePhone',
    'streetAddress',
    'city',
    'state',
    'zip',
    'age21Confirmed',
  ],
  2: [
    'authorizedToWork',
    'cdlStatus',
    'cdlClass',
    'cdlState',
    'cdlExpiration',
    'commercialDrivingYears',
    'tractorTrailer2of3',
    'tractorTrailer5of10',
  ],
  3: [
    'scheduleAvailability',
    'startAvailability',
    'meetJobFunctions',
    'dotMedicalCardStatus',
    'dotMedicalExpiration',
    'complySafetyAttendanceDrugAlcohol',
  ],
  4: ['currentEmployerName', 'currentEmployerRole', 'currentEmployerStart', 'permissionToContact'],
  5: [],
  6: [
    'privacyNoticeAcknowledged',
    'electronicConsentAccepted',
    'certificationAccepted',
    'typedSignature',
  ],
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ApplicationWizard({
  jobs,
  activeTerminals,
  initialJobSlug,
  initialData,
  initialFiles = [],
  initialResumeToken = null,
  initialReferenceNumber = null,
  cdlUploadEnabled,
  dotMedicalUploadEnabled,
  voluntaryDemographicsEnabled,
  certificationText,
  isStaging,
}: ApplicationWizardProps) {
  const selectableFlexTerminals =
    activeTerminals !== undefined
      ? activeTerminals.filter((t) => t.is_active)
      : null;
  const router = useRouter();
  const [step, setStep] = useState<number>(1);
  const [form, setForm] = useState<ApplicationFormPayload>(() => {
    const chosenSlug =
      initialData?.jobSlug || initialJobSlug || jobs[0]?.slug || 't170-linehaul-sun-thu';
    return {
      ...EMPTY_APPLICATION_FORM,
      ...initialData,
      jobSlug: chosenSlug,
      isFlex: chosenSlug === FLEX_JOB_SLUG,
    };
  });
  const [files, setFiles] = useState<ApplicantFileMeta[]>(initialFiles);
  const [resumeToken, setResumeToken] = useState<string | null>(initialResumeToken);
  const [referenceNumber, setReferenceNumber] = useState<string | null>(initialReferenceNumber);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingKind, setUploadingKind] = useState<ApplicantUploadableFileKind | null>(null);
  const [removingFileId, setRemovingFileId] = useState<string | null>(null);
  const [saveReceipt, setSaveReceipt] = useState<{
    referenceNumber: string;
    resumeUrl?: string;
    expiresAt?: string;
    emailDelivered: boolean;
    emailNotice: string;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [liveTimestamp, setLiveTimestamp] = useState<string>('');
  const [voluntaryDemo, setVoluntaryDemo] = useState<Record<string, string>>({});

  useEffect(() => {
    const updateStamp = () =>
      setLiveTimestamp(
        new Date().toLocaleString('en-US', {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      );
    const id = setTimeout(updateStamp, 0);
    return () => clearTimeout(id);
  }, [step]);

  const selectedJob = jobs.find((j) => j.slug === form.jobSlug) ?? jobs[0];
  const isFlexMode = form.jobSlug === FLEX_JOB_SLUG;

  function updateField<K extends keyof ApplicationFormPayload>(
    key: K,
    value: ApplicationFormPayload[K]
  ) {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'jobSlug') {
        next.isFlex = value === FLEX_JOB_SLUG;
      }
      return next;
    });
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function toggleFlexDay(day: (typeof FLEX_DAYS)[number]) {
    setForm((prev) => {
      const exists = prev.flexDaysAvailable.includes(day);
      const flexDaysAvailable = exists
        ? prev.flexDaysAvailable.filter((d) => d !== day)
        : [...prev.flexDaysAvailable, day];
      return { ...prev, flexDaysAvailable };
    });
    setFieldErrors((prev) => {
      if (!prev.flexDaysAvailable) return prev;
      const next = { ...prev };
      delete next.flexDaysAvailable;
      return next;
    });
  }

  function toggleEndorsement(label: string) {
    setForm((prev) => {
      const exists = prev.endorsements.includes(label);
      const endorsements = exists
        ? prev.endorsements.filter((e) => e !== label)
        : [...prev.endorsements, label];
      return { ...prev, endorsements };
    });
  }

  function addAdditionalEmployer() {
    if (form.additionalEmployers.length >= 5) return;
    setForm((prev) => ({
      ...prev,
      additionalEmployers: [
        ...prev.additionalEmployers,
        {
          employerName: '',
          role: '',
          startDate: '',
          endDate: '',
          isCurrent: false,
          commercialRelevant: true,
          reasonForLeaving: '',
        },
      ],
    }));
  }

  function updateAdditionalEmployer(
    index: number,
    patch: Partial<ApplicationFormPayload['additionalEmployers'][number]>
  ) {
    setForm((prev) => {
      const next = [...prev.additionalEmployers];
      next[index] = { ...next[index], ...patch };
      return { ...prev, additionalEmployers: next };
    });
  }

  function removeAdditionalEmployer(index: number) {
    setForm((prev) => ({
      ...prev,
      additionalEmployers: prev.additionalEmployers.filter((_, i) => i !== index),
    }));
  }

  function validateStep(targetStep: number): boolean {
    const parsed = SUBMIT_APPLICATION_SCHEMA.safeParse(form);
    if (parsed.success) {
      setFieldErrors({});
      setBannerError(null);
      return true;
    }

    const baseRelevant = STEP_FIELDS[targetStep] || [];
    const relevantFields =
      targetStep === 1 && form.jobSlug === FLEX_JOB_SLUG
        ? [
            ...baseRelevant,
            'flexPreferredTerminal' as keyof ApplicationFormPayload,
            'flexDaysAvailable' as keyof ApplicationFormPayload,
            'fedexIdStatus' as keyof ApplicationFormPayload,
          ]
        : baseRelevant;
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const pathKey = issue.path[0] ? String(issue.path[0]) : '';
      if (relevantFields.includes(pathKey as keyof ApplicationFormPayload) && !errors[pathKey]) {
        errors[pathKey] = issue.message;
      }
    }

    if (targetStep === 4) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'additionalEmployers') {
          errors.additionalEmployers =
            issue.message || 'Complete or remove incomplete additional employer entries.';
        }
      }
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setBannerError('Please correct the highlighted entries before continuing.');
      return false;
    }

    setFieldErrors({});
    setBannerError(null);
    return true;
  }

  function handleNextStep() {
    if (!validateStep(step)) return;
    if (step === 5) {
      const docCheck = evaluateMissingRequiredDocuments({
        uploadedFileKinds: files.map((f) => f.file_kind),
        cdlUploadEnabled,
        dotMedicalUploadEnabled,
      });
      if (!docCheck.ok && docCheck.message) {
        setBannerError(docCheck.message);
        return;
      }
    }
    setStep((prev) => Math.min(6, prev + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handlePrevStep() {
    setBannerError(null);
    setStep((prev) => Math.max(1, prev - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function saveDraft(explicitResumeRequest: boolean): Promise<string | null> {
    setBannerError(null);
    if (explicitResumeRequest && (!form.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email))) {
      setFieldErrors((prev) => ({
        ...prev,
        email: 'Enter a valid email address in Step 1 so we can generate your save-and-resume link.',
      }));
      setBannerError('Enter a valid email address before saving your progress.');
      setStep(1);
      return null;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/applications/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resumeToken,
          explicitResumeRequest,
          answers: form,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerError(data.error || 'Unable to save progress.');
        return null;
      }

      setResumeToken(data.resumeToken);
      setReferenceNumber(data.referenceNumber);
      if (explicitResumeRequest) {
        setSaveReceipt({
          referenceNumber: data.referenceNumber,
          resumeUrl: data.resumeUrl,
          expiresAt: data.expiresAt,
          emailDelivered: Boolean(data.emailDelivered),
          emailNotice: data.emailNotice || '',
        });
      }
      return data.resumeToken as string;
    } catch {
      setBannerError('Network error while saving your application progress.');
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function deleteUploadedFile(fileId: string, tokenOverride?: string | null): Promise<boolean> {
    const token = tokenOverride ?? resumeToken;
    if (!token) {
      setBannerError('Unable to remove file without an active draft session.');
      return false;
    }

    setRemovingFileId(fileId);
    try {
      const res = await fetch('/api/applications/file', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          purpose: 'resume',
          fileId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerError(data.error || 'Unable to remove uploaded file.');
        return false;
      }
      setFiles((prev) => prev.filter((f) => f.id !== fileId));
      return true;
    } catch {
      setBannerError('Network error while removing file.');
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

    setBannerError(null);
    const mimeType = resolveUploadMimeType(file);
    const allowedMimes =
      fileKind === 'resume' ? ALLOWED_UPLOAD_MIME_TYPES : DOCUMENT_IMAGE_UPLOAD_MIME_TYPES;
    if (!allowedMimes.includes(mimeType as never)) {
      setBannerError(
        fileKind === 'resume'
          ? 'Unsupported format for Resume. Upload PDF, DOCX, JPG, PNG, or HEIC.'
          : `Unsupported format for ${formatApplicationFileKindLabel(fileKind)}. Upload PDF, JPG, PNG, or HEIC.`
      );
      return;
    }
    const maxBytes = fileKind === 'resume' ? MAX_RESUME_FILE_BYTES : MAX_APPLICATION_FILE_BYTES;
    if (file.size === 0 || file.size > maxBytes) {
      setBannerError(
        `File must be under ${Math.round(maxBytes / (1024 * 1024))} MB.`
      );
      return;
    }

    const previousIdsToReplace = replaceExisting
      ? files.filter((f) => f.file_kind === fileKind).map((f) => f.id)
      : [];

    setUploadingKind(fileKind);
    try {
      let token = resumeToken;
      if (!token) {
        token = await saveDraft(false);
      }
      if (!token) {
        setBannerError('Could not initialize secure upload session. Check your email in Step 1 and try again.');
        return;
      }

      // 1. Request short-lived signed upload URL
      const urlRes = await fetch('/api/applications/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          purpose: 'resume',
          fileKind,
          originalFilename: file.name,
          mimeType,
          byteSize: file.size,
        }),
      });
      const urlData = await urlRes.json();
      if (!urlRes.ok) {
        setBannerError(urlData.error || 'Could not start private upload.');
        return;
      }

      // 2. Upload file bytes directly to private Supabase bucket
      const uploadBody = toTypedUploadFile(file, mimeType);
      const supabase = createSupabaseBrowserPublicClient();
      if (supabase && urlData.uploadToken) {
        const { error: uploadErr } = await supabase.storage
          .from('applicant-files')
          .uploadToSignedUrl(urlData.storagePath, urlData.uploadToken, uploadBody);
        if (uploadErr) {
          setBannerError(uploadErr.message || 'Direct file upload failed.');
          return;
        }
      } else {
        const putRes = await fetch(urlData.signedUrl, {
          method: 'PUT',
          headers: { 'Content-Type': mimeType },
          body: uploadBody,
        });
        if (!putRes.ok) {
          setBannerError('File storage upload failed. Try again.');
          return;
        }
      }

      // 3. Server-side magic-byte signature verification + SHA-256 checksum
      const confirmRes = await fetch('/api/applications/upload-confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          purpose: 'resume',
          fileKind,
          storagePath: urlData.storagePath,
          originalFilename: file.name,
          mimeType,
          byteSize: file.size,
        }),
      });
      const confirmData = await confirmRes.json();
      if (!confirmRes.ok) {
        setBannerError(confirmData.error || 'File signature verification failed.');
        return;
      }

      const confirmedFile = confirmData.file as ApplicantFileMeta;
      setFiles((prev) => [confirmedFile, ...prev]);

      // Remove prior files of the same kind only after the replacement succeeds
      for (const oldId of previousIdsToReplace) {
        await deleteUploadedFile(oldId, token);
      }
    } catch {
      setBannerError('Unexpected error during file upload.');
    } finally {
      setUploadingKind(null);
    }
  }

  async function handleSubmitApplication() {
    if (submitting) return;
    setBannerError(null);

    const parsed = SUBMIT_APPLICATION_SCHEMA.safeParse(form);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0] ? String(issue.path[0]) : 'form';
        if (!errors[k]) errors[k] = issue.message;
      }
      setFieldErrors(errors);
      setBannerError(parsed.error.issues[0]?.message || 'Complete all required fields before submitting.');
      return;
    }

    const docCheck = evaluateMissingRequiredDocuments({
      uploadedFileKinds: files.map((f) => f.file_kind),
      cdlUploadEnabled,
      dotMedicalUploadEnabled,
    });
    if (!docCheck.ok && docCheck.message) {
      setBannerError(docCheck.message);
      setStep(5);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/applications/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resumeToken,
          answers: form,
          ...(voluntaryDemographicsEnabled ? { voluntaryDemographics: voluntaryDemo } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerError(data.error || 'Unable to submit application.');
        setSubmitting(false);
        return;
      }

      router.push(data.confirmationUrl);
    } catch {
      setBannerError('Network error while submitting application.');
      setSubmitting(false);
    }
  }

  async function copyResumeLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setBannerError('Clipboard unavailable. Select and copy the link manually.');
    }
  }

  const inputBase =
    'mt-1.5 w-full min-h-[44px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-sm text-[#0E0B1F] placeholder:text-[#5C586E]/60 focus:border-[#200C78] focus:outline-none';

  return (
    <div className="space-y-6">
      {/* Progress bar & selected position summary */}
      <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#B34100]">
              Step {step} of 6 — {STEPS[step - 1].label}
            </p>
            <h1 className="font-display-italic mt-1 text-2xl uppercase leading-none text-[#0E0B1F] sm:text-4xl">
              {selectedJob
                ? `${selectedJob.title} (${selectedJob.days_schedule})`
                : 'Employment Application'}
            </h1>
            <p className="mt-1.5 font-mono text-xs text-[#5C586E] tabular-nums">
              {selectedJob?.hours_schedule} · {selectedJob?.terminal_location}
              {referenceNumber ? ` · Ref: ${referenceNumber}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={() => saveDraft(true)}
            disabled={saving || submitting}
            className="inline-flex min-h-[44px] items-center gap-2 border border-[#0E0B1F] bg-[#F7F6F2] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:border-[#F4640C] hover:bg-[#FFFFFF] disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <BookmarkCheck className="h-4 w-4 text-[#B34100]" aria-hidden="true" />
            )}
            <span>{saving ? 'Saving...' : 'Save & Continue Later'}</span>
          </button>
        </div>

        {/* 6-step tracker */}
        <nav aria-label="Application progress" className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {STEPS.map((s) => {
            const active = step === s.id;
            const completed = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (s.id < step || validateStep(step)) {
                    setStep(s.id);
                  }
                }}
                className={`min-h-[44px] border px-2 py-2 text-left transition-colors ${
                  active
                    ? 'border-[#F4640C] bg-[#0E0B1F] text-[#F7F6F2]'
                    : completed
                      ? 'border-[#15803D]/40 bg-[#F7F6F2] text-[#0E0B1F]'
                      : 'border-[#DDD9CF] bg-[#FFFFFF] text-[#5C586E]'
                }`}
              >
                <span className="block font-mono text-[10px] font-bold uppercase tabular-nums">
                  Step 0{s.id}
                </span>
                <span className="mt-0.5 block truncate text-xs font-semibold">{s.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Save-and-resume confirmation + Staging Testing Fallback */}
      {saveReceipt && (
        <div
          role="status"
          className="border border-[#15803D]/40 bg-[#FFFFFF] p-5 text-sm text-[#0E0B1F]"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-semibold">
                Draft saved — Reference Number:{' '}
                <span className="font-mono text-[#200C78] tabular-nums">
                  {saveReceipt.referenceNumber}
                </span>
              </p>
              <p className="text-xs text-[#5C586E]">
                {saveReceipt.emailDelivered
                  ? saveReceipt.emailNotice
                  : `Email status: ${saveReceipt.emailNotice}`}
              </p>

              {isStaging && saveReceipt.resumeUrl && (
                <div className="mt-3 border border-[#F4640C]/40 bg-[#F7F6F2] p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#B34100]">
                    Staging Testing Fallback — Your Private Resume Link
                  </p>
                  <p className="mt-1 text-xs text-[#5C586E]">
                    SMTP email delivery is deferred in staging. Copy or open your expiring private
                    resume link below:
                  </p>
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <code className="min-w-0 flex-1 overflow-x-auto border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-2 font-mono text-xs text-[#0E0B1F]">
                      {saveReceipt.resumeUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyResumeLink(saveReceipt.resumeUrl!)}
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 bg-[#0E0B1F] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#200C78]"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#F4640C]" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Privacy guardrail callout */}
      <div className="border border-[#DDD9CF] bg-[#FFFFFF] px-5 py-3.5 text-xs text-[#5C586E]">
        <p className="flex items-start gap-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B34100]" aria-hidden="true" />
          <span>
            <strong className="text-[#0E0B1F]">Privacy notice:</strong> Never enter your Social
            Security Number (SSN), date of birth, driver&apos;s license number, MVR,
            Clearinghouse, or drug/background test records on this intake form. Required CDL and
            DOT medical card images are uploaded directly into private recruiting storage in Step 5.
            If you advance, regulated screening is handled separately through First Advantage.
          </span>
        </p>
      </div>

      {bannerError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 border border-[#B91C1C]/40 bg-[#FFFFFF] p-4 text-sm text-[#B91C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{bannerError}</span>
        </div>
      )}

      {/* Step Content */}
      <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 sm:p-8">
        {step === 1 && (
          <div className="space-y-5">
            <h2 className="border-b border-[#DDD9CF] pb-3 text-lg font-bold text-[#0E0B1F]">
              Step 1: Position &amp; Contact Information
            </h2>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="jobSlug" className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  Position / Terminal Opening *
                </label>
                {jobs.some((j) => j.slug === FLEX_JOB_SLUG) && !isFlexMode && (
                  <button
                    type="button"
                    onClick={() => updateField('jobSlug', FLEX_JOB_SLUG)}
                    className="text-xs font-bold uppercase tracking-wider text-[#B34100] underline hover:text-[#200C78]"
                  >
                    Switch to Apply as Flex Driver
                  </button>
                )}
              </div>
              <select
                id="jobSlug"
                value={form.jobSlug}
                onChange={(e) => updateField('jobSlug', e.target.value)}
                className={inputBase}
              >
                {jobs.map((job) => (
                  <option key={job.slug} value={job.slug}>
                    {job.title} — {job.days_schedule} ({job.hours_schedule})
                  </option>
                ))}
              </select>
              {selectedJob && (
                <p className="mt-1.5 text-xs leading-relaxed text-[#5C586E]">
                  {selectedJob.standard_copy}
                </p>
              )}
            </div>

            {isFlexMode && (
              <div className="space-y-4 border-2 border-[#200C78]/30 bg-[#F7F6F2] p-4 sm:p-5">
                <div className="border-b border-[#DDD9CF] pb-2.5">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-[#200C78]">
                    Flex Driver Program Details
                  </h3>
                  <p className="mt-1 text-xs text-[#5C586E]">
                    Specify your preferred terminal, weekly availability (1–7 days), hours,
                    restrictions, and FedEx ID status. Work is offered as needed with no recurring
                    commitment.
                  </p>
                </div>

                <div>
                  <span className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                    Preferred Terminal *
                  </span>
                  {selectableFlexTerminals !== null && selectableFlexTerminals.length === 0 ? (
                    <p className="mt-2 border border-[#B91C1C]/30 bg-[#FFFFFF] px-3 py-2 text-xs text-[#B91C1C]">
                      No terminals are currently active for Flex assignments.
                    </p>
                  ) : (
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {(selectableFlexTerminals !== null
                        ? [
                            ...selectableFlexTerminals.map((t) => ({
                              value: t.code,
                              label: `${t.name} (${t.city})`,
                            })),
                            ...(selectableFlexTerminals.length >= 2
                              ? [
                                  {
                                    value: 'either',
                                    label: `Either Terminal (${selectableFlexTerminals
                                      .map((t) => t.code)
                                      .join(' or ')})`,
                                  },
                                ]
                              : []),
                          ]
                        : FLEX_TERMINAL_PREFERENCES.map((termOpt) => ({
                            value: termOpt,
                            label:
                              termOpt === '170'
                                ? 'Terminal 170 (Lewisberry)'
                                : termOpt === '176'
                                  ? 'Terminal 176 (Middletown)'
                                  : 'Either Terminal (170 or 176)',
                          }))
                      ).map((opt) => (
                        <label
                          key={opt.value}
                          className={`flex min-h-[44px] cursor-pointer items-center gap-2 border px-3 py-2 text-xs font-medium ${
                            form.flexPreferredTerminal === opt.value
                              ? 'border-[#200C78] bg-[#FFFFFF] font-semibold text-[#200C78]'
                              : 'border-[#DDD9CF] bg-[#FFFFFF] text-[#0E0B1F]'
                          }`}
                        >
                          <input
                            type="radio"
                            name="flexPreferredTerminal"
                            value={opt.value}
                            checked={form.flexPreferredTerminal === opt.value}
                            onChange={() => updateField('flexPreferredTerminal', opt.value)}
                            className="h-4 w-4 accent-[#200C78]"
                          />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  {fieldErrors.flexPreferredTerminal && (
                    <p className="mt-1 text-xs text-[#B91C1C]">
                      {fieldErrors.flexPreferredTerminal}
                    </p>
                  )}
                </div>

                <div>
                  <span className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                    Available Days (Sunday–Saturday) *
                  </span>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {FLEX_DAYS.map((day) => {
                      const checked = form.flexDaysAvailable.includes(day);
                      return (
                        <label
                          key={day}
                          className={`flex min-h-[42px] cursor-pointer items-center gap-2 border px-3 py-2 text-xs ${
                            checked
                              ? 'border-[#200C78] bg-[#FFFFFF] font-semibold text-[#200C78]'
                              : 'border-[#DDD9CF] bg-[#FFFFFF] text-[#0E0B1F]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleFlexDay(day)}
                            className="h-4 w-4 accent-[#200C78]"
                          />
                          <span>{day}</span>
                        </label>
                      );
                    })}
                  </div>
                  {fieldErrors.flexDaysAvailable && (
                    <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.flexDaysAvailable}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="flexPreferredHours"
                      className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                    >
                      Preferred Hours / Shift Window
                    </label>
                    <input
                      id="flexPreferredHours"
                      type="text"
                      value={form.flexPreferredHours}
                      onChange={(e) => updateField('flexPreferredHours', e.target.value)}
                      className={inputBase}
                      placeholder="e.g., Weekends daytime, evenings after 3 PM"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="fedexIdStatus"
                      className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                    >
                      FedEx ID Status *
                    </label>
                    <select
                      id="fedexIdStatus"
                      value={form.fedexIdStatus}
                      onChange={(e) => {
                        const nextStatus = e.target.value as ApplicationFormPayload['fedexIdStatus'];
                        updateField('fedexIdStatus', nextStatus);
                        if (nextStatus !== 'active' && nextStatus !== 'expired_or_former') {
                          updateField('fedexIdNumber', '');
                        }
                      }}
                      className={inputBase}
                    >
                      <option value="">Select FedEx ID status...</option>
                      {FEDEX_ID_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {status === 'active'
                            ? 'Active FedEx ID'
                            : status === 'expired_or_former'
                              ? 'Expired / Former FedEx ID'
                              : status === 'none'
                                ? 'No FedEx ID (First Advantage & FedEx approval needed)'
                                : 'Unsure'}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.fedexIdStatus && (
                      <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.fedexIdStatus}</p>
                    )}
                  </div>

                  {(form.fedexIdStatus === 'active' ||
                    form.fedexIdStatus === 'expired_or_former') && (
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="fedexIdNumber"
                        className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                      >
                        FedEx ID number (if known)
                      </label>
                      <input
                        id="fedexIdNumber"
                        type="text"
                        value={form.fedexIdNumber}
                        onChange={(e) => updateField('fedexIdNumber', e.target.value)}
                        className={inputBase}
                        placeholder="Optional — enter your FedEx ID number if known"
                      />
                      {fieldErrors.fedexIdNumber && (
                        <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.fedexIdNumber}</p>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="flexRestrictions"
                    className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                  >
                    Scheduling Restrictions or Other Commitments
                  </label>
                  <input
                    id="flexRestrictions"
                    type="text"
                    value={form.flexRestrictions}
                    onChange={(e) => updateField('flexRestrictions', e.target.value)}
                    className={inputBase}
                    placeholder="e.g., Primary job Mon–Fri until 2 PM, cannot run Sundays"
                  />
                </div>

                <div>
                  <label
                    htmlFor="flexNotes"
                    className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                  >
                    Flex Availability Notes
                  </label>
                  <textarea
                    id="flexNotes"
                    rows={2}
                    value={form.flexNotes}
                    onChange={(e) => updateField('flexNotes', e.target.value)}
                    className={inputBase}
                    placeholder="Any helpful context about notice time needed, preferred runs, or terminal proximity."
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="legalName" className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  Legal Full Name *
                </label>
                <input
                  id="legalName"
                  type="text"
                  autoComplete="name"
                  value={form.legalName}
                  onChange={(e) => updateField('legalName', e.target.value)}
                  className={inputBase}
                  placeholder="First Middle Last"
                />
                {fieldErrors.legalName && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.legalName}</p>
                )}
              </div>

              <div>
                <label htmlFor="preferredName" className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  Preferred Name
                </label>
                <input
                  id="preferredName"
                  type="text"
                  value={form.preferredName}
                  onChange={(e) => updateField('preferredName', e.target.value)}
                  className={inputBase}
                  placeholder="Optional"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="email" className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  Email Address *
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  className={inputBase}
                  placeholder="you@example.com"
                />
                {fieldErrors.email && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.email}</p>
                )}
              </div>

              <div>
                <label htmlFor="mobilePhone" className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  Mobile Phone *
                </label>
                <input
                  id="mobilePhone"
                  type="tel"
                  autoComplete="tel"
                  value={form.mobilePhone}
                  onChange={(e) => updateField('mobilePhone', e.target.value)}
                  className={inputBase}
                  placeholder="(717) 555-0140"
                />
                {fieldErrors.mobilePhone && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.mobilePhone}</p>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="streetAddress"
                className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
              >
                Street Address *
              </label>
              <input
                id="streetAddress"
                type="text"
                autoComplete="street-address"
                maxLength={160}
                value={form.streetAddress}
                onChange={(e) => updateField('streetAddress', e.target.value)}
                className={inputBase}
                placeholder="123 Main St"
              />
              {fieldErrors.streetAddress && (
                <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.streetAddress}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="city" className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  City *
                </label>
                <input
                  id="city"
                  type="text"
                  autoComplete="address-level2"
                  value={form.city}
                  onChange={(e) => updateField('city', e.target.value)}
                  className={inputBase}
                  placeholder="Lewisberry or Middletown"
                />
                {fieldErrors.city && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.city}</p>
                )}
              </div>

              <div>
                <label htmlFor="state" className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  State (2-Letter) *
                </label>
                <input
                  id="state"
                  type="text"
                  maxLength={2}
                  value={form.state}
                  onChange={(e) => updateField('state', e.target.value.toUpperCase())}
                  className={inputBase}
                  placeholder="PA"
                />
                {fieldErrors.state && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.state}</p>
                )}
              </div>

              <div>
                <label htmlFor="zip" className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  ZIP Code *
                </label>
                <input
                  id="zip"
                  type="text"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  value={form.zip}
                  onChange={(e) => updateField('zip', e.target.value)}
                  className={inputBase}
                  placeholder="17339"
                />
                {fieldErrors.zip && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.zip}</p>
                )}
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                Preferred Contact Method *
              </span>
              <div className="mt-2 flex flex-wrap gap-3">
                {PREFERRED_CONTACTS.map((opt) => (
                  <label
                    key={opt}
                    className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 border px-4 py-2 text-sm capitalize ${
                      form.preferredContact === opt
                        ? 'border-[#200C78] bg-[#F7F6F2] font-semibold text-[#200C78]'
                        : 'border-[#DDD9CF] bg-[#FFFFFF] text-[#0E0B1F]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="preferredContact"
                      value={opt}
                      checked={form.preferredContact === opt}
                      onChange={() => updateField('preferredContact', opt)}
                      className="h-4 w-4 accent-[#200C78]"
                    />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="howHeard"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  How Did You Hear About Us? (Optional)
                </label>
                <select
                  id="howHeard"
                  value={form.howHeard}
                  onChange={(e) =>
                    updateField('howHeard', e.target.value as ApplicationFormPayload['howHeard'])
                  }
                  className={inputBase}
                >
                  <option value="">Select source (optional)...</option>
                  {HOW_HEARD_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {HOW_HEARD_LABELS[opt]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="howHeardDetail"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Source / Referral Detail (Optional)
                </label>
                <input
                  id="howHeardDetail"
                  type="text"
                  maxLength={120}
                  value={form.howHeardDetail}
                  onChange={(e) => updateField('howHeardDetail', e.target.value)}
                  className={inputBase}
                  placeholder="Optional referrer name, event, or site"
                />
                {fieldErrors.howHeardDetail && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.howHeardDetail}</p>
                )}
              </div>
            </div>

            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 border border-[#DDD9CF] bg-[#F7F6F2] p-3.5 text-sm">
              <input
                type="checkbox"
                checked={form.age21Confirmed}
                onChange={(e) => updateField('age21Confirmed', e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[#200C78]"
              />
              <span>
                I confirm that I am at least 21 years of age. *
              </span>
            </label>
            {fieldErrors.age21Confirmed && (
              <p className="text-xs text-[#B91C1C]">{fieldErrors.age21Confirmed}</p>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <h2 className="border-b border-[#DDD9CF] pb-3 text-lg font-bold text-[#0E0B1F]">
              Step 2: Work Eligibility &amp; Commercial Driving Experience
            </h2>

            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                Are you legally authorized to work in the United States? *
              </span>
              <div className="mt-2 flex flex-wrap gap-3">
                {(['yes', 'no'] as const).map((val) => (
                  <label
                    key={val}
                    className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 border px-4 py-2 text-sm capitalize ${
                      form.authorizedToWork === val
                        ? 'border-[#200C78] bg-[#F7F6F2] font-semibold text-[#200C78]'
                        : 'border-[#DDD9CF] bg-[#FFFFFF]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="authorizedToWork"
                      checked={form.authorizedToWork === val}
                      onChange={() => updateField('authorizedToWork', val)}
                      className="h-4 w-4 accent-[#200C78]"
                    />
                    <span>{val === 'yes' ? 'Yes' : 'No'}</span>
                  </label>
                ))}
              </div>
              {fieldErrors.authorizedToWork && (
                <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.authorizedToWork}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="cdlStatus" className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  Current CDL Status *
                </label>
                <select
                  id="cdlStatus"
                  value={form.cdlStatus}
                  onChange={(e) =>
                    updateField('cdlStatus', e.target.value as ApplicationFormPayload['cdlStatus'])
                  }
                  className={inputBase}
                >
                  <option value="">Select CDL status...</option>
                  {CDL_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s.replace(/_/g, ' ').toUpperCase()}
                    </option>
                  ))}
                </select>
                {fieldErrors.cdlStatus && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.cdlStatus}</p>
                )}
              </div>

              <div>
                <label htmlFor="cdlClass" className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  CDL Class *
                </label>
                <select
                  id="cdlClass"
                  value={form.cdlClass}
                  onChange={(e) =>
                    updateField('cdlClass', e.target.value as ApplicationFormPayload['cdlClass'])
                  }
                  className={inputBase}
                >
                  <option value="">Select class...</option>
                  {CDL_CLASSES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                {fieldErrors.cdlClass && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.cdlClass}</p>
                )}
              </div>

              <div>
                <label htmlFor="cdlState" className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  Issuing State (2-Letter) {form.cdlStatus !== 'none' ? '*' : ''}
                </label>
                <input
                  id="cdlState"
                  type="text"
                  maxLength={2}
                  value={form.cdlState}
                  onChange={(e) => updateField('cdlState', e.target.value.toUpperCase())}
                  className={inputBase}
                  placeholder="PA"
                />
                {fieldErrors.cdlState && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.cdlState}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="cdlExpiration"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  CDL Expiration (MM/YYYY) *
                </label>
                <input
                  id="cdlExpiration"
                  type="text"
                  value={form.cdlExpiration}
                  onChange={(e) => updateField('cdlExpiration', e.target.value)}
                  className={inputBase}
                  placeholder="08/2028"
                />
                {fieldErrors.cdlExpiration && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.cdlExpiration}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="commercialDrivingYears"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Years of Commercial Driving Experience *
                </label>
                <input
                  id="commercialDrivingYears"
                  type="text"
                  inputMode="numeric"
                  value={form.commercialDrivingYears}
                  onChange={(e) => updateField('commercialDrivingYears', e.target.value)}
                  className={inputBase}
                  placeholder="e.g. 3 (enter 0 if none)"
                />
                {fieldErrors.commercialDrivingYears && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.commercialDrivingYears}</p>
                )}
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                Current Endorsements (Check all held)
              </span>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ALLOWED_ENDORSEMENTS.map((label) => {
                  const checked = form.endorsements.includes(label);
                  return (
                    <label
                      key={label}
                      className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 border px-3 py-2 text-sm ${
                        checked ? 'border-[#200C78] bg-[#F7F6F2] font-medium' : 'border-[#DDD9CF]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleEndorsement(label)}
                        className="h-4 w-4 accent-[#200C78]"
                      />
                      <span>{label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <span className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  I have at least 2 years of verifiable tractor-trailer experience in the last 3 years *
                </span>
                <div className="mt-2 flex flex-wrap gap-3">
                  {(['yes', 'no'] as const).map((val) => (
                    <label
                      key={val}
                      className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 border px-4 py-2 text-sm capitalize ${
                        form.tractorTrailer2of3 === val
                          ? 'border-[#200C78] bg-[#F7F6F2] font-semibold text-[#200C78]'
                          : 'border-[#DDD9CF] bg-[#FFFFFF]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="tractorTrailer2of3"
                        checked={form.tractorTrailer2of3 === val}
                        onChange={() => updateField('tractorTrailer2of3', val)}
                        className="h-4 w-4 accent-[#200C78]"
                      />
                      <span>{val === 'yes' ? 'Yes' : 'No'}</span>
                    </label>
                  ))}
                </div>
                {fieldErrors.tractorTrailer2of3 && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.tractorTrailer2of3}</p>
                )}
              </div>

              <div>
                <span className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                  I have at least 5 years of verifiable tractor-trailer experience in the last 10 years *
                </span>
                <div className="mt-2 flex flex-wrap gap-3">
                  {(['yes', 'no'] as const).map((val) => (
                    <label
                      key={val}
                      className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 border px-4 py-2 text-sm capitalize ${
                        form.tractorTrailer5of10 === val
                          ? 'border-[#200C78] bg-[#F7F6F2] font-semibold text-[#200C78]'
                          : 'border-[#DDD9CF] bg-[#FFFFFF]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="tractorTrailer5of10"
                        checked={form.tractorTrailer5of10 === val}
                        onChange={() => updateField('tractorTrailer5of10', val)}
                        className="h-4 w-4 accent-[#200C78]"
                      />
                      <span>{val === 'yes' ? 'Yes' : 'No'}</span>
                    </label>
                  ))}
                </div>
                {fieldErrors.tractorTrailer5of10 && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.tractorTrailer5of10}</p>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="tractorTrailerMonths"
                className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
              >
                Approximate Months of Tractor-Trailer Experience (Optional / Informational)
              </label>
              <input
                id="tractorTrailerMonths"
                type="text"
                inputMode="numeric"
                value={form.tractorTrailerMonths}
                onChange={(e) => updateField('tractorTrailerMonths', e.target.value)}
                className={inputBase}
                placeholder="e.g. 24 (optional)"
              />
              {fieldErrors.tractorTrailerMonths && (
                <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.tractorTrailerMonths}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="linehaulPdExperience"
                className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
              >
                Linehaul / P&amp;D / Doubles Experience Summary
              </label>
              <textarea
                id="linehaulPdExperience"
                rows={3}
                value={form.linehaulPdExperience}
                onChange={(e) => updateField('linehaulPdExperience', e.target.value)}
                className={inputBase}
                placeholder="Briefly describe tractor-trailer, doubles, night linehaul, or regional route background."
              />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <h2 className="border-b border-[#DDD9CF] pb-3 text-lg font-bold text-[#0E0B1F]">
              Step 3: Availability, Safety &amp; Medical Readiness
            </h2>

            <div>
              <label
                htmlFor="scheduleAvailability"
                className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
              >
                Schedule &amp; Shift Availability {isFlexMode ? '(Optional)' : '*'}
              </label>
              <textarea
                id="scheduleAvailability"
                rows={3}
                value={form.scheduleAvailability}
                onChange={(e) => updateField('scheduleAvailability', e.target.value)}
                className={inputBase}
                placeholder="Confirm availability for the selected terminal schedule, weekends/nights if applicable, or preferred coverage."
              />
              {fieldErrors.scheduleAvailability && (
                <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.scheduleAvailability}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="startAvailability"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Earliest Availability to Start *
                </label>
                <select
                  id="startAvailability"
                  value={form.startAvailability}
                  onChange={(e) =>
                    updateField(
                      'startAvailability',
                      e.target.value as ApplicationFormPayload['startAvailability']
                    )
                  }
                  className={inputBase}
                >
                  <option value="">Select timeframe...</option>
                  {START_AVAILABILITY.map((val) => (
                    <option key={val} value={val}>
                      {val === 'immediate'
                        ? 'Immediate'
                        : val === 'two_weeks'
                          ? 'Two Weeks Notice'
                          : 'Flexible / Specific Date'}
                    </option>
                  ))}
                </select>
                {fieldErrors.startAvailability && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.startAvailability}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="startDateNote"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Target Start Date or Notice Details
                </label>
                <input
                  id="startDateNote"
                  type="text"
                  value={form.startDateNote}
                  onChange={(e) => updateField('startDateNote', e.target.value)}
                  className={inputBase}
                  placeholder="Optional (e.g. Available next Monday)"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="meetJobFunctions"
                className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
              >
                Can you perform the essential functions of this driving position with or without reasonable accommodation? *
              </label>
              <select
                id="meetJobFunctions"
                value={form.meetJobFunctions}
                onChange={(e) =>
                  updateField(
                    'meetJobFunctions',
                    e.target.value as ApplicationFormPayload['meetJobFunctions']
                  )
                }
                className={inputBase}
              >
                <option value="">Select option...</option>
                {ACCOMMODATION_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt === 'yes'
                      ? 'Yes'
                      : opt === 'no'
                        ? 'No'
                        : 'Prefer to discuss reasonable accommodation'}
                  </option>
                ))}
              </select>
              {fieldErrors.meetJobFunctions && (
                <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.meetJobFunctions}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="dotMedicalCardStatus"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  DOT Medical Card Status *
                </label>
                <select
                  id="dotMedicalCardStatus"
                  value={form.dotMedicalCardStatus}
                  onChange={(e) =>
                    updateField(
                      'dotMedicalCardStatus',
                      e.target.value as ApplicationFormPayload['dotMedicalCardStatus']
                    )
                  }
                  className={inputBase}
                >
                  <option value="">Select status...</option>
                  {DOT_MEDICAL_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s === 'current'
                        ? 'Current Valid Medical Card'
                        : s === 'expiring_soon'
                          ? 'Current — Expiring Within 60 Days'
                          : s === 'expired'
                            ? 'Expired / Renewal Needed'
                            : 'Do Not Currently Hold One'}
                    </option>
                  ))}
                </select>
                {fieldErrors.dotMedicalCardStatus && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.dotMedicalCardStatus}</p>
                )}
              </div>

              {(form.dotMedicalCardStatus === 'current' ||
                form.dotMedicalCardStatus === 'expiring_soon') && (
                <div>
                  <label
                    htmlFor="dotMedicalExpiration"
                    className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                  >
                    Medical Card Expiration (MM/YYYY) *
                  </label>
                  <input
                    id="dotMedicalExpiration"
                    type="text"
                    value={form.dotMedicalExpiration}
                    onChange={(e) => updateField('dotMedicalExpiration', e.target.value)}
                    className={inputBase}
                    placeholder="08/2027"
                  />
                  {fieldErrors.dotMedicalExpiration && (
                    <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.dotMedicalExpiration}</p>
                  )}
                </div>
              )}
            </div>

            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 border border-[#DDD9CF] bg-[#F7F6F2] p-3.5 text-sm">
              <input
                type="checkbox"
                checked={form.complySafetyAttendanceDrugAlcohol}
                onChange={(e) =>
                  updateField('complySafetyAttendanceDrugAlcohol', e.target.checked)
                }
                className="mt-0.5 h-5 w-5 shrink-0 accent-[#200C78]"
              />
              <span>
                I confirm my willingness to comply with 52 Logistics safety standards, attendance
                expectations, FMCSA DOT qualification rules, and workplace drug/alcohol policies. *
              </span>
            </label>
            {fieldErrors.complySafetyAttendanceDrugAlcohol && (
              <p className="text-xs text-[#B91C1C]">
                {fieldErrors.complySafetyAttendanceDrugAlcohol}
              </p>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <h2 className="border-b border-[#DDD9CF] pb-3 text-lg font-bold text-[#0E0B1F]">
              Step 4: Current &amp; Recent Employment History
            </h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="currentEmployerName"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Current or Most Recent Employer *
                </label>
                <input
                  id="currentEmployerName"
                  type="text"
                  value={form.currentEmployerName}
                  onChange={(e) => updateField('currentEmployerName', e.target.value)}
                  className={inputBase}
                  placeholder="Company / Carrier Name"
                />
                {fieldErrors.currentEmployerName && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.currentEmployerName}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="currentEmployerRole"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Role / Position Held *
                </label>
                <input
                  id="currentEmployerRole"
                  type="text"
                  value={form.currentEmployerRole}
                  onChange={(e) => updateField('currentEmployerRole', e.target.value)}
                  className={inputBase}
                  placeholder="Class A Linehaul Driver"
                />
                {fieldErrors.currentEmployerRole && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.currentEmployerRole}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="currentEmployerStart"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Start Date (MM/YYYY) *
                </label>
                <input
                  id="currentEmployerStart"
                  type="text"
                  value={form.currentEmployerStart}
                  onChange={(e) => updateField('currentEmployerStart', e.target.value)}
                  className={inputBase}
                  placeholder="03/2023"
                />
                {fieldErrors.currentEmployerStart && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.currentEmployerStart}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="currentEmployerEnd"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  End Date (if not current)
                </label>
                <input
                  id="currentEmployerEnd"
                  type="text"
                  disabled={form.currentEmployerIsCurrent}
                  value={form.currentEmployerIsCurrent ? 'Present' : form.currentEmployerEnd}
                  onChange={(e) => updateField('currentEmployerEnd', e.target.value)}
                  className={`${inputBase} disabled:bg-[#F7F6F2]`}
                  placeholder="MM/YYYY"
                />
              </div>

              <div className="flex items-end">
                <label className="flex min-h-[44px] w-full cursor-pointer items-center gap-2 border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={form.currentEmployerIsCurrent}
                    onChange={(e) => updateField('currentEmployerIsCurrent', e.target.checked)}
                    className="h-4 w-4 accent-[#200C78]"
                  />
                  <span>I currently work here</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="permissionToContact"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  May recruiting contact this employer? *
                </label>
                <select
                  id="permissionToContact"
                  value={form.permissionToContact}
                  onChange={(e) =>
                    updateField(
                      'permissionToContact',
                      e.target.value as ApplicationFormPayload['permissionToContact']
                    )
                  }
                  className={inputBase}
                >
                  <option value="">Select permission...</option>
                  {CONTACT_EMPLOYER_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt === 'yes'
                        ? 'Yes'
                        : opt === 'no'
                          ? 'No — please do not contact now'
                          : 'Only after conditional offer'}
                    </option>
                  ))}
                </select>
                {fieldErrors.permissionToContact && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.permissionToContact}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reasonForLeaving"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Reason for Seeking Change / Leaving
                </label>
                <input
                  id="reasonForLeaving"
                  type="text"
                  value={form.reasonForLeaving}
                  onChange={(e) => updateField('reasonForLeaving', e.target.value)}
                  className={inputBase}
                  placeholder="Optional"
                />
              </div>
            </div>

            {/* Repeatable Additional Employers */}
            <div className="border-t border-[#DDD9CF] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#0E0B1F]">
                    Additional Relevant Commercial Employers (Up to 5)
                  </h3>
                  <p className="text-xs text-[#5C586E]">
                    Add prior driving or commercial experience helpful for recruiting review.
                  </p>
                </div>
                {form.additionalEmployers.length < 5 && (
                  <button
                    type="button"
                    onClick={addAdditionalEmployer}
                    className="inline-flex min-h-[44px] items-center gap-1.5 border border-[#200C78] bg-[#FFFFFF] px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#200C78] hover:bg-[#200C78] hover:text-[#F7F6F2]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add Employer</span>
                  </button>
                )}
              </div>

              {fieldErrors.additionalEmployers && (
                <p className="mt-2 text-xs text-[#B91C1C]">{fieldErrors.additionalEmployers}</p>
              )}

              <div className="mt-4 space-y-4">
                {form.additionalEmployers.map((emp, idx) => (
                  <div key={idx} className="border border-[#DDD9CF] bg-[#F7F6F2] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold uppercase text-[#0E0B1F]">
                        Prior Employer #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeAdditionalEmployer(idx)}
                        className="inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold text-[#B91C1C] hover:underline"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <input
                        type="text"
                        value={emp.employerName}
                        onChange={(e) =>
                          updateAdditionalEmployer(idx, { employerName: e.target.value })
                        }
                        className={inputBase}
                        placeholder="Employer Name *"
                      />
                      <input
                        type="text"
                        value={emp.role}
                        onChange={(e) => updateAdditionalEmployer(idx, { role: e.target.value })}
                        className={inputBase}
                        placeholder="Role / Title *"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <input
                        type="text"
                        value={emp.startDate}
                        onChange={(e) =>
                          updateAdditionalEmployer(idx, { startDate: e.target.value })
                        }
                        className={inputBase}
                        placeholder="Start (MM/YYYY) *"
                      />
                      <input
                        type="text"
                        value={emp.endDate}
                        onChange={(e) => updateAdditionalEmployer(idx, { endDate: e.target.value })}
                        className={inputBase}
                        placeholder="End (MM/YYYY)"
                      />
                      <input
                        type="text"
                        value={emp.reasonForLeaving}
                        onChange={(e) =>
                          updateAdditionalEmployer(idx, { reasonForLeaving: e.target.value })
                        }
                        className={inputBase}
                        placeholder="Reason for leaving"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-5">
            <h2 className="border-b border-[#DDD9CF] pb-3 text-lg font-bold text-[#0E0B1F]">
              Step 5: Qualification Documents &amp; Resume
            </h2>

            <p className="text-sm text-[#5C586E]">
              Upload photos or PDFs of your required qualification documents directly into our
              private server-verified storage bucket accessible only to authorized recruiting and
              administrative personnel. Resume upload is optional.
            </p>

            <div className="border border-[#F4640C]/40 bg-[#F7F6F2] p-4 text-xs text-[#0E0B1F]">
              <strong>Prohibited uploads:</strong> Do NOT upload Social Security cards, birth
              certificates, MVR reports, Clearinghouse queries, or drug/background test records.
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {(
                [
                  {
                    kind: 'cdl_front' as const,
                    title: formatApplicationFileKindLabel('cdl_front'),
                    required: cdlUploadEnabled,
                    description: 'Front of your current Commercial Driver License',
                    formatNote: 'PDF, JPG, PNG, or HEIC · Max 15 MB',
                    accept: 'image/*,application/pdf',
                    allowCamera: true,
                  },
                  {
                    kind: 'cdl_back' as const,
                    title: formatApplicationFileKindLabel('cdl_back'),
                    required: cdlUploadEnabled,
                    description: 'Back of your current Commercial Driver License',
                    formatNote: 'PDF, JPG, PNG, or HEIC · Max 15 MB',
                    accept: 'image/*,application/pdf',
                    allowCamera: true,
                  },
                  {
                    kind: 'dot_medical_card' as const,
                    title: formatApplicationFileKindLabel('dot_medical_card'),
                    required: dotMedicalUploadEnabled,
                    description: 'Current valid Medical Examiner Certificate',
                    formatNote: 'PDF, JPG, PNG, or HEIC · Max 15 MB',
                    accept: 'image/*,application/pdf',
                    allowCamera: true,
                  },
                  {
                    kind: 'resume' as const,
                    title: formatApplicationFileKindLabel('resume'),
                    required: false,
                    description: 'Work history summary (optional)',
                    formatNote: 'PDF, DOCX, JPG, PNG, or HEIC · Max 10 MB',
                    accept: 'image/*,application/pdf,.docx',
                    allowCamera: true,
                  },
                ] as const
              ).map((card) => {
                const uploadedForKind = files.filter((f) => f.file_kind === card.kind);
                const latestFile = uploadedForKind[0];
                const isUploading = uploadingKind === card.kind;
                const isRemoving = latestFile && removingFileId === latestFile.id;
                return (
                  <div
                    key={card.kind}
                    className={`border p-5 space-y-3 ${
                      latestFile
                        ? 'border-[#15803D]/50 bg-[#FFFFFF]'
                        : 'border-[#DDD9CF] bg-[#F7F6F2]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-[#0E0B1F]">
                          {card.title}{' '}
                          <span className="text-xs font-semibold text-[#5C586E]">
                            {card.required ? '(Required)' : '(Optional)'}
                          </span>
                        </h3>
                        <p className="mt-0.5 text-xs text-[#5C586E]">{card.description}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#5C586E]">
                          {card.formatNote}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                          latestFile
                            ? 'border-[#15803D]/40 bg-[#DCFCE7] text-[#14532D]'
                            : card.required
                              ? 'border-[#B34100]/40 bg-[#FFEDD5] text-[#9A3412]'
                              : 'border-[#DDD9CF] bg-[#FFFFFF] text-[#5C586E]'
                        }`}
                      >
                        {latestFile ? 'Received' : card.required ? 'Missing' : 'Optional'}
                      </span>
                    </div>

                    {latestFile && (
                      <div className="flex items-center justify-between gap-2 border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          <FileText className="h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
                          <span className="truncate font-semibold text-[#0E0B1F]">
                            {latestFile.original_filename}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-[#5C586E] tabular-nums">
                          {formatBytes(latestFile.byte_size)}
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 bg-[#200C78] px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299]">
                        {isUploading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : latestFile ? (
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {isUploading
                            ? 'Verifying...'
                            : latestFile
                              ? 'Replace File'
                              : `Upload ${card.title}`}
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
                        <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 border border-[#0E0B1F] bg-[#FFFFFF] px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#F7F6F2]">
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
                          className="inline-flex min-h-[42px] items-center gap-1.5 border border-[#B91C1C]/40 bg-[#FFFFFF] px-3 py-2 text-xs font-bold uppercase tracking-wider text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-50"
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
              <div className="space-y-2 border-t border-[#DDD9CF] pt-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0E0B1F]">
                  Verified Private Uploads ({files.length})
                </h3>
                <ul className="divide-y divide-[#DDD9CF] border border-[#DDD9CF]">
                  {files.map((f) => (
                    <li
                      key={f.id}
                      className="flex flex-wrap items-center justify-between gap-2 bg-[#FFFFFF] px-4 py-3 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <FileText className="h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
                        <span className="truncate font-semibold text-[#0E0B1F]">
                          {f.original_filename}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-[#5C586E] tabular-nums">
                          {formatApplicationFileKindLabel(f.file_kind)} ·{' '}
                          {formatBytes(f.byte_size)}
                        </span>
                        <button
                          type="button"
                          onClick={() => deleteUploadedFile(f.id)}
                          disabled={removingFileId === f.id || uploadingKind !== null}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C] hover:underline disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {step === 6 && (
          <div className="space-y-6">
            <h2 className="border-b border-[#DDD9CF] pb-3 text-lg font-bold text-[#0E0B1F]">
              Step 6: Review, Notices &amp; Electronic Certification
            </h2>

            {/* Review Summary */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-4 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <strong className="uppercase tracking-wider text-[#0E0B1F]">
                    1. Position &amp; Identity
                  </strong>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="font-semibold text-[#200C78] underline"
                  >
                    Edit
                  </button>
                </div>
                <p>Opening: {selectedJob?.title} ({selectedJob?.days_schedule})</p>
                <p>Name: {form.legalName}</p>
                <p>Email: {form.email}</p>
                <p>Mobile: {form.mobilePhone}</p>
                <p>Address: {form.streetAddress}</p>
                <p>
                  Location: {form.city}, {form.state} {form.zip}
                </p>
                {form.howHeard && (
                  <p>
                    Source: {HOW_HEARD_LABELS[form.howHeard]}
                    {form.howHeardDetail ? ` (${form.howHeardDetail})` : ''}
                  </p>
                )}
              </div>

              <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-4 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <strong className="uppercase tracking-wider text-[#0E0B1F]">
                    2. Eligibility &amp; CDL
                  </strong>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="font-semibold text-[#200C78] underline"
                  >
                    Edit
                  </button>
                </div>
                <p>US Work Authorized: {form.authorizedToWork.toUpperCase()}</p>
                <p>
                  CDL: {form.cdlStatus} · {form.cdlClass} ({form.cdlState || 'N/A'}) · Exp:{' '}
                  {form.cdlExpiration || 'N/A'}
                </p>
                <p>
                  Commercial Years: {form.commercialDrivingYears} · 2+ yrs in last 3 yrs:{' '}
                  {form.tractorTrailer2of3.toUpperCase()} · 5+ yrs in last 10 yrs:{' '}
                  {form.tractorTrailer5of10.toUpperCase()}
                </p>
                {form.tractorTrailerMonths && (
                  <p>Approx. Tractor-Trailer Months: {form.tractorTrailerMonths}</p>
                )}
                <p>
                  Endorsements:{' '}
                  {form.endorsements.length > 0 ? form.endorsements.join(', ') : 'None listed'}
                </p>
              </div>

              <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-4 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <strong className="uppercase tracking-wider text-[#0E0B1F]">
                    3. Safety &amp; Availability
                  </strong>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="font-semibold text-[#200C78] underline"
                  >
                    Edit
                  </button>
                </div>
                {isFlexMode ? (
                  <>
                    <p>
                      Flex Preferred Terminal:{' '}
                      {form.flexPreferredTerminal === 'either'
                        ? `Either (${
                            selectableFlexTerminals && selectableFlexTerminals.length > 0
                              ? selectableFlexTerminals.map((t) => t.code).join(' or ')
                              : '170 or 176'
                          })`
                        : form.flexPreferredTerminal
                          ? selectableFlexTerminals?.find((t) => t.code === form.flexPreferredTerminal)
                              ?.name || `Terminal ${form.flexPreferredTerminal}`
                          : 'Not specified'}
                    </p>
                    <p>
                      Available Days:{' '}
                      {form.flexDaysAvailable.length > 0
                        ? form.flexDaysAvailable.join(', ')
                        : 'None selected'}
                    </p>
                    <p>FedEx ID Status: {form.fedexIdStatus || 'Not specified'}</p>
                    {form.fedexIdNumber && <p>FedEx ID Number: {form.fedexIdNumber}</p>}
                    {form.flexPreferredHours && <p>Preferred Hours: {form.flexPreferredHours}</p>}
                  </>
                ) : (
                  <p>Availability: {form.scheduleAvailability}</p>
                )}
                <p>Start: {form.startAvailability}</p>
                <p>
                  DOT Medical Card: {form.dotMedicalCardStatus}{' '}
                  {form.dotMedicalExpiration ? `(Exp: ${form.dotMedicalExpiration})` : ''}
                </p>
              </div>

              <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-4 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <strong className="uppercase tracking-wider text-[#0E0B1F]">
                    4 &amp; 5. Work History &amp; Files
                  </strong>
                  <button
                    type="button"
                    onClick={() => setStep(5)}
                    className="font-semibold text-[#200C78] underline"
                  >
                    Edit Files
                  </button>
                </div>
                <p>
                  Employer: {form.currentEmployerName} ({form.currentEmployerRole})
                </p>
                <p>Additional Employers Listed: {form.additionalEmployers.length}</p>
                <p>
                  Documents:{' '}
                  {(['cdl_front', 'cdl_back', 'dot_medical_card', 'resume'] as const)
                    .map((k) => {
                      const has = files.some((f) => f.file_kind === k);
                      return `${formatApplicationFileKindLabel(k)}: ${has ? 'Received' : 'Not uploaded'}`;
                    })
                    .join(' · ')}
                </p>
              </div>
            </div>

            {voluntaryDemographicsEnabled && (
              <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-5 space-y-3">
                <h3 className="text-sm font-bold text-[#0E0B1F]">
                  Voluntary Self-Identification (Optional)
                </h3>
                <p className="text-xs text-[#5C586E]">
                  Stored separately from recruiting evaluations and never visible to hiring teams.
                </p>
                <input
                  type="text"
                  value={voluntaryDemo.note || ''}
                  onChange={(e) => setVoluntaryDemo({ note: e.target.value })}
                  placeholder="Optional voluntary disclosure (leave blank to decline)"
                  className={inputBase}
                />
              </div>
            )}

            {/* Certification Text & Legal Notices */}
            <div className="border border-[#0E0B1F]/20 bg-[#F7F6F2] p-5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#0E0B1F]">
                Applicant Certification Statement
              </p>
              <p className="mt-2 text-xs leading-relaxed text-[#0E0B1F]">{certificationText}</p>
              <p className="mt-3 text-xs text-[#5C586E]">
                Required reading:{' '}
                <Link href="/privacy" target="_blank" className="font-semibold text-[#200C78] underline">
                  Privacy Notice
                </Link>{' '}
                and{' '}
                <Link
                  href="/applicant-notice"
                  target="_blank"
                  className="font-semibold text-[#200C78] underline"
                >
                  Applicant Privacy Notice
                </Link>
                .
              </p>
            </div>

            <div className="space-y-3">
              <label className="flex min-h-[44px] cursor-pointer items-start gap-3 border border-[#DDD9CF] p-3.5 text-sm">
                <input
                  type="checkbox"
                  checked={form.privacyNoticeAcknowledged}
                  onChange={(e) => updateField('privacyNoticeAcknowledged', e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[#200C78]"
                />
                <span>
                  I acknowledge the Privacy Notice and Applicant Privacy Notice. *
                </span>
              </label>
              {fieldErrors.privacyNoticeAcknowledged && (
                <p className="text-xs text-[#B91C1C]">{fieldErrors.privacyNoticeAcknowledged}</p>
              )}

              <label className="flex min-h-[44px] cursor-pointer items-start gap-3 border border-[#DDD9CF] p-3.5 text-sm">
                <input
                  type="checkbox"
                  checked={form.electronicConsentAccepted}
                  onChange={(e) => updateField('electronicConsentAccepted', e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[#200C78]"
                />
                <span>
                  I consent to use electronic records, disclosures, and my typed electronic
                  signature for this employment application. *
                </span>
              </label>
              {fieldErrors.electronicConsentAccepted && (
                <p className="text-xs text-[#B91C1C]">{fieldErrors.electronicConsentAccepted}</p>
              )}

              <label className="flex min-h-[44px] cursor-pointer items-start gap-3 border border-[#DDD9CF] p-3.5 text-sm">
                <input
                  type="checkbox"
                  checked={form.certificationAccepted}
                  onChange={(e) => updateField('certificationAccepted', e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[#200C78]"
                />
                <span>
                  I have read and agree to the Applicant Certification Statement above. *
                </span>
              </label>
              {fieldErrors.certificationAccepted && (
                <p className="text-xs text-[#B91C1C]">{fieldErrors.certificationAccepted}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-[#DDD9CF] pt-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="typedSignature"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Typed Electronic Signature (Full Legal Name) *
                </label>
                <input
                  id="typedSignature"
                  type="text"
                  value={form.typedSignature}
                  onChange={(e) => updateField('typedSignature', e.target.value)}
                  className={inputBase}
                  placeholder={form.legalName || 'Full Legal Name'}
                />
                {fieldErrors.typedSignature && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.typedSignature}</p>
                )}
              </div>

              <div>
                <span className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                  Signature Timestamp (Recorded Server-Side)
                </span>
                <div className="mt-1.5 flex min-h-[44px] items-center border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs text-[#0E0B1F] tabular-nums">
                  {liveTimestamp || 'Current date & time'}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Navigation Footer */}
        <div className="mt-8 flex flex-col-reverse gap-3 border-t border-[#DDD9CF] pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {step > 1 ? (
              <button
                type="button"
                onClick={handlePrevStep}
                disabled={saving || submitting}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 border border-[#0E0B1F] bg-[#FFFFFF] px-5 py-2.5 text-sm font-semibold text-[#0E0B1F] hover:bg-[#F7F6F2] sm:w-auto"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Previous Step</span>
              </button>
            ) : (
              <Link
                href="/careers"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 border border-[#DDD9CF] bg-[#FFFFFF] px-5 py-2.5 text-sm font-medium text-[#5C586E] hover:border-[#0E0B1F] hover:text-[#0E0B1F] sm:w-auto"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back to Openings</span>
              </Link>
            )}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {step < 6 ? (
              <button
                type="button"
                onClick={handleNextStep}
                disabled={saving || submitting}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 bg-[#F4640C] px-6 py-2.5 text-sm font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#FF7824] sm:w-auto"
              >
                <span>Continue to Step {step + 1}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmitApplication}
                disabled={submitting || saving}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 bg-[#200C78] px-7 py-3 text-sm font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299] disabled:opacity-60 sm:w-auto"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Recording Submission...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>Submit Certified Application</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
