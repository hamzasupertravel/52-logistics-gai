import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { AdminClient } from '@/lib/admin/user-access';
import { recordAuditEvent } from '@/lib/audit';
import { sendPlatformEmail } from '@/lib/email/mailer';
import { getRequestSiteUrl } from '@/lib/env';
import {
  formatIncidentReference,
  INCIDENT_CATEGORIES,
} from '@/lib/domain/incidents';

const createIncidentSchema = z
  .object({
    discoveredAt: z
      .string()
      .trim()
      .min(1, 'Discovered date/time is required.')
      .refine((val) => !Number.isNaN(Date.parse(val)), 'Enter a valid discovered date and time.'),
    category: z.enum(INCIDENT_CATEGORIES),
    description: z
      .string()
      .trim()
      .min(10, 'Short description must be at least 10 characters.')
      .max(1500, 'Short description must be 1500 characters or less.'),
    containmentAction: z
      .string()
      .trim()
      .max(1000, 'Containment action must be 1000 characters or less.')
      .optional()
      .default(''),
  })
  .strict();

async function insertIncidentRow(
  admin: AdminClient,
  params: {
    reporterId: string;
    discoveredAt: string;
    category: string;
    description: string;
    containmentAction: string;
  }
) {
  return admin
    .from('data_incidents')
    .insert({
      reporter_id: params.reporterId,
      discovered_at: params.discoveredAt,
      affected_category: params.category,
      description: params.description,
      containment_action: params.containmentAction,
      status: 'new',
    })
    .select('id')
    .single();
}

export async function POST(request: NextRequest) {
  // Active signed-in roles except temp_developer
  const guard = await requireApiRole(['driver', 'recruiter', 'content_manager', 'admin'], {
    requireMfa: false,
  });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createIncidentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid incident report payload.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: allowed, error: rateErr } = await admin.rpc('check_rate_limit', {
    p_key: `incident_report:${session.userId}`,
    p_max: 5,
    p_window_seconds: 3600,
  });

  if (rateErr) {
    return NextResponse.json({ error: 'Unable to process incident report right now.' }, { status: 500 });
  }
  if (allowed === false) {
    return NextResponse.json(
      {
        error:
          'Hourly limit reached (5 incident reports per hour). Contact management right away if this is urgent.',
      },
      { status: 429 }
    );
  }

  const discoveredAtIso = new Date(parsed.data.discoveredAt).toISOString();

  const { data: inserted, error: insertErr } = await insertIncidentRow(admin, {
    reporterId: session.userId,
    discoveredAt: discoveredAtIso,
    category: parsed.data.category,
    description: parsed.data.description,
    containmentAction: parsed.data.containmentAction,
  });

  if (insertErr || !inserted) {
    return NextResponse.json(
      { error: insertErr?.message || 'Unable to submit incident report.' },
      { status: 400 }
    );
  }

  const incidentId = String((inserted as Record<string, unknown>).id);
  const storedRef = formatIncidentReference(incidentId);

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'incident_reported',
    entityType: 'data_incidents',
    entityId: incidentId,
    metadata: {
      incidentId,
      category: parsed.data.category,
    },
    ip,
  });

  // Notify active administrators with ONLY the static notice and link (no description)
  const { data: adminRecipients } = await admin
    .from('profiles')
    .select('id, email')
    .eq('role', 'admin')
    .eq('account_status', 'active');

  const adminIncidentsUrl = `${getRequestSiteUrl(request)}/admin/incidents`;
  const emailText = `A new incident report was filed\n\n${adminIncidentsUrl}`;

  for (const recipient of (adminRecipients ?? []) as Array<{ id: string; email: string }>) {
    if (!recipient.email) continue;
    await sendPlatformEmail({
      eventKey: 'incident_reported',
      to: recipient.email,
      recipientRef: incidentId,
      subject: 'A new incident report was filed',
      text: emailText,
    });
  }

  return NextResponse.json(
    {
      ok: true,
      message: 'Your confidential incident report has been submitted to authorized management.',
      referenceNumber: storedRef,
    },
    { status: 201 }
  );
}
