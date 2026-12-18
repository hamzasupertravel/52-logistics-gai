import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { DOCUMENT_CATEGORIES } from '@/lib/compliance/documents';
import { getAdminDocumentTypesList } from '@/lib/compliance/documents-server';

const createTypeSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(
      /^[a-z0-9_]{2,40}$/,
      'Key must be 2–40 lowercase letters, numbers, or underscores.'
    ),
  name: z
    .string()
    .trim()
    .min(2, 'Name must be between 2 and 80 characters.')
    .max(80, 'Name must be between 2 and 80 characters.'),
  category: z.enum(DOCUMENT_CATEGORIES).default('other'),
  description: z
    .string()
    .trim()
    .max(400, 'Description must be 400 characters or fewer.')
    .optional()
    .default(''),
  requiresIssueDate: z.boolean().optional().default(false),
  requiresExpiry: z.boolean().optional().default(false),
  mandatoryQualification: z.boolean().optional().default(false),
  active: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).max(9999).optional().default(100),
});

const updateTypeSchema = z.object({
  id: z.string().uuid('Invalid document type ID.'),
  key: z.string().trim().optional(),
  name: z
    .string()
    .trim()
    .min(2, 'Name must be between 2 and 80 characters.')
    .max(80, 'Name must be between 2 and 80 characters.')
    .optional(),
  category: z.enum(DOCUMENT_CATEGORIES).optional(),
  description: z
    .string()
    .trim()
    .max(400, 'Description must be 400 characters or fewer.')
    .optional(),
  requiresIssueDate: z.boolean().optional(),
  requiresExpiry: z.boolean().optional(),
  mandatoryQualification: z.boolean().optional(),
  active: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  deactivateRequirements: z.boolean().optional().default(false),
});

export async function GET() {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Document service unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const documentTypes = await getAdminDocumentTypesList(admin);
  return NextResponse.json(
    { ok: true, documentTypes },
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
          'Only active administrators marked as authorized management can create document types.',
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

  const parsed = createTypeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid document type payload.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const d = parsed.data;
  if (d.mandatoryQualification && !d.requiresExpiry) {
    return NextResponse.json(
      {
        error:
          'Documents marked "Expired means restricted" must also require an expiration date.',
      },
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

  const { data: created, error } = await admin
    .from('document_types')
    .insert({
      key: d.key,
      name: d.name,
      category: d.category,
      description: d.description,
      requires_issue_date: d.requiresIssueDate,
      requires_expiry: d.requiresExpiry,
      mandatory_qualification: d.mandatoryQualification,
      active: d.active,
      sort_order: d.sortOrder,
      created_by: session.userId,
    })
    .select(
      'id, key, name, category, description, requires_issue_date, requires_expiry, mandatory_qualification, active, sort_order'
    )
    .single();

  if (error || !created) {
    const code = (error as { code?: string } | null)?.code;
    const msg = error?.message || '';
    if (code === '23505' || /duplicate key|unique constraint/i.test(msg)) {
      return NextResponse.json(
        { error: `A document type with key "${d.key}" already exists.` },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    if (/mandatory_qualification/i.test(msg) || /requires_expiry/i.test(msg)) {
      return NextResponse.json(
        {
          error:
            'Documents marked "Expired means restricted" must also require an expiration date.',
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.json(
      { error: msg || 'Unable to create document type.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'document_type_created',
    entityType: 'document_types',
    entityId: created.id,
    metadata: {
      documentTypeKey: created.key,
      category: created.category,
      requiresIssueDate: Boolean(created.requires_issue_date),
      requiresExpiry: Boolean(created.requires_expiry),
      mandatoryQualification: Boolean(created.mandatory_qualification),
      active: Boolean(created.active),
    },
    ip,
  });

  return NextResponse.json(
    {
      ok: true,
      documentType: {
        id: created.id,
        key: created.key,
        name: created.name,
        category: created.category,
        description: created.description,
        requiresIssueDate: Boolean(created.requires_issue_date),
        requiresExpiry: Boolean(created.requires_expiry),
        mandatoryQualification: Boolean(created.mandatory_qualification),
        active: Boolean(created.active),
        sortOrder: Number(created.sort_order ?? 100),
        activeRequirementCount: 0,
      },
    },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function PATCH(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!session.authorizedManagement || session.accountStatus !== 'active') {
    return NextResponse.json(
      {
        error:
          'Only active administrators marked as authorized management can update document types.',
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

  const parsed = updateTypeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid document type update payload.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const d = parsed.data;
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Document service unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: existing } = await admin
    .from('document_types')
    .select(
      'id, key, name, category, description, requires_issue_date, requires_expiry, mandatory_qualification, active, sort_order'
    )
    .eq('id', d.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json(
      { error: 'Document type not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (d.key !== undefined && d.key !== existing.key) {
    return NextResponse.json(
      { error: 'Document type key cannot be changed after creation.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const nextRequiresIssueDate =
    d.requiresIssueDate !== undefined ? d.requiresIssueDate : Boolean(existing.requires_issue_date);
  const nextRequiresExpiry =
    d.requiresExpiry !== undefined ? d.requiresExpiry : Boolean(existing.requires_expiry);
  const nextMandatoryQualification =
    d.mandatoryQualification !== undefined
      ? d.mandatoryQualification
      : Boolean(existing.mandatory_qualification);
  const nextActive = d.active !== undefined ? d.active : Boolean(existing.active);

  if (nextMandatoryQualification && !nextRequiresExpiry) {
    return NextResponse.json(
      {
        error:
          'Documents marked "Expired means restricted" must also require an expiration date.',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let deactivatedRequirementsCount = 0;

  if (!nextActive && existing.active) {
    const { data: activeReqs } = await admin
      .from('document_requirements')
      .select('id')
      .eq('document_type_id', existing.id)
      .eq('active', true);

    const activeCount = (activeReqs ?? []).length;
    if (activeCount > 0) {
      if (!d.deactivateRequirements) {
        return NextResponse.json(
          {
            error: `This document type cannot be hidden while it has ${activeCount} active requirement${activeCount === 1 ? '' : 's'}. Remove those requirements first or choose to deactivate them together.`,
            activeRequirementCount: activeCount,
          },
          { status: 409, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const { error: reqUpdateErr } = await admin
        .from('document_requirements')
        .update({ active: false })
        .eq('document_type_id', existing.id)
        .eq('active', true);

      if (reqUpdateErr) {
        return NextResponse.json(
          { error: 'Unable to deactivate active requirements for this document type.' },
          { status: 500, headers: { 'Cache-Control': 'no-store' } }
        );
      }
      deactivatedRequirementsCount = activeCount;
    }
  }

  const { data: updated, error: updateErr } = await admin
    .from('document_types')
    .update({
      name: d.name !== undefined ? d.name : existing.name,
      category: d.category !== undefined ? d.category : existing.category,
      description: d.description !== undefined ? d.description : existing.description,
      requires_issue_date: nextRequiresIssueDate,
      requires_expiry: nextRequiresExpiry,
      mandatory_qualification: nextMandatoryQualification,
      active: nextActive,
      sort_order: d.sortOrder !== undefined ? d.sortOrder : existing.sort_order,
    })
    .eq('id', existing.id)
    .select(
      'id, key, name, category, description, requires_issue_date, requires_expiry, mandatory_qualification, active, sort_order'
    )
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message || 'Unable to update document type.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'document_type_updated',
    entityType: 'document_types',
    entityId: updated.id,
    metadata: {
      documentTypeKey: updated.key,
      active: Boolean(updated.active),
      requiresIssueDate: Boolean(updated.requires_issue_date),
      requiresExpiry: Boolean(updated.requires_expiry),
      mandatoryQualification: Boolean(updated.mandatory_qualification),
      deactivatedRequirementsCount,
    },
    ip,
  });

  const { data: remainingReqs } = await admin
    .from('document_requirements')
    .select('id')
    .eq('document_type_id', updated.id)
    .eq('active', true);

  return NextResponse.json(
    {
      ok: true,
      deactivatedRequirementsCount,
      documentType: {
        id: updated.id,
        key: updated.key,
        name: updated.name,
        category: updated.category,
        description: updated.description,
        requiresIssueDate: Boolean(updated.requires_issue_date),
        requiresExpiry: Boolean(updated.requires_expiry),
        mandatoryQualification: Boolean(updated.mandatory_qualification),
        active: Boolean(updated.active),
        sortOrder: Number(updated.sort_order ?? 100),
        activeRequirementCount: (remainingReqs ?? []).length,
      },
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
