import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { getAdminDocumentRequirementsList } from '@/lib/compliance/documents-server';

const createRequirementSchema = z
  .object({
    documentTypeId: z.string().uuid('Invalid document type ID.').optional(),
    documentTypeKey: z
      .string()
      .trim()
      .regex(/^[a-z0-9_]{2,40}$/, 'Invalid document type key.')
      .optional(),
    scope: z.enum(['all', 'terminal', 'flex', 'driver']),
    terminalId: z.string().uuid('Invalid terminal ID.').optional().nullable(),
    driverId: z.string().uuid('Invalid driver ID.').optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (!val.documentTypeId && !val.documentTypeKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['documentTypeId'],
        message: 'Select a document type.',
      });
    }
    if (val.scope === 'terminal' && !val.terminalId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['terminalId'],
        message: 'Select a terminal for a terminal-scoped requirement.',
      });
    }
    if (val.scope === 'driver' && !val.driverId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['driverId'],
        message: 'Select a driver for an individual requirement.',
      });
    }
    if (val.scope !== 'terminal' && val.terminalId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['terminalId'],
        message: 'Terminal can only be set when scope is terminal.',
      });
    }
    if (val.scope !== 'driver' && val.driverId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['driverId'],
        message: 'Driver can only be set when scope is driver.',
      });
    }
  });

export async function GET(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Document service unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const includeInactive = request.nextUrl.searchParams.get('includeInactive') === '1';
  const requirements = await getAdminDocumentRequirementsList(admin, { includeInactive });

  return NextResponse.json(
    { ok: true, requirements },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!session.authorizedManagement || session.accountStatus !== 'active') {
    return NextResponse.json(
      {
        error:
          'Only active administrators marked as authorized management can assign document requirements.',
      },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const parsed = createRequirementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid requirement assignment.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Document service unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const d = parsed.data;
  const typeQuery = d.documentTypeId
    ? admin.from('document_types').select('id, key, name, active').eq('id', d.documentTypeId).maybeSingle()
    : admin.from('document_types').select('id, key, name, active').eq('key', d.documentTypeKey!).maybeSingle();

  const { data: docType } = await typeQuery;
  if (!docType) {
    return NextResponse.json(
      { error: 'Document type not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  if (!docType.active) {
    return NextResponse.json(
      { error: 'Hidden document types cannot be assigned. Activate the document type first.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const terminalId = d.scope === 'terminal' ? d.terminalId! : null;
  const driverId = d.scope === 'driver' ? d.driverId! : null;

  if (terminalId) {
    const { data: term } = await admin
      .from('terminals')
      .select('id, code, name')
      .eq('id', terminalId)
      .maybeSingle();
    if (!term) {
      return NextResponse.json(
        { error: 'Selected terminal was not found.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  }

  if (driverId) {
    const { data: drv } = await admin
      .from('drivers')
      .select('id')
      .eq('id', driverId)
      .maybeSingle();
    if (!drv) {
      return NextResponse.json(
        { error: 'Selected driver was not found.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  }

  // Reuse an existing matching row (since removals set active=false rather than deleting)
  let matchQuery = admin
    .from('document_requirements')
    .select('id, document_type_id, scope, terminal_id, driver_id, active')
    .eq('document_type_id', docType.id)
    .eq('scope', d.scope);

  matchQuery = terminalId
    ? matchQuery.eq('terminal_id', terminalId)
    : matchQuery.is('terminal_id', null);
  matchQuery = driverId
    ? matchQuery.eq('driver_id', driverId)
    : matchQuery.is('driver_id', null);

  const { data: existing } = await matchQuery.maybeSingle();

  let saved: {
    id: string;
    document_type_id: string;
    scope: string;
    terminal_id: string | null;
    driver_id: string | null;
    active: boolean;
  } | null = null;

  if (existing) {
    if (existing.active) {
      return NextResponse.json(
        {
          ok: true,
          alreadyAssigned: true,
          requirement: {
            id: existing.id,
            documentTypeId: existing.document_type_id,
            documentTypeKey: docType.key,
            scope: existing.scope,
            terminalId: existing.terminal_id,
            driverId: existing.driver_id,
            active: true,
          },
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const { data: reactivated, error: reactErr } = await admin
      .from('document_requirements')
      .update({ active: true })
      .eq('id', existing.id)
      .select('id, document_type_id, scope, terminal_id, driver_id, active')
      .single();

    if (reactErr || !reactivated) {
      return NextResponse.json(
        { error: reactErr?.message || 'Unable to assign requirement.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    saved = reactivated;
  } else {
    const { data: inserted, error: insertErr } = await admin
      .from('document_requirements')
      .insert({
        document_type_id: docType.id,
        scope: d.scope,
        terminal_id: terminalId,
        driver_id: driverId,
        active: true,
        created_by: session.userId,
      })
      .select('id, document_type_id, scope, terminal_id, driver_id, active')
      .single();

    if (insertErr || !inserted) {
      return NextResponse.json(
        { error: insertErr?.message || 'Unable to assign requirement.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    saved = inserted;
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'document_requirement_assigned',
    entityType: 'document_requirements',
    entityId: saved.id,
    metadata: {
      requirementId: saved.id,
      documentTypeKey: docType.key,
      scope: saved.scope,
      terminalId: saved.terminal_id,
      driverId: saved.driver_id,
      reactivated: Boolean(existing),
    },
    ip,
  });

  return NextResponse.json(
    {
      ok: true,
      reactivated: Boolean(existing),
      requirement: {
        id: saved.id,
        documentTypeId: saved.document_type_id,
        documentTypeKey: docType.key,
        scope: saved.scope,
        terminalId: saved.terminal_id,
        driverId: saved.driver_id,
        active: Boolean(saved.active),
      },
    },
    { status: existing ? 200 : 201, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function DELETE(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!session.authorizedManagement || session.accountStatus !== 'active') {
    return NextResponse.json(
      {
        error:
          'Only active administrators marked as authorized management can remove document requirements.',
      },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let requirementId = (request.nextUrl.searchParams.get('id') || '').trim();
  if (!requirementId) {
    try {
      const body = (await request.json()) as { id?: string };
      if (typeof body?.id === 'string') {
        requirementId = body.id.trim();
      }
    } catch {
      // handled below
    }
  }

  if (!z.string().uuid().safeParse(requirementId).success) {
    return NextResponse.json(
      { error: 'Valid requirement ID is required.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Document service unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: existing } = await admin
    .from('document_requirements')
    .select('id, document_type_id, scope, terminal_id, driver_id, active, document_types(key)')
    .eq('id', requirementId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json(
      { error: 'Document requirement not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { error: updateErr } = await admin
    .from('document_requirements')
    .update({ active: false })
    .eq('id', existing.id);

  if (updateErr) {
    return NextResponse.json(
      { error: updateErr.message || 'Unable to remove requirement.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const docTypeRel = existing.document_types as unknown as
    | { key?: string }
    | Array<{ key?: string }>
    | null;
  const docTypeKey =
    (Array.isArray(docTypeRel) ? docTypeRel[0]?.key : docTypeRel?.key) || 'unknown';

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'document_requirement_removed',
    entityType: 'document_requirements',
    entityId: existing.id,
    metadata: {
      requirementId: existing.id,
      documentTypeKey: docTypeKey,
      scope: existing.scope,
      terminalId: existing.terminal_id,
      driverId: existing.driver_id,
    },
    ip,
  });

  return NextResponse.json(
    {
      ok: true,
      id: existing.id,
      active: false,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
