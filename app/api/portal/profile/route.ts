import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { PROFILE_UPDATE_SCHEMA } from '@/lib/portal/academy';
import { recordAuditEvent } from '@/lib/audit';

export async function PATCH(request: NextRequest) {
  const guard = await requireApiRole(['driver', 'admin', 'content_manager'], {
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

  const parsed = PROFILE_UPDATE_SCHEMA.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid profile input.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const { fullName, preferredName, phone, emergencyContact } = parsed.data;

  const { error: profileError } = await admin
    .from('profiles')
    .update({
      full_name: fullName,
      preferred_name: preferredName,
      phone,
    })
    .eq('id', session.userId);

  if (profileError) {
    return NextResponse.json(
      { error: profileError.message || 'Unable to update profile.' },
      { status: 500 }
    );
  }

  const { data: existingDriver } = await admin
    .from('drivers')
    .select('id')
    .eq('id', session.userId)
    .maybeSingle();

  if (existingDriver) {
    const { error: driverError } = await admin
      .from('drivers')
      .update({ emergency_contact: emergencyContact })
      .eq('id', session.userId);
    if (driverError) {
      return NextResponse.json(
        { error: driverError.message || 'Unable to update emergency contact.' },
        { status: 500 }
      );
    }
  } else if (session.role === 'driver') {
    const { error: driverError } = await admin.from('drivers').insert({
      id: session.userId,
      terminal: 'Terminal not assigned yet',
      terminal_id: null,
      emergency_contact: emergencyContact,
    });
    if (driverError) {
      return NextResponse.json(
        { error: driverError.message || 'Unable to update emergency contact.' },
        { status: 500 }
      );
    }
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'driver_profile_updated',
    entityType: 'profiles',
    entityId: session.userId,
    metadata: { updatedFields: ['full_name', 'preferred_name', 'phone', 'emergency_contact'] },
    ip,
  });

  return NextResponse.json({ ok: true, message: 'Profile and emergency contact updated.' });
}
