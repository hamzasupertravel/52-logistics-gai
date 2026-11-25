import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { recordAuditEvent } from '@/lib/audit';

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      await recordAuditEvent({
        actorId: user.id,
        actorEmail: user.email ?? null,
        action: 'auth_logout',
        entityType: 'auth',
        entityId: user.id,
        ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
      });
    }

    await supabase.auth.signOut();
  }

  return NextResponse.json({ ok: true, redirectTo: '/auth' });
}
