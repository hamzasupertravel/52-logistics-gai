import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { adminSafetyResourceSchema, findForbiddenLocationField } from '@/lib/admin/validation';
import { validateTerminalIdsExist } from '@/lib/admin/terminals';

async function saveSafety(request: NextRequest, isCreate: boolean) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = adminSafetyResourceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid safety topic payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const forbidden = findForbiddenLocationField({
    topic: d.topic,
    sourceName: d.sourceName,
    summaryMarkdown: d.summaryMarkdown,
    fullTextMarkdown: d.fullTextMarkdown,
    transcriptMarkdown: d.transcriptMarkdown,
    acknowledgementStatement: d.acknowledgementStatement,
  });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  if (d.status === 'approved' && session.role !== 'admin') {
    return NextResponse.json(
      { error: 'Only an Administrator may approve Safety Center topics for live driver acknowledgement.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const termCheck = await validateTerminalIdsExist(admin, d.terminalIds);
  if (!termCheck.ok) {
    return NextResponse.json({ error: termCheck.error }, { status: 400 });
  }

  const payload = {
    slug: d.slug,
    topic: d.topic,
    source_name: d.sourceName,
    source_url: d.sourceUrl ?? null,
    owner_name: d.ownerName,
    summary_markdown: d.summaryMarkdown,
    full_text_markdown: d.fullTextMarkdown,
    media_url: d.mediaUrl ?? null,
    transcript_markdown: d.transcriptMarkdown,
    version_label: d.versionLabel,
    review_date: d.reviewDate || null,
    effective_date: d.effectiveDate || null,
    audience: d.audience,
    status: d.status,
    is_restricted: d.isRestricted,
    requires_acknowledgement: d.requiresAcknowledgement,
    acknowledgement_statement: d.acknowledgementStatement,
    sort_order: d.sortOrder,
    terminal_ids: termCheck.terminalIds,
  };

  const query =
    !isCreate && d.id
      ? admin.from('safety_resources').update(payload).eq('id', d.id).select('*').single()
      : admin.from('safety_resources').upsert(payload, { onConflict: 'slug' }).select('*').single();

  const { data: saved, error } = await query;
  if (error || !saved) {
    return NextResponse.json({ error: error?.message || 'Unable to save safety topic.' }, { status: 500 });
  }

  if (d.quizQuestions && d.quizQuestions.length > 0) {
    const { data: existingQuiz } = await admin
      .from('quizzes')
      .select('id')
      .eq('safety_resource_id', saved.id)
      .maybeSingle();

    if (existingQuiz) {
      await admin
        .from('quizzes')
        .update({ title: d.quizTitle || 'Safety Knowledge Check', questions: d.quizQuestions })
        .eq('id', existingQuiz.id);
    } else {
      await admin.from('quizzes').insert({
        safety_resource_id: saved.id,
        title: d.quizTitle || 'Safety Knowledge Check',
        passing_score: 80,
        questions: d.quizQuestions,
      });
    }
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: isCreate ? 'admin_safety_topic_created' : 'admin_safety_topic_updated',
    entityType: 'safety_resources',
    entityId: saved.id,
    metadata: {
      slug: saved.slug,
      status: saved.status,
      isRestricted: saved.is_restricted,
      terminalIds: termCheck.terminalIds,
    },
    ip,
  });

  return NextResponse.json({ ok: true, topic: saved });
}

export async function POST(request: NextRequest) {
  return saveSafety(request, true);
}

export async function PATCH(request: NextRequest) {
  return saveSafety(request, false);
}
