'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  FileSignature,
  FileText,
  Loader2,
  Lock,
  Mail,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_BADGE_CLASSES,
  APPLICATION_STATUS_LABELS,
  MANAGEMENT_ONLY_STATUSES,
  isManagementOnlyStatus,
  isStatusAllowedForFadvPackage,
  type ApplicationStatus,
} from '@/lib/domain/rules';
import {
  getExtensionFromPath,
  isWatermarkableExtension,
} from '@/lib/security/watermark-text';
import {
  formatApplicationFileKindLabel,
  formatHowHeardDisplay,
  type ApplicationFormPayload,
  type QualificationFlag,
} from '@/lib/recruiting/validation';

export interface RecruiterDetailApplication {
  id: string;
  reference_number: string;
  applicant_name: string;
  preferred_name: string;
  email: string;
  mobile_phone: string;
  city: string;
  state: string;
  zip: string;
  preferred_contact: string;
  age_18_confirmed: boolean;
  age_21_confirmed?: boolean | null;
  answers: Partial<ApplicationFormPayload> & Record<string, unknown>;
  qualification_flags: QualificationFlag[];
  missing_items: string[];
  has_missing_items: boolean;
  status: ApplicationStatus;
  assigned_recruiter_id: string | null;
  submitted_at: string | null;
  created_at: string;
  jobTitle: string;
  terminalLabel?: string;
  isFlex?: boolean;
  flexPreferredTerminal?: string | null;
  flexDaysAvailable?: string[];
  flexPreferredHours?: string | null;
  flexRestrictions?: string | null;
  flexNotes?: string | null;
  fedexIdStatus?: string | null;
  fedexIdNumber?: string | null;
  flexApprovedAt?: string | null;
}

export interface RecruiterSubmissionSnapshot {
  id: string;
  job_title_snapshot: string;
  certification_text: string;
  typed_signature: string;
  signed_at: string;
}

export interface RecruiterFileRow {
  id: string;
  file_kind: string;
  original_filename: string;
  mime_type: string;
  byte_size: number;
  scan_status: string;
  uploaded_at: string;
}

export interface RecruiterNoteRow {
  id: string;
  note_body: string;
  created_at: string;
  authorName: string;
  authorRole: string;
}

export interface RecruiterStatusHistoryRow {
  id: string;
  from_status: ApplicationStatus | null;
  to_status: ApplicationStatus;
  reason: string | null;
  created_at: string;
  changedByName: string;
}

export interface RecruiterFadvHandoff {
  handoff_status: string;
  external_case_id: string | null;
  invited_at: string | null;
  completed_at: string | null;
  fedex_approval_confirmed_at: string | null;
  last_check_at: string | null;
  next_check_date: string | null;
  checklist: Record<string, boolean>;
  notes: string;
}

export interface RecruiterDocuSignRow {
  id: string;
  document_type: string;
  status: 'not_sent' | 'sent' | 'completed' | 'voided' | 'declined';
  envelope_id: string | null;
  sent_at: string | null;
  completed_at: string | null;
  external_link: string | null;
  notes: string;
}

export interface RecruiterOption {
  id: string;
  full_name: string;
  role: string;
}

export interface RecruiterNotificationRow {
  id: string;
  event_key: string;
  status: string;
  error_message: string | null;
  created_at: string;
}

interface RecruiterDetailWorkspaceProps {
  application: RecruiterDetailApplication;
  submission: RecruiterSubmissionSnapshot | null;
  files: RecruiterFileRow[];
  notes: RecruiterNoteRow[];
  statusHistory: RecruiterStatusHistoryRow[];
  fadvHandoff: RecruiterFadvHandoff;
  docusignRows: RecruiterDocuSignRow[];
  recruiters: RecruiterOption[];
  notifications: RecruiterNotificationRow[];
  canMakeHiringDecisions: boolean;
  isStaging: boolean;
  smtpConfigured: boolean;
  backHref?: string;
  backLabel?: string;
}

const MISSING_PRESETS = [
  'Updated resume or full commercial driving timeline',
  'Employer contact / reference clarification',
  'Schedule and weekend/night availability confirmation',
  'CDL endorsement or medical expiration date clarification',
];

const FADV_STATUSES = [
  { value: 'not_started', label: 'Not Started' },
  { value: 'ready_to_invite', label: APPLICATION_STATUS_LABELS.ready_to_invite_fadv },
  { value: 'invitation_sent', label: APPLICATION_STATUS_LABELS.fadv_invitation_sent },
  { value: 'candidate_completing', label: APPLICATION_STATUS_LABELS.candidate_completing_fadv },
  {
    value: 'screening_complete_review',
    label: APPLICATION_STATUS_LABELS.screening_complete_management_review,
  },
  { value: 'closed', label: 'Closed' },
];

const FADV_CHECKLIST_ITEMS = [
  { key: 'applicationReviewed', label: '1. Certified application & flags reviewed' },
  { key: 'qualificationFlagsChecked', label: '2. CDL / tractor-trailer / schedule fit checked' },
  {
    key: 'readyNoticeSent',
    label: `3. Status moved to ${APPLICATION_STATUS_LABELS.ready_to_invite_fadv}`,
  },
  { key: 'fadvPortalInvitationSentManually', label: '4. Candidate invited manually inside First Advantage portal' },
  { key: 'candidateReminderSentIfNeeded', label: '5. Candidate reminded to complete First Advantage authorization' },
  { key: 'screeningCompleteConfirmedInFadv', label: '6. Screening completion confirmed in First Advantage portal' },
  {
    key: 'managementReviewRecorded',
    label: '7. Escalated to authorized management for hiring decision',
  },
] as const;

export function RecruiterDetailWorkspace({
  application,
  submission,
  files,
  notes: initialNotes,
  statusHistory: initialHistory,
  fadvHandoff: initialFadv,
  docusignRows: initialDocuSign,
  recruiters,
  notifications,
  canMakeHiringDecisions,
  isStaging,
  smtpConfigured,
  backHref = '/recruiter/applications',
  backLabel = 'Back to Applications Pipeline',
}: RecruiterDetailWorkspaceProps) {
  const router = useRouter();

  // Status & assignment
  const [currentStatus, setCurrentStatus] = useState<ApplicationStatus>(application.status);
  const [toStatus, setToStatus] = useState<ApplicationStatus>(application.status);
  const [statusReason, setStatusReason] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusErr, setStatusErr] = useState<string | null>(null);
  const [savingStatus, setSavingStatus] = useState(false);

  const [flexApprovedAt, setFlexApprovedAt] = useState<string | null>(
    application.flexApprovedAt ?? null
  );
  const [savingFlexApprove, setSavingFlexApprove] = useState(false);
  const [flexApproveErr, setFlexApproveErr] = useState<string | null>(null);

  const [assignedId, setAssignedId] = useState<string>(application.assigned_recruiter_id || '');
  const [savingAssign, setSavingAssign] = useState(false);
  const [assignMsg, setAssignMsg] = useState<string | null>(null);

  // Notes
  const [notes, setNotes] = useState<RecruiterNoteRow[]>(initialNotes);
  const [noteBody, setNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteErr, setNoteErr] = useState<string | null>(null);

  // Missing-item generator
  const [selectedMissing, setSelectedMissing] = useState<string[]>([]);
  const [customMissing, setCustomMissing] = useState('');
  const [expiresInDays, setExpiresInDays] = useState(14);
  const [generatingMissing, setGeneratingMissing] = useState(false);
  const [missingResult, setMissingResult] = useState<{
    actionUrl?: string;
    expiresAt: string;
    emailDelivered: boolean;
    emailNotice: string;
  } | null>(null);
  const [missingErr, setMissingErr] = useState<string | null>(null);
  const [copiedMissingUrl, setCopiedMissingUrl] = useState(false);

  // Files
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);

  // First Advantage manual handoff
  const [fadvStatus, setFadvStatus] = useState(initialFadv.handoff_status || 'not_started');
  const [fadvCaseId, setFadvCaseId] = useState(initialFadv.external_case_id || '');
  const [fadvInvitedAt, setFadvInvitedAt] = useState(
    initialFadv.invited_at ? initialFadv.invited_at.slice(0, 10) : ''
  );
  const [fadvCompletedAt, setFadvCompletedAt] = useState(
    initialFadv.completed_at ? initialFadv.completed_at.slice(0, 10) : ''
  );
  const [fadvFedexApprovalConfirmedAt, setFadvFedexApprovalConfirmedAt] = useState(
    initialFadv.fedex_approval_confirmed_at
      ? initialFadv.fedex_approval_confirmed_at.slice(0, 10)
      : ''
  );
  const [fadvLastCheckAt, setFadvLastCheckAt] = useState(
    initialFadv.last_check_at ? initialFadv.last_check_at.slice(0, 10) : ''
  );
  const [fadvNextCheckDate, setFadvNextCheckDate] = useState(initialFadv.next_check_date || '');
  const [fadvChecklist, setFadvChecklist] = useState<Record<string, boolean>>(
    initialFadv.checklist || {}
  );
  const [fadvNotes, setFadvNotes] = useState(initialFadv.notes || '');
  const [savingFadv, setSavingFadv] = useState(false);
  const [fadvMsg, setFadvMsg] = useState<string | null>(null);
  const [fadvErr, setFadvErr] = useState<string | null>(null);

  const [preparingPackage, setPreparingPackage] = useState(false);
  const [packageErr, setPackageErr] = useState<string | null>(null);
  const [packageResult, setPackageResult] = useState<{
    url: string;
    expiresInSeconds: number;
    files: string[];
  } | null>(null);

  // DocuSign external tracking
  const [docusignRows, setDocusignRows] = useState<RecruiterDocuSignRow[]>(initialDocuSign);
  const [dsDocType, setDsDocType] = useState('');
  const [dsStatus, setDsStatus] = useState<'not_sent' | 'sent' | 'completed' | 'voided' | 'declined'>('sent');
  const [dsEnvelopeId, setDsEnvelopeId] = useState('');
  const [dsExternalLink, setDsExternalLink] = useState('');
  const [dsNotes, setDsNotes] = useState('');
  const [savingDs, setSavingDs] = useState(false);
  const [dsErr, setDsErr] = useState<string | null>(null);

  const answers = application.answers;
  const additionalEmployers = Array.isArray(answers.additionalEmployers)
    ? (answers.additionalEmployers as Array<Record<string, unknown>>)
    : [];

  async function handleStatusSave(e: React.FormEvent) {
    e.preventDefault();
    setStatusErr(null);
    setStatusMsg(null);
    setSavingStatus(true);
    try {
      const res = await fetch(`/api/recruiter/applications/${application.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toStatus, reason: statusReason }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusErr(data.error || 'Unable to update status.');
        return;
      }
      setCurrentStatus(toStatus);
      if (!isStatusAllowedForFadvPackage(toStatus)) {
        setPackageResult(null);
      }
      setPackageErr(null);
      setStatusReason('');
      setStatusMsg(
        data.portalAccountNotice || `Status updated to ${APPLICATION_STATUS_LABELS[toStatus]}.`
      );
      router.refresh();
    } catch {
      setStatusErr('Network error while updating status.');
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleFlexApprove(approved: boolean) {
    setFlexApproveErr(null);
    setSavingFlexApprove(true);
    try {
      const res = await fetch(`/api/recruiter/applications/${application.id}/flex-approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          approved,
          reason: approved
            ? 'Approved for Flex Driver Pool eligibility.'
            : 'Flex Driver Pool approval revoked.',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFlexApproveErr(data.error || 'Unable to update Flex Driver Pool approval.');
        return;
      }
      setFlexApprovedAt(data.flexApprovedAt || null);
      router.refresh();
    } catch {
      setFlexApproveErr('Network error updating Flex Driver Pool approval.');
    } finally {
      setSavingFlexApprove(false);
    }
  }

  async function handleAssignSave() {
    setAssignMsg(null);
    setSavingAssign(true);
    try {
      const res = await fetch(`/api/recruiter/applications/${application.id}/assign`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignedRecruiterId: assignedId || null }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAssignMsg(data.error || 'Assignment update failed.');
        return;
      }
      setAssignMsg(
        data.assigneeName ? `Assigned to ${data.assigneeName}.` : 'Application unassigned.'
      );
      router.refresh();
    } catch {
      setAssignMsg('Network error updating assignment.');
    } finally {
      setSavingAssign(false);
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    setNoteErr(null);
    if (noteBody.trim().length < 2) {
      setNoteErr('Enter a note before saving.');
      return;
    }
    setSavingNote(true);
    try {
      const res = await fetch(`/api/recruiter/applications/${application.id}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ noteBody }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNoteErr(data.error || 'Unable to save note.');
        return;
      }
      setNotes((prev) => [data.note as RecruiterNoteRow, ...prev]);
      setNoteBody('');
    } catch {
      setNoteErr('Network error while saving note.');
    } finally {
      setSavingNote(false);
    }
  }

  async function handleGenerateMissingItem(e: React.FormEvent) {
    e.preventDefault();
    setMissingErr(null);
    setMissingResult(null);

    const items = [
      ...selectedMissing,
      ...(customMissing.trim() ? [customMissing.trim()] : []),
    ];
    if (items.length === 0) {
      setMissingErr('Select or type at least one missing item to request.');
      return;
    }

    setGeneratingMissing(true);
    try {
      const res = await fetch(`/api/recruiter/applications/${application.id}/missing-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestedItems: items, expiresInDays }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMissingErr(data.error || 'Unable to generate missing-item link.');
        return;
      }
      setMissingResult({
        actionUrl: data.actionUrl,
        expiresAt: data.expiresAt,
        emailDelivered: Boolean(data.emailDelivered),
        emailNotice: data.emailNotice || '',
      });
      setCustomMissing('');
      router.refresh();
    } catch {
      setMissingErr('Network error generating missing-item request.');
    } finally {
      setGeneratingMissing(false);
    }
  }

  async function handleDownloadFile(fileId: string, fallbackFilename?: string) {
    setFileErr(null);
    setDownloadingFileId(fileId);
    try {
      const res = await fetch(`/api/recruiter/applications/${application.id}/files/${fileId}`);
      if (!res.ok) {
        let errMessage =
          res.status === 422
            ? 'This PDF is password-protected or damaged and cannot be opened safely. Ask the applicant to upload a new copy.'
            : 'Unable to download application file.';
        try {
          const data = await res.json();
          if (data?.error) errMessage = data.error;
        } catch {
          // Response was not JSON
        }
        setFileErr(errMessage);
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";\r\n]+)"?/i);
      const filename = match?.[1] || fallbackFilename || 'document';
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {
      setFileErr('Network error downloading file.');
    } finally {
      setDownloadingFileId(null);
    }
  }

  async function handlePrepareFadvPackage() {
    setPackageErr(null);
    setPackageResult(null);
    setPreparingPackage(true);
    try {
      const res = await fetch(`/api/recruiter/applications/${application.id}/fadv/package`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setPackageErr(data.error || 'Unable to prepare First Advantage package.');
        return;
      }
      if (data.status && typeof data.status === 'string') {
        const nextStatus = data.status as ApplicationStatus;
        if (nextStatus !== currentStatus) {
          setStatusMsg(
            `Status updated to ${data.statusLabel || APPLICATION_STATUS_LABELS[nextStatus]}.`
          );
        }
        setCurrentStatus(nextStatus);
        setToStatus(nextStatus);
      }
      setPackageResult({
        url: data.url,
        expiresInSeconds: Number(data.expiresInSeconds) || 300,
        files: Array.isArray(data.files) ? data.files.map(String) : [],
      });
      router.refresh();
    } catch {
      setPackageErr('Network error while preparing First Advantage package.');
    } finally {
      setPreparingPackage(false);
    }
  }

  async function handleSaveFadv(e: React.FormEvent) {
    e.preventDefault();
    setFadvErr(null);
    setFadvMsg(null);
    setSavingFadv(true);
    try {
      const res = await fetch(`/api/recruiter/applications/${application.id}/fadv`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          handoffStatus: fadvStatus,
          externalCaseId: fadvCaseId || null,
          invitedAt: fadvInvitedAt || null,
          completedAt: fadvCompletedAt || null,
          fedexApprovalConfirmedAt: fadvFedexApprovalConfirmedAt || null,
          lastCheckAt: fadvLastCheckAt || null,
          nextCheckDate: fadvNextCheckDate || null,
          checklist: {
            applicationReviewed: Boolean(fadvChecklist.applicationReviewed),
            qualificationFlagsChecked: Boolean(fadvChecklist.qualificationFlagsChecked),
            readyNoticeSent: Boolean(fadvChecklist.readyNoticeSent),
            fadvPortalInvitationSentManually: Boolean(
              fadvChecklist.fadvPortalInvitationSentManually
            ),
            candidateReminderSentIfNeeded: Boolean(fadvChecklist.candidateReminderSentIfNeeded),
            screeningCompleteConfirmedInFadv: Boolean(
              fadvChecklist.screeningCompleteConfirmedInFadv
            ),
            managementReviewRecorded: Boolean(fadvChecklist.managementReviewRecorded),
          },
          notes: fadvNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFadvErr(data.error || 'Unable to save First Advantage checklist.');
        return;
      }
      setFadvMsg('First Advantage manual handoff saved and audited.');
      router.refresh();
    } catch {
      setFadvErr('Network error saving handoff.');
    } finally {
      setSavingFadv(false);
    }
  }

  async function handleCreateDocuSign(e: React.FormEvent) {
    e.preventDefault();
    setDsErr(null);
    if (dsDocType.trim().length < 2) {
      setDsErr('Enter the document packet title.');
      return;
    }
    setSavingDs(true);
    try {
      const res = await fetch(`/api/recruiter/applications/${application.id}/docusign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType: dsDocType,
          status: dsStatus,
          envelopeId: dsEnvelopeId || null,
          externalLink: dsExternalLink || null,
          notes: dsNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDsErr(data.error || 'Unable to save DocuSign record.');
        return;
      }
      setDocusignRows((prev) => [data.record as RecruiterDocuSignRow, ...prev]);
      setDsDocType('');
      setDsEnvelopeId('');
      setDsExternalLink('');
      setDsNotes('');
    } catch {
      setDsErr('Network error saving DocuSign record.');
    } finally {
      setSavingDs(false);
    }
  }

  async function handleUpdateDocuSignStatus(
    trackingId: string,
    status: 'not_sent' | 'sent' | 'completed' | 'voided' | 'declined'
  ) {
    setDsErr(null);
    try {
      const res = await fetch(`/api/recruiter/applications/${application.id}/docusign`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackingId, status }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDsErr(data.error || 'Unable to update DocuSign status.');
        return;
      }
      setDocusignRows((prev) =>
        prev.map((row) => (row.id === trackingId ? (data.record as RecruiterDocuSignRow) : row))
      );
    } catch {
      setDsErr('Network error updating DocuSign status.');
    }
  }

  const inputClass =
    'mt-1 w-full min-h-[40px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-xs text-[#0E0B1F] focus:border-[#200C78] focus:outline-none';

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-4">
        <div>
          <Link
            href={backHref}
            className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#200C78] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{backLabel}</span>
          </Link>
          <h1 className="font-display-italic mt-1 text-3xl uppercase leading-none text-[#0E0B1F]">
            {application.applicant_name || 'Saved Draft'}{' '}
            <span className="font-mono text-lg not-italic text-[#5C586E] tabular-nums">
              ({application.reference_number})
            </span>
          </h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#5C586E]">
            <span>
              Opening: <strong className="text-[#0E0B1F]">{application.jobTitle}</strong> · Terminal:{' '}
              <strong className="text-[#0E0B1F]">
                {application.terminalLabel || 'Multi-Terminal / Flex'}
              </strong>{' '}
              · Current Status:
            </span>
            <span
              className={`inline-block border px-2 py-0.5 text-[11px] font-bold ${APPLICATION_STATUS_BADGE_CLASSES[currentStatus]}`}
            >
              {APPLICATION_STATUS_LABELS[currentStatus]}
            </span>
            {application.has_missing_items ? ' · Missing Items Flagged' : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href="https://fadv.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#0E0B1F] bg-[#FFFFFF] px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#F7F6F2]"
          >
            <span>Open First Advantage Portal</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Deferred SMTP notice */}
      {!smtpConfigured && (
        <div className="border border-[#B45309]/40 bg-[#FFFFFF] p-4 text-xs text-[#0E0B1F] flex items-start gap-2.5">
          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
          <span>
            <strong>SMTP email delivery deferred:</strong> Automated emails log as &ldquo;Not sent:
            SMTP not configured&rdquo;. In staging, missing-item links appear below with a Copy
            button so you can share them during testing.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Main Left Column (7 cols) */}
        <div className="space-y-6 xl:col-span-7">
          {/* Qualification Flags (Human review only) */}
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
              <ShieldAlert className="h-4 w-4 text-[#B34100]" aria-hidden="true" />
              <span>Qualification Review Flags (Human Review Only)</span>
            </h2>
            <p className="text-xs text-[#5C586E]">
              Flags never auto-reject or auto-hire applicants. Review responses directly below.
            </p>
            {application.qualification_flags.length === 0 ? (
              <p className="border border-[#15803D]/30 bg-[#F7F6F2] p-3 text-xs font-medium text-[#15803D]">
                No qualification review flags triggered.
              </p>
            ) : (
              <ul className="space-y-2">
                {application.qualification_flags.map((flag, i) => (
                  <li
                    key={i}
                    className={`border p-3 text-xs ${
                      flag.severity === 'review'
                        ? 'border-[#B45309]/40 bg-[#F7F6F2] text-[#0E0B1F]'
                        : 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]'
                    }`}
                  >
                    <strong className="uppercase">{flag.severity}:</strong> {flag.label}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {application.isFlex && (
            <section className="border border-[#200C78]/40 bg-[#FFFFFF] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-3">
                <div>
                  <h2 className="text-sm font-bold uppercase tracking-wider text-[#200C78]">
                    Flex Driver Program Availability &amp; Approval
                  </h2>
                  <p className="text-xs text-[#5C586E]">
                    {flexApprovedAt
                      ? `Approved for Flex Pool on ${new Date(flexApprovedAt).toLocaleDateString('en-US')}`
                      : 'Pending Management Approval for Flex Pool Roster'}
                  </p>
                </div>
                {canMakeHiringDecisions && (
                  <button
                    type="button"
                    disabled={savingFlexApprove}
                    onClick={() => handleFlexApprove(!flexApprovedAt)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 px-3.5 py-2 text-xs font-bold uppercase text-[#FFFFFF] disabled:opacity-60 ${
                      flexApprovedAt
                        ? 'bg-[#5C586E] hover:bg-[#3F3B52]'
                        : 'bg-[#200C78] hover:bg-[#160755]'
                    }`}
                  >
                    {savingFlexApprove && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    )}
                    <span>{flexApprovedAt ? 'Revoke Flex Approval' : 'Approve Flex Driver'}</span>
                  </button>
                )}
              </div>
              {flexApproveErr && <p className="text-xs text-[#B91C1C]">{flexApproveErr}</p>}
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div>
                  <span className="block text-[#5C586E]">Assignment Model</span>
                  <strong className="text-[#0E0B1F]">
                    {application.flexPreferredTerminal === 'either'
                      ? 'Legacy preference: Either 170 or 176'
                      : application.flexPreferredTerminal
                        ? `Legacy preference: Terminal ${application.flexPreferredTerminal}`
                        : 'No assigned terminal (shifts posted in Driver Portal once approved)'}
                  </strong>
                </div>
                <div>
                  <span className="block text-[#5C586E]">FedEx ID Status</span>
                  <strong className="text-[#0E0B1F]">
                    {application.fedexIdStatus || 'Not specified'}
                  </strong>
                </div>
                {application.fedexIdNumber && (
                  <div className="sm:col-span-2">
                    <span className="block text-[#5C586E]">FedEx ID Number (If Known)</span>
                    <strong className="font-mono text-[#0E0B1F]">
                      {application.fedexIdNumber}
                    </strong>
                  </div>
                )}
                {application.flexDaysAvailable && application.flexDaysAvailable.length > 0 && (
                  <div className="sm:col-span-2">
                    <span className="block text-[#5C586E]">
                      Legacy Days Available (Sunday–Saturday)
                    </span>
                    <strong className="text-[#0E0B1F]">
                      {application.flexDaysAvailable.join(', ')}
                    </strong>
                  </div>
                )}
                {application.flexPreferredHours && (
                  <div>
                    <span className="block text-[#5C586E]">Legacy Preferred Hours</span>
                    <strong className="text-[#0E0B1F]">{application.flexPreferredHours}</strong>
                  </div>
                )}
                {application.flexRestrictions && (
                  <div>
                    <span className="block text-[#5C586E]">Legacy Schedule Restrictions</span>
                    <strong className="text-[#0E0B1F]">{application.flexRestrictions}</strong>
                  </div>
                )}
                {application.flexNotes && (
                  <div className="sm:col-span-2">
                    <span className="block text-[#5C586E]">Legacy Applicant Flex Notes</span>
                    <p className="mt-0.5 text-[#0E0B1F]">{application.flexNotes}</p>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Applicant Answers & Work History */}
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-5">
            <h2 className="border-b border-[#DDD9CF] pb-2.5 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
              Application Details
            </h2>

            <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
              <div>
                <span className="block text-[#5C586E]">Legal / Preferred Name</span>
                <strong className="text-[#0E0B1F]">
                  {application.applicant_name || 'N/A'}
                  {application.preferred_name ? ` (“${application.preferred_name}”)` : ''}
                </strong>
              </div>
              <div>
                <span className="block text-[#5C586E]">Email &amp; Mobile ({application.preferred_contact})</span>
                <strong className="text-[#0E0B1F]">
                  {application.email || 'N/A'} · {application.mobile_phone || 'N/A'}
                </strong>
              </div>
              <div>
                <span className="block text-[#5C586E]">Address &amp; Location</span>
                <strong className="text-[#0E0B1F]">
                  {[
                    answers.streetAddress ? String(answers.streetAddress) : '',
                    [application.city, application.state, application.zip].filter(Boolean).join(', '),
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'N/A'}
                </strong>
              </div>
              <div>
                <span className="block text-[#5C586E]">How Applicant Heard About Us</span>
                <strong className="text-[#0E0B1F]">
                  {formatHowHeardDisplay(answers.howHeard, answers.howHeardDetail)}
                </strong>
              </div>
              <div>
                <span className="block text-[#5C586E]">Work Authorization / 21+</span>
                <strong className="text-[#0E0B1F]">
                  US Authorized: {String(answers.authorizedToWork || 'N/A').toUpperCase()} · Age 21+:{' '}
                  {application.age_21_confirmed === true
                    ? 'Confirmed'
                    : application.age_21_confirmed === false
                      ? 'Unconfirmed'
                      : application.age_18_confirmed
                        ? 'Legacy record (18+ confirmed)'
                        : 'Unconfirmed'}
                </strong>
              </div>
              <div>
                <span className="block text-[#5C586E]">CDL Status / Class / State / Expiration</span>
                <strong className="text-[#0E0B1F]">
                  {String(answers.cdlStatus || 'N/A')} · {String(answers.cdlClass || 'N/A')} (
                  {String(answers.cdlState || 'N/A')}) · Exp:{' '}
                  {String(answers.cdlExpiration || 'N/A')}
                </strong>
              </div>
              <div>
                <span className="block text-[#5C586E]">Commercial &amp; Tractor-Trailer Experience</span>
                <strong className="text-[#0E0B1F]">
                  {answers.totalTractorTrailerYears !== undefined &&
                  String(answers.totalTractorTrailerYears).trim() !== '' ? (
                    <>
                      Total: {String(answers.totalTractorTrailerYears)} yrs · Last 3 yrs:{' '}
                      {String(answers.tractorTrailerYearsLast3 ?? '0')} yrs · Last 10 yrs:{' '}
                      {String(answers.tractorTrailerYearsLast10 ?? '0')} yrs · Doubles/Triples:{' '}
                      {String(answers.doublesTriplesYears ?? '0')} yrs · T Endorsement:{' '}
                      {String(answers.doublesTriplesEndorsement || 'N/A').toUpperCase()}
                    </>
                  ) : (
                    <>
                      {String(answers.commercialDrivingYears || '0')} yrs commercial · 2-in-3 yrs:{' '}
                      {String(answers.tractorTrailer2of3 || 'N/A').toUpperCase()} · 5-in-10 yrs:{' '}
                      {String(answers.tractorTrailer5of10 || 'N/A').toUpperCase()}
                      {answers.tractorTrailerMonths
                        ? ` · ${String(answers.tractorTrailerMonths)} mos (info)`
                        : ''}
                    </>
                  )}
                </strong>
              </div>
              <div className="sm:col-span-2">
                <span className="block text-[#5C586E]">Endorsements</span>
                <strong className="text-[#0E0B1F]">
                  {Array.isArray(answers.endorsements) && answers.endorsements.length > 0
                    ? answers.endorsements.join(', ')
                    : 'None listed'}
                </strong>
              </div>
              <div className="sm:col-span-2">
                <span className="block text-[#5C586E]">Linehaul / P&amp;D Summary</span>
                <p className="mt-0.5 text-[#0E0B1F]">
                  {String(answers.linehaulPdExperience || 'Not provided')}
                </p>
              </div>
              <div>
                <span className="block text-[#5C586E]">Schedule &amp; Start Availability</span>
                <p className="mt-0.5 font-medium text-[#0E0B1F]">
                  {String(answers.scheduleAvailability || 'N/A')} ({String(answers.startAvailability || '')}
                  {answers.startDateNote ? ` — ${String(answers.startDateNote)}` : ''})
                </p>
              </div>
              <div>
                <span className="block text-[#5C586E]">DOT Medical Card Readiness</span>
                <p className="mt-0.5 font-medium text-[#0E0B1F]">
                  {String(answers.dotMedicalCardStatus || 'N/A')}{' '}
                  {answers.dotMedicalExpiration ? `(Exp: ${String(answers.dotMedicalExpiration)})` : ''}
                </p>
              </div>
            </div>

            <div className="border-t border-[#DDD9CF] pt-4 text-xs space-y-2">
              <h3 className="font-bold uppercase tracking-wider text-[#0E0B1F]">
                Employment History
              </h3>
              <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-3">
                <p className="font-semibold text-[#0E0B1F]">
                  {String(answers.currentEmployerName || 'N/A')} —{' '}
                  {String(answers.currentEmployerRole || 'N/A')}
                </p>
                <p className="mt-0.5 text-[#5C586E]">
                  {String(answers.currentEmployerStart || '')} to{' '}
                  {answers.currentEmployerIsCurrent
                    ? 'Present'
                    : String(answers.currentEmployerEnd || 'N/A')}{' '}
                  · Contact permission: {String(answers.permissionToContact || 'N/A')}
                </p>
                {Boolean(answers.reasonForLeaving) && (
                  <p className="mt-1 text-[#5C586E]">
                    Reason: {String(answers.reasonForLeaving)}
                  </p>
                )}
              </div>

              {additionalEmployers.map((emp, idx) => (
                <div key={idx} className="border border-[#DDD9CF] bg-[#F7F6F2] p-3">
                  <p className="font-semibold text-[#0E0B1F]">
                    {String(emp.employerName || '')} — {String(emp.role || '')}
                  </p>
                  <p className="mt-0.5 text-[#5C586E]">
                    {String(emp.startDate || '')} to {String(emp.endDate || 'N/A')}
                    {emp.reasonForLeaving ? ` · ${String(emp.reasonForLeaving)}` : ''}
                  </p>
                </div>
              ))}
            </div>

            {submission && (
              <div className="border border-[#15803D]/30 bg-[#F7F6F2] p-4 text-xs space-y-1.5">
                <p className="font-bold uppercase tracking-wider text-[#15803D]">
                  Immutable Certified Submission Receipt
                </p>
                <p>
                  <strong>Typed Signature:</strong> {submission.typed_signature} ·{' '}
                  <strong>Signed At:</strong>{' '}
                  {new Date(submission.signed_at).toLocaleString('en-US', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
                <p className="text-[#5C586E]">{submission.certification_text}</p>
              </div>
            )}
          </section>

          {/* Private Uploaded Files */}
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
              Private Applicant Files ({files.length})
            </h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {(['resume', 'cdl_front', 'cdl_back', 'dot_medical_card'] as const).map((reqKind) => {
                const hasKind = files.some((f) => f.file_kind === reqKind);
                return (
                  <div
                    key={reqKind}
                    className={`flex items-center justify-between border px-3 py-2 text-xs ${
                      hasKind
                        ? 'border-[#15803D]/40 bg-[#DCFCE7] text-[#14532D]'
                        : 'border-[#B34100]/40 bg-[#FFEDD5] text-[#9A3412]'
                    }`}
                  >
                    <span className="font-semibold">
                      {formatApplicationFileKindLabel(reqKind)}
                    </span>
                    <span className="font-mono font-bold uppercase">
                      {hasKind ? 'Received' : 'Missing'}
                    </span>
                  </div>
                );
              })}
            </div>
            {fileErr && (
              <p
                role="alert"
                className="border border-[#B91C1C]/40 bg-[#FEE2E2] px-3 py-2 text-xs font-medium text-[#7F1D1D]"
              >
                {fileErr}
              </p>
            )}
            {files.length === 0 ? (
              <p className="text-xs text-[#5C586E]">No files uploaded with this application.</p>
            ) : (
              <ul className="divide-y divide-[#DDD9CF] border border-[#DDD9CF]">
                {files.map((f) => {
                  const ext = getExtensionFromPath(f.original_filename);
                  const canWatermark = isWatermarkableExtension(ext);
                  return (
                    <li
                      key={f.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 font-semibold text-[#0E0B1F]">
                          <FileText className="h-4 w-4 shrink-0 text-[#200C78]" aria-hidden="true" />
                          <span className="truncate">{f.original_filename}</span>
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#5C586E] tabular-nums">
                          {formatApplicationFileKindLabel(f.file_kind)} ·{' '}
                          {Math.max(1, Math.round(f.byte_size / 1024))} KB · scan: {f.scan_status}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {!canWatermark && (
                          <span className="font-mono text-[11px] text-[#5C586E]">
                            not watermarked: file type
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDownloadFile(f.id, f.original_filename)}
                          disabled={downloadingFileId === f.id}
                          className="inline-flex min-h-[36px] items-center gap-1.5 border border-[#0E0B1F] bg-[#F7F6F2] px-3 py-1.5 font-semibold text-[#0E0B1F] hover:bg-[#0E0B1F] hover:text-[#F7F6F2] disabled:opacity-50"
                        >
                          {downloadingFileId === f.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>Download</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* First Advantage Manual Handoff Checklist */}
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD9CF] pb-3">
              <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
                <ClipboardCheck className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
                <span>First Advantage Manual Handoff</span>
              </h2>
              <span className="font-mono text-[11px] text-[#5C586E]">
                No MVR / Clearinghouse / Drug Results Stored Here
              </span>
            </div>

            {/* Package Preparation */}
            <div className="border border-[#DDD9CF] bg-[#F7F6F2] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#0E0B1F]">
                    Manual Submission Package
                  </p>
                  <p className="text-[11px] text-[#5C586E]">
                    Assembles a temporary ZIP with the approved application PDF and applicant files.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handlePrepareFadvPackage}
                  disabled={!isStatusAllowedForFadvPackage(currentStatus) || preparingPackage}
                  className="inline-flex min-h-[38px] items-center gap-2 bg-[#0E0B1F] px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#200C78] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {preparingPackage && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  )}
                  <span>Prepare First Advantage Package</span>
                </button>
              </div>

              {!isStatusAllowedForFadvPackage(currentStatus) && (
                <p className="text-xs text-[#5C586E]">
                  Package preparation is disabled until application status is{' '}
                  <strong>Qualified for First Advantage</strong>,{' '}
                  <strong>First Advantage Document Package Prepared</strong>,{' '}
                  <strong>First Advantage Initiated</strong>,{' '}
                  <strong>First Advantage In Progress</strong>,{' '}
                  <strong>First Advantage Completed / FedEx Approval Confirmed</strong>, or{' '}
                  <strong>Ready for Hiring</strong>.
                </p>
              )}

              {packageErr && <p className="text-xs text-[#B91C1C]">{packageErr}</p>}

              {packageResult && (
                <div className="border border-[#15803D]/40 bg-[#FFFFFF] p-3 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <a
                      href={packageResult.url}
                      download
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[36px] items-center gap-1.5 bg-[#15803D] px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-[#FFFFFF] hover:bg-[#14532D]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Download package</span>
                    </a>
                    <span className="font-semibold text-[#B45309]">
                      Link expires in 5 minutes. Do not email this file.
                    </span>
                  </div>
                  {packageResult.files.length > 0 && (
                    <p className="font-mono text-[11px] text-[#5C586E]">
                      Included files: {packageResult.files.join(', ')}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Handoff Milestone Summary */}
            <div className="grid grid-cols-1 gap-2 border border-[#DDD9CF] bg-[#F7F6F2] p-3 text-xs sm:grid-cols-4">
              <div>
                <span className="block text-[11px] text-[#5C586E]">Invited Date</span>
                <strong className="text-[#0E0B1F]">{fadvInvitedAt || 'Not recorded'}</strong>
              </div>
              <div>
                <span className="block text-[11px] text-[#5C586E]">First Advantage completed</span>
                <strong className="text-[#0E0B1F]">{fadvCompletedAt || 'Not recorded'}</strong>
              </div>
              <div>
                <span className="block text-[11px] text-[#5C586E]">FedEx approval confirmed</span>
                <strong className="text-[#0E0B1F]">
                  {fadvFedexApprovalConfirmedAt || 'Not recorded'}
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-[#5C586E]">Next Check</span>
                <strong className="text-[#0E0B1F]">{fadvNextCheckDate || 'Not set'}</strong>
              </div>
            </div>

            {fadvErr && <p className="text-xs text-[#B91C1C]">{fadvErr}</p>}
            {fadvMsg && <p className="text-xs font-medium text-[#15803D]">{fadvMsg}</p>}

            <form onSubmit={handleSaveFadv} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
                    Handoff Stage
                  </label>
                  <select
                    value={fadvStatus}
                    onChange={(e) => setFadvStatus(e.target.value)}
                    className={inputClass}
                  >
                    {FADV_STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
                    First Advantage External Case / Ref ID
                  </label>
                  <input
                    type="text"
                    value={fadvCaseId}
                    onChange={(e) => setFadvCaseId(e.target.value)}
                    className={inputClass}
                    placeholder="Optional external reference ID"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
                    Invited Date
                  </label>
                  <input
                    type="date"
                    value={fadvInvitedAt}
                    onChange={(e) => setFadvInvitedAt(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
                    Last Checked Date
                  </label>
                  <input
                    type="date"
                    value={fadvLastCheckAt}
                    onChange={(e) => setFadvLastCheckAt(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
                    Next Check Reminder Date
                  </label>
                  <input
                    type="date"
                    value={fadvNextCheckDate}
                    onChange={(e) => setFadvNextCheckDate(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
                    First Advantage completed
                  </label>
                  <input
                    type="date"
                    value={fadvCompletedAt}
                    onChange={(e) => setFadvCompletedAt(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
                    FedEx approval confirmed
                  </label>
                  <input
                    type="date"
                    value={fadvFedexApprovalConfirmedAt}
                    onChange={(e) => setFadvFedexApprovalConfirmedAt(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                {FADV_CHECKLIST_ITEMS.map((item) => (
                  <label
                    key={item.key}
                    className="flex min-h-[38px] cursor-pointer items-center gap-2.5 border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(fadvChecklist[item.key])}
                      onChange={(e) =>
                        setFadvChecklist((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#200C78]"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
                  Handoff Coordination Notes
                </label>
                <textarea
                  rows={2}
                  value={fadvNotes}
                  onChange={(e) => setFadvNotes(e.target.value)}
                  className={inputClass}
                  placeholder="Process dates or candidate follow-up status only — never paste screening results."
                />
              </div>

              <button
                type="submit"
                disabled={savingFadv}
                className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299] disabled:opacity-60"
              >
                {savingFadv && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>Save First Advantage Handoff</span>
              </button>
            </form>

            <p className="border-t border-[#DDD9CF] pt-3 text-xs text-[#5C586E]">
              Upload these files in the First Advantage employer portal yourself. This website does
              not submit anything to First Advantage.
            </p>
          </section>

          {/* External DocuSign Tracking */}
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-4">
            <h2 className="flex items-center gap-2 border-b border-[#DDD9CF] pb-3 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
              <FileSignature className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
              <span>External DocuSign Tracking</span>
            </h2>
            {dsErr && <p className="text-xs text-[#B91C1C]">{dsErr}</p>}

            {docusignRows.length > 0 && (
              <div className="space-y-2">
                {docusignRows.map((row) => (
                  <div
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-3 border border-[#DDD9CF] bg-[#F7F6F2] p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#0E0B1F]">{row.document_type}</p>
                      <p className="text-[#5C586E]">
                        Status: <strong className="uppercase">{row.status}</strong>
                        {row.envelope_id ? ` · Envelope: ${row.envelope_id}` : ''}
                      </p>
                      {row.external_link && (
                        <a
                          href={row.external_link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#200C78] underline"
                        >
                          <span>Open External Link</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                    <select
                      aria-label={`DocuSign status for ${row.document_type}`}
                      value={row.status}
                      onChange={(e) =>
                        handleUpdateDocuSignStatus(
                          row.id,
                          e.target.value as RecruiterDocuSignRow['status']
                        )
                      }
                      className="min-h-[36px] border border-[#DDD9CF] bg-[#FFFFFF] px-2 py-1 text-xs"
                    >
                      <option value="not_sent">not_sent</option>
                      <option value="sent">sent</option>
                      <option value="completed">completed</option>
                      <option value="voided">voided</option>
                      <option value="declined">declined</option>
                    </select>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleCreateDocuSign} className="grid grid-cols-1 gap-3 border-t border-[#DDD9CF] pt-4 sm:grid-cols-2">
              <input
                type="text"
                value={dsDocType}
                onChange={(e) => setDsDocType(e.target.value)}
                placeholder="Document / Packet Name *"
                className={inputClass}
              />
              <select
                value={dsStatus}
                onChange={(e) =>
                  setDsStatus(e.target.value as RecruiterDocuSignRow['status'])
                }
                className={inputClass}
              >
                <option value="not_sent">not_sent</option>
                <option value="sent">sent</option>
                <option value="completed">completed</option>
                <option value="voided">voided</option>
                <option value="declined">declined</option>
              </select>
              <input
                type="text"
                value={dsEnvelopeId}
                onChange={(e) => setDsEnvelopeId(e.target.value)}
                placeholder="DocuSign Envelope ID (optional)"
                className={inputClass}
              />
              <input
                type="url"
                value={dsExternalLink}
                onChange={(e) => setDsExternalLink(e.target.value)}
                placeholder="https://... external DocuSign link (optional)"
                className={inputClass}
              />
              <input
                type="text"
                value={dsNotes}
                onChange={(e) => setDsNotes(e.target.value)}
                placeholder="Notes (optional)"
                className={`${inputClass} sm:col-span-2`}
              />
              <button
                type="submit"
                disabled={savingDs}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 border border-[#0E0B1F] bg-[#FFFFFF] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#F7F6F2] sm:w-fit"
              >
                {savingDs && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>Add DocuSign Entry</span>
              </button>
            </form>
          </section>
        </div>

        {/* Action Right Column (5 cols) */}
        <div className="space-y-6 xl:col-span-5">
          {/* Status Transition Panel */}
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-4">
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
              Pipeline Status &amp; Decision Control
            </h2>
            {!canMakeHiringDecisions && (
              <div className="flex items-start gap-2 border border-[#B45309]/40 bg-[#F7F6F2] p-3 text-xs text-[#0E0B1F]">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
                <span>
                  Authorized management only:{' '}
                  {MANAGEMENT_ONLY_STATUSES.map((st) => APPLICATION_STATUS_LABELS[st]).join(', ')}{' '}
                  require Authorized Management or Administrator privileges.
                </span>
              </div>
            )}
            {statusErr && (
              <p className="flex items-start gap-1.5 text-xs text-[#B91C1C]">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{statusErr}</span>
              </p>
            )}
            {statusMsg && (
              <p className="flex items-start gap-1.5 text-xs font-medium text-[#15803D]">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{statusMsg}</span>
              </p>
            )}

            <form onSubmit={handleStatusSave} className="space-y-3">
              <div>
                <label htmlFor="toStatus" className="block text-[11px] font-bold uppercase text-[#5C586E]">
                  Set Application Status
                </label>
                <select
                  id="toStatus"
                  value={toStatus}
                  onChange={(e) => setToStatus(e.target.value as ApplicationStatus)}
                  className={inputClass}
                >
                  {APPLICATION_STATUSES.map((st) => {
                    const requiresPackageSkipOverride =
                      currentStatus === 'ready_to_invite_fadv' && st === 'fadv_invitation_sent';
                    const locked =
                      (isManagementOnlyStatus(st) || requiresPackageSkipOverride) &&
                      !canMakeHiringDecisions;
                    return (
                      <option key={st} value={st} disabled={locked}>
                        {APPLICATION_STATUS_LABELS[st]}
                        {locked
                          ? requiresPackageSkipOverride
                            ? ' (Prepare package first or Authorized management override)'
                            : ' (Authorized management only)'
                          : ''}
                      </option>
                    );
                  })}
                </select>
                {!canMakeHiringDecisions && (
                  <p className="mt-1 text-[11px] text-[#5C586E]">
                    Authorized management only for {MANAGEMENT_ONLY_STATUSES.map((st) => APPLICATION_STATUS_LABELS[st]).join(', ')}.
                    {currentStatus === 'ready_to_invite_fadv'
                      ? ' Prepare First Advantage Package first before moving to First Advantage Initiated.'
                      : ''}
                  </p>
                )}
                {canMakeHiringDecisions &&
                  currentStatus === 'ready_to_invite_fadv' &&
                  toStatus === 'fadv_invitation_sent' && (
                    <p className="mt-1 text-[11px] text-[#B45309]">
                      Management override reason required to mark First Advantage Initiated without
                      preparing the document package first.
                    </p>
                  )}
              </div>

              <div>
                <label htmlFor="statusReason" className="block text-[11px] font-bold uppercase text-[#5C586E]">
                  Transition Reason / Decision Note
                </label>
                <input
                  id="statusReason"
                  type="text"
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="Required for management hiring decisions"
                  className={inputClass}
                />
              </div>

              <button
                type="submit"
                disabled={savingStatus}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 bg-[#F4640C] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] hover:bg-[#FF7824] disabled:opacity-60"
              >
                {savingStatus && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>Update Application Status</span>
              </button>
            </form>

            <p className="border-t border-[#DDD9CF] pt-3 text-[11px] text-[#5C586E]">
              Note: Marking an applicant <strong>{APPLICATION_STATUS_LABELS.hired}</strong> never creates a Driver Portal login
              automatically. Authorized administrators issue portal invitations separately.
            </p>
          </section>

          {/* Recruiter Assignment */}
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
              <UserCheck className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
              <span>Assigned Recruiter</span>
            </h2>
            <div className="flex gap-2">
              <select
                aria-label="Assigned recruiter"
                value={assignedId}
                onChange={(e) => setAssignedId(e.target.value)}
                className={`${inputClass} mt-0 flex-1`}
              >
                <option value="">Unassigned</option>
                {recruiters.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.full_name} ({r.role})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAssignSave}
                disabled={savingAssign}
                className="min-h-[40px] shrink-0 bg-[#0E0B1F] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#200C78]"
              >
                {savingAssign ? '...' : 'Assign'}
              </button>
            </div>
            {assignMsg && <p className="text-xs text-[#200C78]">{assignMsg}</p>}
          </section>

          {/* Missing-Item Single-Use Link Generator */}
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
              <Send className="h-4 w-4 text-[#B34100]" aria-hidden="true" />
              <span>Request Missing Items</span>
            </h2>
            <p className="text-xs text-[#5C586E]">
              Generates an expiring, single-use upload link for this applicant. Never stored in
              audit logs.
            </p>

            <form onSubmit={handleGenerateMissingItem} className="space-y-3">
              <div className="space-y-1.5">
                {MISSING_PRESETS.map((item) => {
                  const checked = selectedMissing.includes(item);
                  return (
                    <label
                      key={item}
                      className="flex min-h-[36px] cursor-pointer items-center gap-2 border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedMissing((prev) =>
                            checked ? prev.filter((x) => x !== item) : [...prev, item]
                          )
                        }
                        className="h-4 w-4 accent-[#200C78]"
                      />
                      <span>{item}</span>
                    </label>
                  );
                })}
              </div>

              <input
                type="text"
                value={customMissing}
                onChange={(e) => setCustomMissing(e.target.value)}
                placeholder="Additional custom item request..."
                className={inputClass}
              />

              <div className="flex items-center gap-3">
                <label className="text-xs font-medium text-[#5C586E]">Expires (days):</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(Number(e.target.value) || 14)}
                  className="w-20 border border-[#DDD9CF] px-2 py-1.5 text-xs"
                />
              </div>

              {missingErr && <p className="text-xs text-[#B91C1C]">{missingErr}</p>}

              <button
                type="submit"
                disabled={generatingMissing}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 bg-[#0E0B1F] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#200C78] disabled:opacity-60"
              >
                {generatingMissing && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                <span>Generate Missing-Item Link</span>
              </button>
            </form>

            {missingResult && (
              <div className="border border-[#F4640C]/40 bg-[#F7F6F2] p-3.5 text-xs space-y-2">
                <p className="font-semibold text-[#0E0B1F]">
                  Single-use link created (expires{' '}
                  {new Date(missingResult.expiresAt).toLocaleDateString('en-US')})
                </p>
                <p className="text-[#5C586E]">{missingResult.emailNotice}</p>
                {isStaging && missingResult.actionUrl && (
                  <div className="space-y-2 pt-1">
                    <code className="block overflow-x-auto border border-[#DDD9CF] bg-[#FFFFFF] p-2 font-mono text-[11px]">
                      {missingResult.actionUrl}
                    </code>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(missingResult.actionUrl!);
                        setCopiedMissingUrl(true);
                        setTimeout(() => setCopiedMissingUrl(false), 2500);
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 bg-[#F4640C] px-3 py-1.5 text-xs font-bold text-[#0E0B1F]"
                    >
                      {copiedMissingUrl ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copy Staging Link</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Attributable Internal Notes */}
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-4">
            <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
              <MessageSquarePlus className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
              <span>Internal Recruiting Notes ({notes.length})</span>
            </h2>
            <p className="text-[11px] text-[#5C586E]">
              Internal only — never visible to applicants or drivers.
            </p>
            {noteErr && <p className="text-xs text-[#B91C1C]">{noteErr}</p>}

            <form onSubmit={handleAddNote} className="space-y-2">
              <textarea
                rows={3}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Add interview, availability, or handoff coordination note..."
                className={inputClass}
              />
              <button
                type="submit"
                disabled={savingNote}
                className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#2C1299]"
              >
                {savingNote && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>Save Internal Note</span>
              </button>
            </form>

            <ul className="space-y-2 border-t border-[#DDD9CF] pt-3">
              {notes.map((n) => (
                <li key={n.id} className="border border-[#DDD9CF] bg-[#F7F6F2] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#5C586E]">
                    <strong className="text-[#0E0B1F]">
                      {n.authorName} ({n.authorRole})
                    </strong>
                    <span className="font-mono tabular-nums">
                      {new Date(n.created_at).toLocaleString('en-US', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[#0E0B1F]">{n.note_body}</p>
                </li>
              ))}
            </ul>
          </section>

          {/* Status History & Notification Log */}
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 space-y-4">
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#0E0B1F]">
              Status Timeline &amp; Notification History
            </h2>

            <div className="space-y-2 text-xs">
              {initialHistory.map((h) => (
                <div key={h.id} className="border-l-2 border-[#200C78] pl-3 py-1">
                  <p className="font-semibold text-[#0E0B1F]">
                    {h.from_status ? `${APPLICATION_STATUS_LABELS[h.from_status]} → ` : ''}
                    {APPLICATION_STATUS_LABELS[h.to_status]}
                  </p>
                  <p className="text-[11px] text-[#5C586E]">
                    {h.changedByName} ·{' '}
                    {new Date(h.created_at).toLocaleString('en-US', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                    {h.reason ? ` — ${h.reason}` : ''}
                  </p>
                </div>
              ))}
            </div>

            {notifications.length > 0 && (
              <div className="border-t border-[#DDD9CF] pt-3 space-y-1.5 text-xs">
                <p className="font-bold uppercase tracking-wider text-[#5C586E]">
                  Notification Events
                </p>
                {notifications.map((n) => (
                  <div key={n.id} className="border border-[#DDD9CF] bg-[#F7F6F2] p-2.5 text-[11px]">
                    <p className="font-mono font-semibold text-[#0E0B1F]">
                      {n.event_key} · {n.status}
                    </p>
                    {n.error_message && <p className="text-[#B45309]">{n.error_message}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
