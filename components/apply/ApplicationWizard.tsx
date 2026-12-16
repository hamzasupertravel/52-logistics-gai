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
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { createSupabaseBrowserPublicClient } from '@/lib/supabase/client';
import type { PublicJob, PublicTerminal } from '@/lib/public/content';
import type { ResumeSuggestions } from '@/lib/recruiting/resume-extract';
import { mergeAutofillSuggestions } from '@/lib/recruiting/resume-merge';
import {
  ACCOMMODATION_OPTIONS,
  ALLOWED_ENDORSEMENTS,
  CDL_CLASSES,
  CDL_STATUSES,
  CONTACT_EMPLOYER_OPTIONS,
  DOCUMENT_IMAGE_UPLOAD_MIME_TYPES,
  DOT_MEDICAL_STATUSES,
  EMPTY_APPLICATION_FORM,
  evaluateMissingRequiredDocuments,
  FEDEX_ID_STATUSES,
  FLEX_JOB_SLUG,
  formatApplicationFileKindLabel,
  formatHowHeardDisplay,
  getResumeUploadValidationError,
  HOW_HEARD_LABELS,
  HOW_HEARD_OPTIONS,
  isReferralHowHeard,
  MAX_APPLICATION_FILE_BYTES,
  MAX_RESUME_FILE_BYTES,
  PREFERRED_CONTACTS,
  resolveUploadMimeType,
  shouldShowHowHeardDetail,
  START_AVAILABILITY,
  SUBMIT_APPLICATION_SCHEMA,
  toTypedUploadFile,
  type AllHowHeardOption,
  type ApplicantUploadableFileKind,
  type ApplicationFileKind,
  type ApplicationFormPayload,
} from '@/lib/recruiting/validation';

import { resolveInitialResumeStep } from '@/lib/recruiting/resume-step';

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
  initialStep?: number;
  cdlUploadEnabled?: boolean;
  dotMedicalUploadEnabled?: boolean;
  voluntaryDemographicsEnabled: boolean;
  resumeAutofillEnabled?: boolean;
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
    'totalTractorTrailerYears',
    'tractorTrailerYearsLast3',
    'tractorTrailerYearsLast10',
    'doublesTriplesYears',
    'doublesTriplesEndorsement',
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
  initialJobSlug,
  initialData,
  initialFiles = [],
  initialResumeToken = null,
  initialReferenceNumber = null,
  initialStep,
  voluntaryDemographicsEnabled,
  resumeAutofillEnabled = false,
  certificationText,
  isStaging,
}: ApplicationWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState<number>(() => {
    if (typeof initialStep === 'number' && initialStep >= 1 && initialStep <= 6) {
      return initialStep;
    }
    if (initialData) {
      return resolveInitialResumeStep(
        initialData,
        initialFiles.map((f) => f.file_kind)
      );
    }
    return 1;
  });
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
  const [failedKinds, setFailedKinds] = useState<Partial<Record<ApplicantUploadableFileKind, string>>>({});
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
  const [autofilling, setAutofilling] = useState(false);
  const [autofilledFields, setAutofilledFields] = useState<Set<string>>(() => new Set());
  const [autofillPreviousValues, setAutofillPreviousValues] =
    useState<Partial<ApplicationFormPayload> | null>(null);
  const [autofillBanner, setAutofillBanner] = useState<{
    ok: boolean;
    filledCount?: number;
    message: string;
  } | null>(null);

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

  function clearAutofillFieldMarker(fieldKey: string) {
    setAutofilledFields((prev) => {
      if (!prev.has(fieldKey)) return prev;
      const next = new Set(prev);
      next.delete(fieldKey);
      return next;
    });
  }

  function renderAutofillBadge(fieldKey: string) {
    if (!autofilledFields.has(fieldKey)) return null;
    return (
      <span className="mt-1 inline-block border border-[#B45309]/40 bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-semibold text-[#92400E]">
        From résumé — please check
      </span>
    );
  }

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
    clearAutofillFieldMarker(key);
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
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
    clearAutofillFieldMarker('endorsements');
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
    for (const subKey of Object.keys(patch)) {
      clearAutofillFieldMarker(`additionalEmployers.${index}.${subKey}`);
    }
  }

  function removeAdditionalEmployer(index: number) {
    setForm((prev) => ({
      ...prev,
      additionalEmployers: prev.additionalEmployers.filter((_, i) => i !== index),
    }));
    setAutofilledFields((prev) => {
      const next = new Set<string>();
      for (const entry of prev) {
        if (!entry.startsWith('additionalEmployers.')) {
          next.add(entry);
          continue;
        }
        const parts = entry.split('.');
        const idx = Number(parts[1]);
        if (!Number.isInteger(idx) || idx === index) continue;
        const shifted = idx > index ? idx - 1 : idx;
        next.add(`additionalEmployers.${shifted}.${parts.slice(2).join('.')}`);
      }
      return next;
    });
  }

  function validateStep(targetStep: number): boolean {
    const parsed = SUBMIT_APPLICATION_SCHEMA.safeParse(form);
    const errors: Record<string, string> = {};

    if (!parsed.success) {
      const baseRelevant = STEP_FIELDS[targetStep] || [];
      const relevantFields =
        targetStep === 1 && form.jobSlug === FLEX_JOB_SLUG
          ? [...baseRelevant, 'fedexIdStatus' as keyof ApplicationFormPayload]
          : targetStep === 3 && form.jobSlug === FLEX_JOB_SLUG
            ? baseRelevant.filter((f) => f !== 'scheduleAvailability')
            : baseRelevant;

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
    }

    if (targetStep === 1) {
      const hasResume = files.some((f) => f.file_kind === 'resume');
      if (!hasResume) {
        errors.resume = 'Upload your résumé (PDF or .docx) before continuing.';
      }
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setBannerError(
        Object.keys(errors).length === 1 && errors.resume
          ? errors.resume
          : errors.resume
            ? 'Upload your résumé and correct the highlighted entries before continuing.'
            : 'Please correct the highlighted entries before continuing.'
      );
      return false;
    }

    if (targetStep === 5) {
      const docCheck = evaluateMissingRequiredDocuments({
        uploadedFileKinds: files.map((f) => f.file_kind),
      });
      if (!docCheck.ok && docCheck.message) {
        setFieldErrors({});
        setBannerError(docCheck.message);
        return false;
      }
    }

    setFieldErrors({});
    setBannerError(null);
    return true;
  }

  function handleNextStep() {
    if (!validateStep(step)) return;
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
    setFailedKinds((prev) => {
      if (!prev[fileKind]) return prev;
      const next = { ...prev };
      delete next[fileKind];
      return next;
    });
    if (fileKind === 'resume') {
      setFieldErrors((prev) => {
        if (!prev.resume) return prev;
        const next = { ...prev };
        delete next.resume;
        return next;
      });
    }

    const mimeType = resolveUploadMimeType(file);
    if (fileKind === 'resume') {
      const resumeErr = getResumeUploadValidationError(file);
      if (resumeErr) {
        setFailedKinds((prev) => ({ ...prev, resume: resumeErr }));
        setBannerError(resumeErr);
        return;
      }
    } else if (!DOCUMENT_IMAGE_UPLOAD_MIME_TYPES.includes(mimeType as never)) {
      const msg = `Unsupported format for ${formatApplicationFileKindLabel(fileKind)}. Upload PDF, JPG, PNG, or HEIC.`;
      setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
      setBannerError(msg);
      return;
    }

    const maxBytes = fileKind === 'resume' ? MAX_RESUME_FILE_BYTES : MAX_APPLICATION_FILE_BYTES;
    if (file.size === 0 || file.size > maxBytes) {
      const msg = `File must be under ${Math.round(maxBytes / (1024 * 1024))} MB.`;
      setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
      setBannerError(msg);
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
        const msg = 'Could not initialize secure upload session. Check your email in Step 1 and try again.';
        setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
        setBannerError(msg);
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
        const msg = urlData.error || 'Could not start private upload.';
        setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
        setBannerError(msg);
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
          const msg = uploadErr.message || 'Direct file upload failed.';
          setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
          setBannerError(msg);
          return;
        }
      } else {
        const putRes = await fetch(urlData.signedUrl, {
          method: 'PUT',
          headers: { 'Content-Type': mimeType },
          body: uploadBody,
        });
        if (!putRes.ok) {
          const msg = 'File storage upload failed. Try again.';
          setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
          setBannerError(msg);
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
        const msg = confirmData.error || 'File signature verification failed.';
        setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
        setBannerError(msg);
        return;
      }

      const confirmedFile = confirmData.file as ApplicantFileMeta;
      setFiles((prev) => [confirmedFile, ...prev]);
      if (fileKind === 'resume') {
        setAutofillBanner((prev) => (prev && !prev.ok ? null : prev));
      }

      // Remove prior files of the same kind only after the replacement succeeds
      for (const oldId of previousIdsToReplace) {
        await deleteUploadedFile(oldId, token);
      }
    } catch {
      const msg = 'Unexpected error during file upload.';
      setFailedKinds((prev) => ({ ...prev, [fileKind]: msg }));
      setBannerError(msg);
    } finally {
      setUploadingKind(null);
    }
  }

  async function handleAutofillApplication() {
    if (!resumeAutofillEnabled || autofilling) return;
    const hasResume = files.some((f) => f.file_kind === 'resume');
    if (!hasResume || !resumeToken) {
      setAutofillBanner({
        ok: false,
        message: 'Upload your résumé first before running autofill.',
      });
      return;
    }

    setBannerError(null);
    setAutofilling(true);
    try {
      const res = await fetch('/api/applications/resume-autofill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resumeToken, purpose: 'resume' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAutofillBanner({
          ok: false,
          message:
            data.error ||
            "We couldn't read this résumé automatically. Please complete the form yourself — your résumé is still attached to your application.",
        });
        return;
      }

      if (data.ok === false) {
        setAutofillBanner({
          ok: false,
          message:
            data.message ||
            "We couldn't read this résumé automatically. Please complete the form yourself — your résumé is still attached to your application.",
        });
        return;
      }

      const merged = mergeAutofillSuggestions(form, (data.suggestions ?? {}) as ResumeSuggestions);
      if (merged.filledFields.length === 0) {
        setAutofillBanner({
          ok: true,
          filledCount: 0,
          message:
            'Your résumé was read, and all matching fields already have entries. Nothing was overwritten.',
        });
        return;
      }

      setForm(merged.form);
      setAutofilledFields((prev) => {
        const next = new Set(prev);
        for (const f of merged.filledFields) next.add(f);
        return next;
      });
      setAutofillPreviousValues((prev) => ({
        ...merged.previousValues,
        ...(prev ?? {}),
      }));
      setFieldErrors((prev) => {
        const next = { ...prev };
        for (const f of merged.filledFields) {
          delete next[f];
          if (f.startsWith('additionalEmployers.')) delete next.additionalEmployers;
        }
        return next;
      });
      setAutofillBanner({
        ok: true,
        filledCount: merged.filledFields.length,
        message: `We filled ${merged.filledFields.length} fields from your résumé. Please check every answer, correct anything that is wrong, and complete the remaining required fields. We did not answer any safety, certification, consent or signature questions.`,
      });
    } catch {
      setAutofillBanner({
        ok: false,
        message:
          "We couldn't read this résumé automatically. Please complete the form yourself — your résumé is still attached to your application.",
      });
    } finally {
      setAutofilling(false);
    }
  }

  function handleUndoAutofill() {
    if (!autofillPreviousValues) return;
    setForm((prev) => ({
      ...prev,
      ...autofillPreviousValues,
    }));
    setAutofilledFields(new Set());
    setAutofillPreviousValues(null);
    setAutofillBanner(null);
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
    });
    if (!docCheck.ok && docCheck.message) {
      setBannerError(docCheck.message);
      if (docCheck.missingKinds.includes('resume')) {
        setFieldErrors((prev) => ({
          ...prev,
          resume: 'Upload your résumé (PDF or .docx) before submitting.',
        }));
      }
      setStep(docCheck.missingKinds.includes('resume') ? 1 : 5);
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
                Your progress has been saved — Reference Number:{' '}
                <span className="font-mono text-[#200C78] tabular-nums">
                  {saveReceipt.referenceNumber}
                </span>
              </p>
              <p className="text-xs text-[#0E0B1F]">
                To continue later, open the link in your email, or choose Resume Saved Application
                on the application page and enter your email and reference number.
              </p>
              <p className="text-xs text-[#5C586E]">
                {saveReceipt.emailDelivered
                  ? saveReceipt.emailNotice
                  : `Email status: ${saveReceipt.emailNotice}`}
                {saveReceipt.expiresAt
                  ? ` · Link expires ${new Date(saveReceipt.expiresAt).toLocaleString('en-US', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}`
                  : ''}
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
            If you advance, pre-employment screening is administered through First Advantage as
            required for FedEx operations.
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

      {autofillBanner && (
        <div
          role="status"
          className={`flex flex-wrap items-start justify-between gap-3 border p-4 text-sm ${
            autofillBanner.ok
              ? 'border-[#200C78]/40 bg-[#FFFFFF] text-[#0E0B1F]'
              : 'border-[#B45309]/40 bg-[#FFFBEB] text-[#92400E]'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            {autofillBanner.ok ? (
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
            )}
            <span>{autofillBanner.message}</span>
          </div>
          {autofillBanner.ok && autofillPreviousValues && (
            <button
              type="button"
              onClick={handleUndoAutofill}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 border border-[#0E0B1F] bg-[#F7F6F2] px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#0E0B1F] hover:text-[#F7F6F2]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Undo autofill</span>
            </button>
          )}
        </div>
      )}

      {/* Step Content */}
      <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 sm:p-8">
        {step === 1 && (() => {
          const latestResume = files.find((f) => f.file_kind === 'resume');
          const resumeUploading = uploadingKind === 'resume';
          const resumeFail = failedKinds.resume || fieldErrors.resume;
          const resumeStatusLabel = resumeUploading
            ? 'Uploading'
            : failedKinds.resume
              ? 'Upload Failed'
              : latestResume
                ? 'Successfully Uploaded'
                : 'Not Uploaded';
          const resumeRemoving = latestResume && removingFileId === latestResume.id;
          return (
          <div className="space-y-5">
            <h2 className="border-b border-[#DDD9CF] pb-3 text-lg font-bold text-[#0E0B1F]">
              Step 1: Résumé, Position &amp; Contact Information
            </h2>

            {/* Résumé Card at the very top of Step 1 */}
            <section
              aria-label="Résumé Upload"
              className={`border-2 p-5 space-y-4 ${
                resumeFail
                  ? 'border-[#B91C1C]/60 bg-[#FFFFFF]'
                  : latestResume
                    ? 'border-[#15803D]/50 bg-[#FFFFFF]'
                    : 'border-[#200C78]/35 bg-[#F7F6F2]'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[#0E0B1F]">
                    Upload Your Résumé — Save Time <span className="text-[#B91C1C]">*</span>
                  </h3>
                  <p className="mt-1 text-xs text-[#5C586E]">
                    {resumeAutofillEnabled
                      ? 'Upload your current résumé. Once uploaded, you can use it to prefill your application details.'
                      : 'Upload your current résumé. Our recruiting team will review it with your application.'}
                  </p>
                  {resumeAutofillEnabled && (
                    <p className="mt-1 text-xs text-[#5C586E]">
                      Your résumé is read by our own system to suggest answers. It is not sent to
                      any outside AI service and is not used to train AI.
                    </p>
                  )}
                </div>
                <span
                  className={`shrink-0 border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                    resumeUploading
                      ? 'border-[#200C78]/40 bg-[#EDE9FE] text-[#200C78]'
                      : failedKinds.resume
                        ? 'border-[#B91C1C]/40 bg-[#FEE2E2] text-[#B91C1C]'
                        : latestResume
                          ? 'border-[#15803D]/40 bg-[#DCFCE7] text-[#14532D]'
                          : 'border-[#B34100]/40 bg-[#FFEDD5] text-[#9A3412]'
                  }`}
                >
                  {resumeStatusLabel}
                </span>
              </div>

              <div>
                <label
                  htmlFor="email"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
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
                <p className="mt-1 text-xs text-[#5C586E]">
                  We use your email to save your progress and send your private resume link.
                </p>
                {fieldErrors.email && (
                  <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.email}</p>
                )}
              </div>

              {latestResume && (
                <div className="flex items-center justify-between gap-2 border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
                    <span className="truncate font-semibold text-[#0E0B1F]">
                      {latestResume.original_filename}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[#5C586E] tabular-nums">
                    {formatBytes(latestResume.byte_size)}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299]">
                  {resumeUploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : latestResume ? (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {resumeUploading
                      ? 'Uploading...'
                      : latestResume
                        ? 'Replace Résumé'
                        : 'Upload Résumé'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    disabled={uploadingKind !== null || removingFileId !== null}
                    onChange={(e) => handleFileUpload(e, 'resume', Boolean(latestResume))}
                    className="sr-only"
                  />
                </label>

                {latestResume && (
                  <button
                    type="button"
                    disabled={Boolean(resumeRemoving) || uploadingKind !== null}
                    onClick={() => deleteUploadedFile(latestResume.id)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 border border-[#B91C1C]/40 bg-[#FFFFFF] px-3 py-2 text-xs font-bold uppercase tracking-wider text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-50"
                  >
                    {resumeRemoving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Remove</span>
                  </button>
                )}

                {resumeAutofillEnabled && (
                  <button
                    type="button"
                    disabled={
                      !latestResume ||
                      !resumeToken ||
                      resumeUploading ||
                      Boolean(resumeRemoving) ||
                      autofilling
                    }
                    onClick={handleAutofillApplication}
                    className="inline-flex min-h-[44px] items-center gap-1.5 border border-[#200C78] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#200C78] hover:bg-[#200C78] hover:text-[#F7F6F2] disabled:cursor-not-allowed disabled:border-[#DDD9CF] disabled:bg-[#F7F6F2] disabled:text-[#5C586E] disabled:opacity-70"
                  >
                    {autofilling ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{autofilling ? 'Reading Résumé...' : 'Autofill Application'}</span>
                  </button>
                )}
              </div>

              <p className="text-xs text-[#5C586E]">
                PDF or Word (.docx) · Max 10 MB. If you have an older .doc file, save it as PDF or
                .docx first.
              </p>

              {resumeFail && (
                <p role="alert" className="text-xs font-semibold text-[#B91C1C]">
                  {resumeFail}
                </p>
              )}
            </section>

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
                    Flex Driver Program — Your Schedule. Your Choice. Your Commitment.
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#5C586E]">
                    Flex drivers have no assigned terminal, no recurring schedule, and no fixed
                    weekly commitment. Once approved, shifts will be posted in the Driver Portal so
                    you can choose individual assignments when available. Work is not guaranteed,
                    and there is no obligation to accept any offered assignment.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                    <div>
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
                {renderAutofillBadge('legalName')}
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
              {renderAutofillBadge('mobilePhone')}
              {fieldErrors.mobilePhone && (
                <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.mobilePhone}</p>
              )}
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
              {renderAutofillBadge('streetAddress')}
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
                {renderAutofillBadge('city')}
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
                {renderAutofillBadge('state')}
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
                {renderAutofillBadge('zip')}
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
                  How did you hear about 52 Logistics, Inc.?{' '}
                  <span className="font-normal text-[#5C586E]">(Optional)</span>
                </label>
                <select
                  id="howHeard"
                  value={form.howHeard}
                  onChange={(e) => {
                    const nextVal = e.target.value as ApplicationFormPayload['howHeard'];
                    const prevVal = form.howHeard;
                    const switchedType =
                      !shouldShowHowHeardDetail(nextVal) ||
                      isReferralHowHeard(nextVal) !== isReferralHowHeard(prevVal);
                    setForm((prev) => ({
                      ...prev,
                      howHeard: nextVal,
                      howHeardDetail: switchedType ? '' : prev.howHeardDetail,
                    }));
                    setFieldErrors((prev) => {
                      if (!prev.howHeard && !prev.howHeardDetail) return prev;
                      const next = { ...prev };
                      delete next.howHeard;
                      delete next.howHeardDetail;
                      return next;
                    });
                  }}
                  className={inputBase}
                >
                  <option value="">Select source (optional)...</option>
                  {HOW_HEARD_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {HOW_HEARD_LABELS[opt]}
                    </option>
                  ))}
                  {form.howHeard &&
                    !(HOW_HEARD_OPTIONS as readonly string[]).includes(form.howHeard) && (
                      <option value={form.howHeard}>
                        {(HOW_HEARD_LABELS as Record<AllHowHeardOption, string>)[
                          form.howHeard as AllHowHeardOption
                        ] ?? form.howHeard}
                      </option>
                    )}
                </select>
              </div>

              {shouldShowHowHeardDetail(form.howHeard) && (
                <div>
                  <label
                    htmlFor="howHeardDetail"
                    className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                  >
                    {isReferralHowHeard(form.howHeard)
                      ? "Referring employee's name"
                      : 'Please specify'}{' '}
                    <span className="font-normal text-[#5C586E]">(Optional)</span>
                  </label>
                  <input
                    id="howHeardDetail"
                    type="text"
                    maxLength={120}
                    value={form.howHeardDetail}
                    onChange={(e) => updateField('howHeardDetail', e.target.value)}
                    className={inputBase}
                    placeholder={
                      isReferralHowHeard(form.howHeard)
                        ? "Enter referring employee's name"
                        : 'Tell us how you heard about 52 Logistics'
                    }
                  />
                  {fieldErrors.howHeardDetail && (
                    <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.howHeardDetail}</p>
                  )}
                </div>
              )}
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
          );
        })()}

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
                {renderAutofillBadge('cdlClass')}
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
                  htmlFor="totalTractorTrailerYears"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Total Years of Verifiable Tractor-Trailer Experience *
                </label>
                <input
                  id="totalTractorTrailerYears"
                  type="number"
                  min={0}
                  max={60}
                  step="0.1"
                  inputMode="decimal"
                  value={form.totalTractorTrailerYears}
                  onChange={(e) => updateField('totalTractorTrailerYears', e.target.value)}
                  className={inputBase}
                  placeholder="e.g. 6 (enter 0 if none)"
                />
                {renderAutofillBadge('totalTractorTrailerYears')}
                {fieldErrors.totalTractorTrailerYears && (
                  <p className="mt-1 text-xs text-[#B91C1C]">
                    {fieldErrors.totalTractorTrailerYears}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="tractorTrailerYearsLast3"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Tractor-Trailer Experience in Last 3 Years (Years) *
                </label>
                <input
                  id="tractorTrailerYearsLast3"
                  type="number"
                  min={0}
                  max={3}
                  step="0.1"
                  inputMode="decimal"
                  value={form.tractorTrailerYearsLast3}
                  onChange={(e) => updateField('tractorTrailerYearsLast3', e.target.value)}
                  className={inputBase}
                  placeholder="0 to 3 (e.g. 2.5)"
                />
                {fieldErrors.tractorTrailerYearsLast3 && (
                  <p className="mt-1 text-xs text-[#B91C1C]">
                    {fieldErrors.tractorTrailerYearsLast3}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="tractorTrailerYearsLast10"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Tractor-Trailer Experience in Last 10 Years (Years) *
                </label>
                <input
                  id="tractorTrailerYearsLast10"
                  type="number"
                  min={0}
                  max={10}
                  step="0.1"
                  inputMode="decimal"
                  value={form.tractorTrailerYearsLast10}
                  onChange={(e) => updateField('tractorTrailerYearsLast10', e.target.value)}
                  className={inputBase}
                  placeholder="0 to 10 (e.g. 5)"
                />
                {fieldErrors.tractorTrailerYearsLast10 && (
                  <p className="mt-1 text-xs text-[#B91C1C]">
                    {fieldErrors.tractorTrailerYearsLast10}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="doublesTriplesYears"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Years of Doubles/Triples Driving Experience *
                </label>
                <input
                  id="doublesTriplesYears"
                  type="number"
                  min={0}
                  max={60}
                  step="0.1"
                  inputMode="decimal"
                  value={form.doublesTriplesYears}
                  onChange={(e) => updateField('doublesTriplesYears', e.target.value)}
                  className={inputBase}
                  placeholder="e.g. 2 (enter 0 if none)"
                />
                {fieldErrors.doublesTriplesYears && (
                  <p className="mt-1 text-xs text-[#B91C1C]">
                    {fieldErrors.doublesTriplesYears}
                  </p>
                )}
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]">
                Do you currently hold a Doubles/Triples (T) endorsement? *
              </span>
              <div className="mt-2 flex flex-wrap gap-3">
                {(['yes', 'no'] as const).map((val) => (
                  <label
                    key={val}
                    className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 border px-4 py-2 text-sm capitalize ${
                      form.doublesTriplesEndorsement === val
                        ? 'border-[#200C78] bg-[#F7F6F2] font-semibold text-[#200C78]'
                        : 'border-[#DDD9CF] bg-[#FFFFFF]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="doublesTriplesEndorsement"
                      checked={form.doublesTriplesEndorsement === val}
                      onChange={() => updateField('doublesTriplesEndorsement', val)}
                      className="h-4 w-4 accent-[#200C78]"
                    />
                    <span>{val === 'yes' ? 'Yes' : 'No'}</span>
                  </label>
                ))}
              </div>
              {fieldErrors.doublesTriplesEndorsement && (
                <p className="mt-1 text-xs text-[#B91C1C]">
                  {fieldErrors.doublesTriplesEndorsement}
                </p>
              )}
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
              {renderAutofillBadge('endorsements')}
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

            {!isFlexMode && (
              <div>
                <label
                  htmlFor="scheduleAvailability"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#0E0B1F]"
                >
                  Schedule &amp; Shift Availability *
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
            )}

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
                {renderAutofillBadge('currentEmployerName')}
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
                {renderAutofillBadge('currentEmployerRole')}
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
                {renderAutofillBadge('currentEmployerStart')}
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
                {renderAutofillBadge('currentEmployerEnd')}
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
                      <div>
                        <input
                          type="text"
                          value={emp.employerName}
                          onChange={(e) =>
                            updateAdditionalEmployer(idx, { employerName: e.target.value })
                          }
                          className={inputBase}
                          placeholder="Employer Name *"
                        />
                        {renderAutofillBadge(`additionalEmployers.${idx}.employerName`)}
                      </div>
                      <div>
                        <input
                          type="text"
                          value={emp.role}
                          onChange={(e) => updateAdditionalEmployer(idx, { role: e.target.value })}
                          className={inputBase}
                          placeholder="Role / Title *"
                        />
                        {renderAutofillBadge(`additionalEmployers.${idx}.role`)}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <input
                          type="text"
                          value={emp.startDate}
                          onChange={(e) =>
                            updateAdditionalEmployer(idx, { startDate: e.target.value })
                          }
                          className={inputBase}
                          placeholder="Start (MM/YYYY) *"
                        />
                        {renderAutofillBadge(`additionalEmployers.${idx}.startDate`)}
                      </div>
                      <div>
                        <input
                          type="text"
                          value={emp.endDate}
                          onChange={(e) =>
                            updateAdditionalEmployer(idx, { endDate: e.target.value })
                          }
                          className={inputBase}
                          placeholder="End (MM/YYYY)"
                        />
                        {renderAutofillBadge(`additionalEmployers.${idx}.endDate`)}
                      </div>
                      <div>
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
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-5">
            <h2 className="border-b border-[#DDD9CF] pb-3 text-lg font-bold text-[#0E0B1F]">
              Step 5: Qualification Documents &amp; Résumé
            </h2>

            <p className="text-sm text-[#5C586E]">
              All four documents below (CDL Front, CDL Back, DOT Medical Card, and Résumé) are
              required before submitting and are stored in our private server-verified bucket
              accessible only to authorized recruiting and administrative personnel.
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
                    description: 'Front of your current Commercial Driver License',
                    formatNote: 'PDF, JPG, PNG, or HEIC · Max 15 MB',
                    accept: 'image/*,application/pdf',
                    allowCamera: true,
                    uploadButtonLabel: 'Upload CDL Front',
                    replaceButtonLabel: 'Replace File',
                  },
                  {
                    kind: 'cdl_back' as const,
                    title: formatApplicationFileKindLabel('cdl_back'),
                    description: 'Back of your current Commercial Driver License',
                    formatNote: 'PDF, JPG, PNG, or HEIC · Max 15 MB',
                    accept: 'image/*,application/pdf',
                    allowCamera: true,
                    uploadButtonLabel: 'Upload CDL Back',
                    replaceButtonLabel: 'Replace File',
                  },
                  {
                    kind: 'dot_medical_card' as const,
                    title: formatApplicationFileKindLabel('dot_medical_card'),
                    description: 'Current valid Medical Examiner Certificate',
                    formatNote: 'PDF, JPG, PNG, or HEIC · Max 15 MB',
                    accept: 'image/*,application/pdf',
                    allowCamera: true,
                    uploadButtonLabel: 'Upload DOT Medical Card',
                    replaceButtonLabel: 'Replace File',
                  },
                  {
                    kind: 'resume' as const,
                    title: formatApplicationFileKindLabel('resume'),
                    description: 'Synced with your Step 1 résumé upload',
                    formatNote: 'PDF or Word (.docx) · Max 10 MB. Save older .doc files as PDF or .docx first.',
                    accept: '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                    allowCamera: false,
                    uploadButtonLabel: 'Upload Résumé',
                    replaceButtonLabel: 'Replace Résumé',
                  },
                ] as const
              ).map((card) => {
                const uploadedForKind = files.filter((f) => f.file_kind === card.kind);
                const latestFile = uploadedForKind[0];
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
                    className={`border p-5 space-y-3 ${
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
                          {card.title}{' '}
                          <span className="text-xs font-semibold text-[#5C586E]">(Required)</span>
                        </h3>
                        <p className="mt-0.5 text-xs text-[#5C586E]">{card.description}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#5C586E]">
                          {card.formatNote}
                        </p>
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
                            ? 'Uploading...'
                            : latestFile
                              ? card.replaceButtonLabel
                              : card.uploadButtonLabel}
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
                  <p>Source: {formatHowHeardDisplay(form.howHeard, form.howHeardDetail)}</p>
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
                  Tractor-Trailer Experience: {form.totalTractorTrailerYears || '0'} yrs total ·{' '}
                  {form.tractorTrailerYearsLast3 || '0'} yrs in last 3 ·{' '}
                  {form.tractorTrailerYearsLast10 || '0'} yrs in last 10
                </p>
                <p>
                  Doubles/Triples Experience: {form.doublesTriplesYears || '0'} yrs · Holds (T)
                  endorsement: {form.doublesTriplesEndorsement ? form.doublesTriplesEndorsement.toUpperCase() : 'Not specified'}
                </p>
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
                      Flex Assignment: No assigned terminal or fixed weekly commitment; shifts posted
                      in Driver Portal once approved.
                    </p>
                    <p>FedEx ID Status: {form.fedexIdStatus || 'Not specified'}</p>
                    {form.fedexIdNumber && <p>FedEx ID Number: {form.fedexIdNumber}</p>}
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
                  {(['resume', 'cdl_front', 'cdl_back', 'dot_medical_card'] as const)
                    .map((k) => {
                      const has = files.some((f) => f.file_kind === k);
                      return `${formatApplicationFileKindLabel(k)}: ${has ? 'Successfully Uploaded' : 'Not Uploaded'}`;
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
