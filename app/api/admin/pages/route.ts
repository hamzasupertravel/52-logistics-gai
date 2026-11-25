import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { adminPageUpdateSchema, findForbiddenLocationField } from '@/lib/admin/validation';

export async function PATCH(request: NextRequest) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = adminPageUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid page update payload.' },
      { status: 400 }
    );
  }

  const forbidden = findForbiddenLocationField({
    title: parsed.data.title,
    metaDescription: parsed.data.metaDescription,
    ...Object.fromEntries(
      (parsed.data.blocks ?? []).map((b) => [`block:${b.blockKey}`, `${b.title} ${b.body}`])
    ),
  });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  // Only Admin may mark legal pages as approved and clear legal_draft_notice
  const legalSlugs = new Set(['privacy', 'applicant-notice', 'terms', 'accessibility']);
  if (
    legalSlugs.has(parsed.data.slug) &&
    (parsed.data.approvalState === 'approved' || !parsed.data.legalDraftNotice) &&
    session.role !== 'admin'
  ) {
    return NextResponse.json(
      { error: 'Only an Administrator may approve legal pages or clear legal draft notices.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: updatedPage, error: pageError } = await admin
    .from('pages')
    .upsert(
      {
        slug: parsed.data.slug,
        title: parsed.data.title,
        meta_description: parsed.data.metaDescription,
        approval_state: parsed.data.approvalState,
        legal_draft_notice: parsed.data.legalDraftNotice,
        updated_by: session.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'slug' }
    )
    .select('slug, title, meta_description, approval_state, legal_draft_notice, updated_at')
    .single();

  if (pageError || !updatedPage) {
    return NextResponse.json(
      { error: pageError?.message || 'Unable to save page changes.' },
      { status: 500 }
    );
  }

  if (parsed.data.blocks && parsed.data.blocks.length > 0) {
    const { data: existingBlocks } = await admin
      .from('content_blocks')
      .select('block_key, version')
      .eq('page_slug', parsed.data.slug);

    const versionMap = new Map<string, number>();
    for (const row of existingBlocks ?? []) {
      versionMap.set(row.block_key, Number(row.version || 1));
    }

    for (const block of parsed.data.blocks) {
      const nextVersion = (versionMap.get(block.blockKey) ?? 0) + 1;
      const { error: blockErr } = await admin.from('content_blocks').upsert(
        {
          page_slug: parsed.data.slug,
          block_key: block.blockKey,
          title: block.title,
          body: block.body,
          approval_state: block.approvalState,
          sort_order: block.sortOrder,
          version: nextVersion,
          updated_by: session.userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'page_slug,block_key' }
      );
      if (blockErr) {
        return NextResponse.json({ error: blockErr.message }, { status: 500 });
      }
    }
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_page_updated',
    entityType: 'pages',
    entityId: parsed.data.slug,
    metadata: {
      approvalState: parsed.data.approvalState,
      legalDraftNotice: parsed.data.legalDraftNotice,
      blocksUpdated: parsed.data.blocks?.length ?? 0,
    },
    ip,
  });

  return NextResponse.json({ ok: true, page: updatedPage });
}
