import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError, type AdminClient } from '@/lib/admin/user-access';
import { recordAuditEvent } from '@/lib/audit';
import {
  LESSONS_LEARNED_STATUSES,
  mapLessonLearnedRow,
} from '@/lib/domain/incidents';

const createLessonSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters.').max(200),
  category: z.string().trim().min(1, 'Category is required.').max(60),
  whatHappened: z
    .string()
    .trim()
    .min(5, 'Describe what happened (at least 5 characters).')
    .max(3000),
  whatChanged: z
    .string()
    .trim()
    .min(5, 'Describe what changed (at least 5 characters).')
    .max(3000),
  ownerId: z.string().uuid().nullable().optional(),
  status: z.enum(LESSONS_LEARNED_STATUSES).optional().default('open'),
  incidentId: z.string().uuid().nullable().optional(),
});

const updateLessonSchema = createLessonSchema.extend({
  id: z.string().uuid('Valid entry ID is required.'),
});

async function writeLessonRow(
  admin: AdminClient,
  mode: 'insert' | 'update',
  id: string | null,
  payload: {
    title: string;
    category: string;
    what_happened: string;
    what_changed: string;
    owner_id: string | null;
    status: string;
    incident_id: string | null;
    closed_by: string | null;
    closed_at: string | null;
    created_by?: string;
  }
) {
  const attempt = async (p: Record<string, unknown>) => {
    if (mode === 'insert') {
      return admin.from('lessons_learned').insert(p).select('*').single();
    }
    return admin.from('lessons_learned').update(p).eq('id', id!).select('*').single();
  };

  let current: Record<string, unknown> = { ...payload };
  let res = await attempt(current);

  for (let i = 0; i < 3 && res.error && isMissingColumnError(res.error); i += 1) {
    if (isMissingColumnError(res.error, 'incident_id') && 'incident_id' in current) {
      const { incident_id, ...rest } = current;
      current = { ...rest, related_incident_id: incident_id };
    } else if (isMissingColumnError(res.error, 'closed_by')) {
      const { closed_by: _cb, closed_at: _ca, ...rest } = current;
      current = rest;
    } else if (isMissingColumnError(res.error, 'created_by')) {
      const { created_by: _cr, ...rest } = current;
      current = rest;
    } else {
      break;
    }
    res = await attempt(current);
  }

  return res;
}

export async function GET() {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const [{ data: rows, error }, { data: profiles }, { data: incidents }] = await Promise.all([
    admin.from('lessons_learned').select('*').order('updated_at', { ascending: false }),
    admin.from('profiles').select('id, email, full_name, role'),
    admin.from('data_incidents').select('id, reference_number, status').order('created_at', { ascending: false }),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const profileMap = new Map<string, { id: string; email: string; full_name: string; role: string }>();
  for (const p of (profiles ?? []) as Array<Record<string, unknown>>) {
    profileMap.set(String(p.id), {
      id: String(p.id),
      email: String(p.email ?? ''),
      full_name: String(p.full_name ?? ''),
      role: String(p.role ?? ''),
    });
  }

  const incidentRefMap = new Map<string, string>();
  for (const inc of (incidents ?? []) as Array<Record<string, unknown>>) {
    incidentRefMap.set(String(inc.id), String(inc.reference_number ?? inc.id));
  }

  const entries = (rows ?? []).map((row) => {
    const mapped = mapLessonLearnedRow(row as Record<string, unknown>);
    return {
      ...mapped,
      ownerProfile: mapped.owner_id ? profileMap.get(mapped.owner_id) ?? null : null,
      incidentReference: mapped.incident_id ? incidentRefMap.get(mapped.incident_id) ?? null : null,
    };
  });

  return NextResponse.json({ ok: true, entries });
}

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createLessonSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid lesson learned entry.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const d = parsed.data;
  const nowIso = new Date().toISOString();
  const isClosed = d.status === 'closed';

  const { data: saved, error } = await writeLessonRow(admin, 'insert', null, {
    title: d.title,
    category: d.category,
    what_happened: d.whatHappened,
    what_changed: d.whatChanged,
    owner_id: d.ownerId ?? null,
    status: d.status,
    incident_id: d.incidentId ?? null,
    closed_by: isClosed ? session.userId : null,
    closed_at: isClosed ? nowIso : null,
    created_by: session.userId,
  });

  if (error || !saved) {
    return NextResponse.json(
      { error: error?.message || 'Unable to save lesson learned entry.' },
      { status: 400 }
    );
  }

  const entry = mapLessonLearnedRow(saved as Record<string, unknown>);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_lesson_learned_saved',
    entityType: 'lessons_learned',
    entityId: entry.id,
    metadata: {
      lessonId: entry.id,
      status: entry.status,
    },
    ip,
  });

  return NextResponse.json({ ok: true, entry }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateLessonSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid lesson learned update.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const d = parsed.data;
  const nowIso = new Date().toISOString();
  const isClosed = d.status === 'closed';

  const { data: saved, error } = await writeLessonRow(admin, 'update', d.id, {
    title: d.title,
    category: d.category,
    what_happened: d.whatHappened,
    what_changed: d.whatChanged,
    owner_id: d.ownerId ?? null,
    status: d.status,
    incident_id: d.incidentId ?? null,
    closed_by: isClosed ? session.userId : null,
    closed_at: isClosed ? nowIso : null,
  });

  if (error || !saved) {
    return NextResponse.json(
      { error: error?.message || 'Unable to update lesson learned entry.' },
      { status: 400 }
    );
  }

  const entry = mapLessonLearnedRow(saved as Record<string, unknown>);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_lesson_learned_saved',
    entityType: 'lessons_learned',
    entityId: entry.id,
    metadata: {
      lessonId: entry.id,
      status: entry.status,
    },
    ip,
  });

  return NextResponse.json({ ok: true, entry });
}
