import Link from 'next/link';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hasSmtpConfig, isStaging } from '@/lib/env';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';
import {
  EmailTemplatesClient,
  type EmailTemplateRow,
  type NotificationLogRow,
} from '@/components/admin/EmailTemplatesClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

export default async function AdminEmailTemplatesPage() {
  const session = await requireRole(['admin', 'content_manager'], { requireMfa: true });
  const admin = createSupabaseAdminClient();

  let templates: EmailTemplateRow[] = [];
  let logs: NotificationLogRow[] = [];
  let testEmailVerified = false;
  let lastVerifiedAt: string | null = null;
  let lastVerifiedRecipient: string | null = null;
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const [
      { data: tplRows, error: tplErr },
      { data: logRows, error: logErr },
      { data: smtpSetting, error: smtpErr },
    ] = await Promise.all([
      admin
        .from('email_templates')
        .select('event_key, subject, body_markdown, is_active, owner_approved, updated_at')
        .order('event_key', { ascending: true }),
      session.role === 'admin'
        ? admin
            .from('notification_log')
            .select(
              'id, event_key, recipient_email, recipient_ref, subject, status, error_message, retry_count, sent_at, created_at'
            )
            .order('created_at', { ascending: false })
            .limit(50)
        : Promise.resolve({ data: [], error: null }),
      admin
        .from('settings')
        .select('value, verified')
        .eq('key', 'smtp_delivery_verified')
        .maybeSingle(),
    ]);

    queryError = firstQueryErrorMessage(
      [tplErr, logErr, smtpErr],
      'Failed to load email templates and notification log'
    );

    if (!queryError) {
      templates = (tplRows as EmailTemplateRow[] | null) ?? [];
      logs = (logRows as NotificationLogRow[] | null) ?? [];

      const val = (smtpSetting?.value ?? {}) as {
        test_email_delivered?: boolean;
        last_verified_at?: string | null;
        last_verified_recipient?: string | null;
      };
      testEmailVerified = Boolean(smtpSetting?.verified && val.test_email_delivered);
      lastVerifiedAt = val.last_verified_at ?? null;
      lastVerifiedRecipient = val.last_verified_recipient ?? null;
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DDD9CF] pb-4">
        <div>
          <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
            Email Templates &amp; Notification Log
          </h1>
          <p className="mt-1 text-sm text-[#5C586E]">
            Authenticated SMTP service (secure TLS on port 465), all 10 SRS templates, and
            notification retry queue.
          </p>
        </div>
        <Link
          href="/admin/launch-checklist"
          className="text-xs font-semibold uppercase tracking-wider text-[#200C78] hover:underline"
        >
          View Launch Checklist &rarr;
        </Link>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load email templates"
          message={queryError}
        />
      ) : (
        <EmailTemplatesClient
          smtpConfigured={hasSmtpConfig()}
          environment={isStaging() ? 'staging' : 'production'}
          testEmailVerified={testEmailVerified}
          lastVerifiedAt={lastVerifiedAt}
          lastVerifiedRecipient={lastVerifiedRecipient}
          catalog={EMAIL_TEMPLATE_CATALOG}
          initialTemplates={templates}
          initialLogs={logs}
          canEditTemplates={session.role === 'admin'}
        />
      )}
    </div>
  );
}
