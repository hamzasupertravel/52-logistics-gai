import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';

const assignSchema = z.object({
  assignedRecruiterId: z.string().uuid().nullable(),
});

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

  const parsed = assignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid recruiter assignment.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database admin client unavailable.' }, { status: 503 });
  }

  let assigneeName: string | null = null;
  if (parsed.data.assignedRecruiterId) {
    const { data: assignee } = await admin
      .from('profiles')
      .select('id, full_name, role, account_status')
      .eq('id', parsed.data.assignedRecruiterId)
      .maybeSingle();

    if (
      !assignee ||
      assignee.account_status !== 'active' ||
      (assignee.role !== 'recruiter' && assignee.role !== 'admin')
    ) {
      return NextResponse.json(
        { error: 'Assigned user must be an active Recruiter or Administrator.' },
        { status: 400 }
      );
    }
    assigneeName = assignee.full_name;
  }

  const { data: updated, error } = await admin
    .from('applications')
    .update({ assigned_recruiter_id: parsed.data.assignedRecruiterId })
    .eq('id', id)
    .select('id, reference_number, assigned_recruiter_id')
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || 'Application not found.' },
      { status: error ? 500 : 404 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'recruiter_assigned_application',
    entityType: 'applications',
    entityId: id,
    metadata: {
      referenceNumber: updated.reference_number,
      assignedRecruiterId: parsed.data.assignedRecruiterId,
      assigneeName,
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    assignedRecruiterId: updated.assigned_recruiter_id,
    assigneeName,
  });
}
