import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isSafeExternalUrl } from '@/lib/domain/rules';
import { recordAuditEvent } from '@/lib/audit';

const DOCUSIGN_STATUSES = ['not_sent', 'sent', 'completed', 'voided', 'declined'] as const;

const createDocuSignSchema = z.object({
  documentType: z.string().trim().min(2, 'Enter the packet or document title.').max(140),
  status: z.enum(DOCUSIGN_STATUSES).default('sent'),
  envelopeId: z.string().trim().max(120).nullable().optional(),
  sentAt: z.string().trim().max(40).nullable().optional(),
  completedAt: z.string().trim().max(40).nullable().optional(),
  externalLink: z.string().trim().max(400).nullable().optional(),
  notes: z.string().trim().max(1000).default(''),
});

const patchDocuSignSchema = createDocuSignSchema.partial().extend({
  trackingId: z.string().uuid(),
});

function normalizeDateIso(raw?: string | null): string | null {
  if (!raw) return null;
  const dt = new Date(raw);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['recruiter', 'admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createDocuSignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid DocuSign tracking entry.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  if (d.externalLink && !isSafeExternalUrl(d.externalLink)) {
    return NextResponse.json(
      { error: 'External DocuSign link must start with https://' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database admin client unavailable.' }, { status: 503 });
  }

  const { data: created, error } = await admin
    .from('docusign_tracking')
    .insert({
      application_id: id,
      document_type: d.documentType,
      status: d.status,
      sender_id: session.userId,
      envelope_id: d.envelopeId || null,
      sent_at: normalizeDateIso(d.sentAt) || (d.status === 'sent' ? new Date().toISOString() : null),
      completed_at: normalizeDateIso(d.completedAt),
      external_link: d.externalLink || null,
      notes: d.notes,
    })
    .select('*')
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: error?.message || 'Unable to save DocuSign tracking record.' },
      { status: 500 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'recruiter_created_docusign_tracking',
    entityType: 'docusign_tracking',
    entityId: created.id,
    metadata: {
      applicationId: id,
      documentType: d.documentType,
      status: d.status,
    },
    ip,
  });

  return NextResponse.json({ ok: true, record: created });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['recruiter', 'admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = patchDocuSignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid DocuSign update payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  if (d.externalLink && !isSafeExternalUrl(d.externalLink)) {
    return NextResponse.json(
      { error: 'External DocuSign link must start with https://' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database admin client unavailable.' }, { status: 503 });
  }

  const patch: Record<string, unknown> = {};
  if (d.status !== undefined) patch.status = d.status;
  if (d.documentType !== undefined) patch.document_type = d.documentType;
  if (d.envelopeId !== undefined) patch.envelope_id = d.envelopeId || null;
  if (d.externalLink !== undefined) patch.external_link = d.externalLink || null;
  if (d.notes !== undefined) patch.notes = d.notes;
  if (d.sentAt !== undefined) patch.sent_at = normalizeDateIso(d.sentAt);
  if (d.completedAt !== undefined) patch.completed_at = normalizeDateIso(d.completedAt);
  if (d.status === 'completed' && d.completedAt === undefined) {
    patch.completed_at = new Date().toISOString();
  }

  const { data: updated, error } = await admin
    .from('docusign_tracking')
    .update(patch)
    .eq('id', d.trackingId)
    .eq('application_id', id)
    .select('*')
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || 'DocuSign tracking entry not found.' },
      { status: error ? 500 : 404 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'recruiter_updated_docusign_tracking',
    entityType: 'docusign_tracking',
    entityId: updated.id,
    metadata: {
      applicationId: id,
      status: updated.status,
    },
    ip,
  });

  return NextResponse.json({ ok: true, record: updated });
}
