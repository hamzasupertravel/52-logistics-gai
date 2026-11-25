import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { retryNotificationLogEntry, SMTP_NOT_CONFIGURED_REASON } from '@/lib/email/mailer';
import { recordAuditEvent } from '@/lib/audit';

const retrySchema = z.object({
  logId: z.string().uuid('Invalid notification log ID.'),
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

  const parsed = retrySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid notification log ID.' },
      { status: 400 }
    );
  }

  const result = await retryNotificationLogEntry(parsed.data.logId);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'notification_retry_attempted',
    entityType: 'notification_log',
    entityId: parsed.data.logId,
    metadata: {
      ok: result.ok,
      status: result.status,
      error: result.error ?? null,
    },
    ip,
  });

  return NextResponse.json({
    ok: result.ok,
    status: result.status,
    error: result.error ?? (result.ok ? undefined : SMTP_NOT_CONFIGURED_REASON),
  });
}
