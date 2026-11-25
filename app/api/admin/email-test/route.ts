import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { sendPlatformEmail, SMTP_NOT_CONFIGURED_REASON } from '@/lib/email/mailer';
import { recordAuditEvent } from '@/lib/audit';
import { isStaging } from '@/lib/env';

const testSchema = z.object({
  to: z.string().trim().email('Enter a valid recipient email address for the SMTP test.'),
});

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = testSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid recipient email.' },
      { status: 400 }
    );
  }

  const result = await sendPlatformEmail({
    eventKey: 'smtp_verification_test',
    to: parsed.data.to.toLowerCase(),
    recipientRef: session.userId,
    subject: '52 Logistics, Inc. SMTP Verification Test',
    text: `This is an authenticated SMTP verification test sent from the 52 Logistics Admin Console (${
      isStaging() ? 'staging' : 'production'
    } environment).`,
    isStagingTestRecipient: true,
  });

  const admin = createSupabaseAdminClient();
  if (result.ok && admin) {
    await admin.from('settings').upsert(
      {
        key: 'smtp_delivery_verified',
        value: {
          test_email_delivered: true,
          last_verified_at: new Date().toISOString(),
          last_verified_recipient: parsed.data.to.toLowerCase(),
        },
        description:
          'Production Launch Checklist gate: blocks launch until at least one live SMTP test email succeeds.',
        requires_owner_approval: false,
        verified: true,
        updated_by: session.userId,
      },
      { onConflict: 'key' }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_smtp_test_send',
    entityType: 'settings',
    entityId: 'smtp_delivery_verified',
    metadata: {
      ok: result.ok,
      status: result.status,
      recipientEmail: parsed.data.to.toLowerCase(),
      error: result.error ?? null,
    },
    ip,
  });

  return NextResponse.json({
    ok: result.ok,
    emailDelivered: result.ok,
    status: result.status,
    message: result.ok
      ? `Test email delivered to ${parsed.data.to.toLowerCase()}. Production email launch gate is now verified.`
      : result.error || SMTP_NOT_CONFIGURED_REASON,
  });
}
