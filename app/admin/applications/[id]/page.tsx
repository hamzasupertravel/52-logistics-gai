import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { canMakeHiringDecision, type ApplicationStatus } from '@/lib/domain/rules';
import { hasSmtpConfig, isStaging } from '@/lib/env';
import {
  RecruiterDetailWorkspace,
  type RecruiterDetailApplication,
  type RecruiterDocuSignRow,
  type RecruiterFadvHandoff,
  type RecruiterFileRow,
  type RecruiterNoteRow,
  type RecruiterNotificationRow,
  type RecruiterOption,
  type RecruiterStatusHistoryRow,
  type RecruiterSubmissionSnapshot,
} from '@/components/recruiter/RecruiterDetailWorkspace';
import type { QualificationFlag } from '@/lib/recruiting/validation';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminApplicationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireRole(['admin'], { requireMfa: true });
  const { id } = await params;

  if (!UUID_REGEX.test(id)) {
    notFound();
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return (
      <DatabaseQueryErrorAlert
        title="Unable to load application"
        message={MISSING_SUPABASE_SECRET_ERROR}
      />
    );
  }

  // Keep voluntary_demographics strictly segregated from individual application review views
  const [
    { data: appRow, error: appErr },
    { data: submissionRow, error: subErr },
    { data: fileRows, error: fileErr },
    { data: noteRows, error: noteErr },
    { data: historyRows, error: histErr },
    { data: fadvRow, error: fadvErr },
    { data: docusignRows, error: dsErr },
    { data: recruiterProfiles, error: recErr },
    { data: notificationRows, error: notifErr },
  ] = await Promise.all([
    admin
      .from('applications')
      .select(
        'id, reference_number, applicant_name, preferred_name, email, mobile_phone, city, state, zip, preferred_contact, age_18_confirmed, age_21_confirmed, answers, qualification_flags, missing_items, has_missing_items, status, assigned_recruiter_id, submitted_at, created_at, is_flex, flex_preferred_terminal, flex_days_available, flex_preferred_hours, flex_restrictions, flex_notes, fedex_id_status, fedex_id_number, flex_approved_at, jobs(title, days_schedule, terminal_location), terminals(name, city, state)'
      )
      .eq('id', id)
      .maybeSingle(),
    admin
      .from('application_submissions')
      .select('id, job_title_snapshot, certification_text, typed_signature, signed_at')
      .eq('application_id', id)
      .maybeSingle(),
    admin
      .from('application_files')
      .select('id, file_kind, original_filename, mime_type, byte_size, scan_status, uploaded_at')
      .eq('application_id', id)
      .order('uploaded_at', { ascending: false }),
    admin
      .from('application_notes')
      .select('id, note_body, created_at, author:profiles!application_notes_author_id_fkey(full_name, role)')
      .eq('application_id', id)
      .order('created_at', { ascending: false }),
    admin
      .from('status_history')
      .select('id, from_status, to_status, reason, created_at, actor:profiles!status_history_changed_by_fkey(full_name)')
      .eq('application_id', id)
      .order('created_at', { ascending: false }),
    admin.from('fadv_handoffs').select('*').eq('application_id', id).maybeSingle(),
    admin
      .from('docusign_tracking')
      .select('id, document_type, status, envelope_id, sent_at, completed_at, external_link, notes')
      .eq('application_id', id)
      .order('updated_at', { ascending: false }),
    admin
      .from('profiles')
      .select('id, full_name, role')
      .in('role', ['recruiter', 'admin'])
      .eq('account_status', 'active')
      .order('full_name', { ascending: true }),
    admin
      .from('notification_log')
      .select('id, event_key, status, error_message, created_at')
      .eq('recipient_ref', id)
      .order('created_at', { ascending: false })
      .limit(15),
  ]);

  const queryError = firstQueryErrorMessage(
    [appErr, subErr, fileErr, noteErr, histErr, fadvErr, dsErr, recErr, notifErr],
    'Failed to load application record'
  );
  if (queryError) {
    return <DatabaseQueryErrorAlert title="Unable to load application" message={queryError} />;
  }

  if (!appRow) {
    notFound();
  }

  const jobObj = Array.isArray(appRow.jobs) ? appRow.jobs[0] : appRow.jobs;
  const termObj = Array.isArray(appRow.terminals) ? appRow.terminals[0] : appRow.terminals;

  const application: RecruiterDetailApplication = {
    id: appRow.id,
    reference_number: appRow.reference_number,
    applicant_name: appRow.applicant_name || '',
    preferred_name: appRow.preferred_name || '',
    email: appRow.email || '',
    mobile_phone: appRow.mobile_phone || '',
    city: appRow.city || '',
    state: appRow.state || '',
    zip: appRow.zip || '',
    preferred_contact: appRow.preferred_contact || 'email',
    age_18_confirmed: Boolean(appRow.age_18_confirmed),
    age_21_confirmed:
      typeof appRow.age_21_confirmed === 'boolean' ? appRow.age_21_confirmed : null,
    answers: (appRow.answers ?? {}) as RecruiterDetailApplication['answers'],
    qualification_flags: Array.isArray(appRow.qualification_flags)
      ? (appRow.qualification_flags as QualificationFlag[])
      : [],
    missing_items: Array.isArray(appRow.missing_items)
      ? appRow.missing_items.map((x) => String(x))
      : [],
    has_missing_items: Boolean(appRow.has_missing_items),
    status: appRow.status as ApplicationStatus,
    assigned_recruiter_id: appRow.assigned_recruiter_id,
    submitted_at: appRow.submitted_at,
    created_at: appRow.created_at,
    jobTitle: jobObj?.title
      ? `${jobObj.title} (${jobObj.days_schedule || ''})`
      : 'Unassigned Opening',
    terminalLabel: termObj?.name
      ? `${termObj.name} (${termObj.city}, ${termObj.state})`
      : jobObj?.terminal_location || 'Multi-Terminal / Flex',
    isFlex: Boolean(appRow.is_flex),
    flexPreferredTerminal: appRow.flex_preferred_terminal || null,
    flexDaysAvailable: Array.isArray(appRow.flex_days_available)
      ? appRow.flex_days_available.map(String)
      : [],
    flexPreferredHours: appRow.flex_preferred_hours || null,
    flexRestrictions: appRow.flex_restrictions || null,
    flexNotes: appRow.flex_notes || null,
    fedexIdStatus: appRow.fedex_id_status || null,
    fedexIdNumber: appRow.fedex_id_number || null,
    flexApprovedAt: appRow.flex_approved_at || null,
  };

  const notes: RecruiterNoteRow[] = (noteRows ?? []).map((n) => {
    const author = Array.isArray(n.author) ? n.author[0] : n.author;
    return {
      id: n.id,
      note_body: n.note_body,
      created_at: n.created_at,
      authorName: author?.full_name || 'Staff',
      authorRole: author?.role || 'admin',
    };
  });

  const statusHistory: RecruiterStatusHistoryRow[] = (historyRows ?? []).map((h) => {
    const actor = Array.isArray(h.actor) ? h.actor[0] : h.actor;
    return {
      id: h.id,
      from_status: h.from_status as ApplicationStatus | null,
      to_status: h.to_status as ApplicationStatus,
      reason: h.reason,
      created_at: h.created_at,
      changedByName: actor?.full_name || 'Applicant / System',
    };
  });

  const fadvHandoff: RecruiterFadvHandoff = fadvRow
    ? {
        handoff_status: fadvRow.handoff_status || 'not_started',
        external_case_id: fadvRow.external_case_id,
        invited_at: fadvRow.invited_at,
        completed_at: fadvRow.completed_at ?? null,
        fedex_approval_confirmed_at: fadvRow.fedex_approval_confirmed_at ?? null,
        last_check_at: fadvRow.last_check_at,
        next_check_date: fadvRow.next_check_date,
        checklist: (fadvRow.checklist ?? {}) as Record<string, boolean>,
        notes: fadvRow.notes || '',
      }
    : {
        handoff_status: 'not_started',
        external_case_id: null,
        invited_at: null,
        completed_at: null,
        fedex_approval_confirmed_at: null,
        last_check_at: null,
        next_check_date: null,
        checklist: {},
        notes: '',
      };

  const canDecide = canMakeHiringDecision({
    role: session.role,
    accountStatus: session.accountStatus,
    authorizedManagement: session.authorizedManagement,
    expiresAt: session.expiresAt,
  });

  return (
    <RecruiterDetailWorkspace
      application={application}
      submission={(submissionRow as RecruiterSubmissionSnapshot | null) ?? null}
      files={(fileRows ?? []) as RecruiterFileRow[]}
      notes={notes}
      statusHistory={statusHistory}
      fadvHandoff={fadvHandoff}
      docusignRows={(docusignRows ?? []) as RecruiterDocuSignRow[]}
      recruiters={(recruiterProfiles ?? []) as RecruiterOption[]}
      notifications={(notificationRows ?? []) as RecruiterNotificationRow[]}
      canMakeHiringDecisions={canDecide}
      isStaging={isStaging()}
      smtpConfigured={hasSmtpConfig()}
      backHref="/admin/applications"
      backLabel="Back to Applications"
    />
  );
}
