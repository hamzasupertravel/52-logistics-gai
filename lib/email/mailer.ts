import nodemailer from 'nodemailer';
import { hasSmtpConfig, isStaging } from '@/lib/env';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

export interface SendMailInput {
  eventKey: string;
  to: string;
  recipientRef?: string;
  subject: string;
  text: string;
  isStagingTestRecipient?: boolean;
  skipLogInsert?: boolean;
}

export interface SendMailResult {
  ok: boolean;
  status: 'sent' | 'failed' | 'suppressed_staging';
  error?: string;
  logId?: string;
}

export const SMTP_NOT_CONFIGURED_REASON = 'Not sent: SMTP not configured';

export function interpolateTemplate(
  template: string,
  variables: Record<string, string | undefined>
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
    return variables[key] ?? '';
  });
}

export async function renderAndSendTemplateEmail(params: {
  eventKey: string;
  to: string;
  recipientRef?: string;
  fallbackSubject: string;
  fallbackBody: string;
  variables?: Record<string, string | undefined>;
  isStagingTestRecipient?: boolean;
  skipLogInsert?: boolean;
}): Promise<SendMailResult> {
  const admin = createSupabaseAdminClient();
  let subjectTemplate = params.fallbackSubject;
  let bodyTemplate = params.fallbackBody;

  if (admin) {
    const { data: tpl } = await admin
      .from('email_templates')
      .select('subject, body_markdown, is_active')
      .eq('event_key', params.eventKey)
      .maybeSingle();

    if (tpl) {
      if (!tpl.is_active) {
        return {
          ok: false,
          status: 'failed',
          error: `Email template '${params.eventKey}' is inactive.`,
        };
      }
      subjectTemplate = tpl.subject;
      bodyTemplate = tpl.body_markdown;
    }
  }

  const vars = params.variables ?? {};
  return sendPlatformEmail({
    eventKey: params.eventKey,
    to: params.to,
    recipientRef: params.recipientRef,
    subject: interpolateTemplate(subjectTemplate, vars),
    text: interpolateTemplate(bodyTemplate, vars),
    isStagingTestRecipient: params.isStagingTestRecipient,
    skipLogInsert: params.skipLogInsert,
  });
}

export async function sendPlatformEmail(input: SendMailInput): Promise<SendMailResult> {
  const admin = createSupabaseAdminClient();

  if (!hasSmtpConfig()) {
    let logId: string | undefined;
    if (admin && !input.skipLogInsert) {
      const { data } = await admin
        .from('notification_log')
        .insert({
          event_key: input.eventKey,
          recipient_email: input.to,
          recipient_ref: input.recipientRef ?? null,
          subject: input.subject,
          status: 'failed',
          error_message: SMTP_NOT_CONFIGURED_REASON,
          metadata: {
            smtpConfigured: false,
            staging: isStaging(),
          },
        })
        .select('id')
        .maybeSingle();
      logId = data?.id;
    }
    return {
      ok: false,
      status: 'failed',
      error: SMTP_NOT_CONFIGURED_REASON,
      logId,
    };
  }

  // Staging safety guard: test sends must never reach real external applicants/drivers
  if (isStaging() && !input.isStagingTestRecipient && !input.to.endsWith('@52logisticsinc.com')) {
    let logId: string | undefined;
    if (admin && !input.skipLogInsert) {
      const { data } = await admin
        .from('notification_log')
        .insert({
          event_key: input.eventKey,
          recipient_email: input.to,
          recipient_ref: input.recipientRef ?? null,
          subject: input.subject,
          status: 'suppressed_staging',
          error_message: 'Suppressed in staging to protect external recipients.',
          metadata: { staging: true },
        })
        .select('id')
        .maybeSingle();
      logId = data?.id;
    }
    return {
      ok: false,
      status: 'suppressed_staging',
      error: 'Email delivery to external recipients is suppressed in staging mode.',
      logId,
    };
  }

  try {
    const port = Number(process.env.SMTP_PORT || 587);
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    await transporter.sendMail({
      from: process.env.SMTP_FROM,
      to: input.to,
      subject: input.subject,
      text: input.text,
    });

    let logId: string | undefined;
    if (admin && !input.skipLogInsert) {
      const { data } = await admin
        .from('notification_log')
        .insert({
          event_key: input.eventKey,
          recipient_email: input.to,
          recipient_ref: input.recipientRef ?? null,
          subject: input.subject,
          status: 'sent',
          sent_at: new Date().toISOString(),
        })
        .select('id')
        .maybeSingle();
      logId = data?.id;
    }

    return { ok: true, status: 'sent', logId };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown SMTP transport error';
    let logId: string | undefined;
    if (admin && !input.skipLogInsert) {
      const { data } = await admin
        .from('notification_log')
        .insert({
          event_key: input.eventKey,
          recipient_email: input.to,
          recipient_ref: input.recipientRef ?? null,
          subject: input.subject,
          status: 'failed',
          error_message: message,
        })
        .select('id')
        .maybeSingle();
      logId = data?.id;
    }
    return { ok: false, status: 'failed', error: message, logId };
  }
}

export async function retryNotificationLogEntry(logId: string): Promise<SendMailResult> {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return { ok: false, status: 'failed', error: 'Supabase admin client unavailable.' };
  }

  const { data: entry } = await admin
    .from('notification_log')
    .select('id, event_key, recipient_email, recipient_ref, subject, retry_count')
    .eq('id', logId)
    .maybeSingle();

  if (!entry) {
    return { ok: false, status: 'failed', error: 'Notification log entry not found.' };
  }

  if (!hasSmtpConfig()) {
    await admin
      .from('notification_log')
      .update({
        status: 'failed',
        error_message: SMTP_NOT_CONFIGURED_REASON,
        retry_count: Number(entry.retry_count || 0) + 1,
      })
      .eq('id', entry.id);

    return { ok: false, status: 'failed', error: SMTP_NOT_CONFIGURED_REASON, logId: entry.id };
  }

  // Note: full message body is intentionally NOT stored in notification_log when sensitive links exist;
  // retries re-render template safely without leaking tokens.
  const result = await renderAndSendTemplateEmail({
    eventKey: entry.event_key,
    to: entry.recipient_email,
    recipientRef: entry.recipient_ref ?? undefined,
    fallbackSubject: entry.subject,
    fallbackBody: `${entry.subject}\n\nPlease sign in at ${process.env.NEXT_PUBLIC_SITE_URL || ''}/auth for details.`,
    skipLogInsert: true,
  });

  await admin
    .from('notification_log')
    .update({
      status: result.ok ? 'sent' : result.status,
      error_message: result.error ?? null,
      retry_count: Number(entry.retry_count || 0) + 1,
      sent_at: result.ok ? new Date().toISOString() : null,
    })
    .eq('id', entry.id);

  return { ...result, logId: entry.id };
}
