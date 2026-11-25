import { NextResponse } from 'next/server';
import { getCurrentSessionContext, type SessionContext } from '@/lib/auth/guards';
import { isMfaRequiredForRole, type AppRole } from '@/lib/domain/rules';
import { hasSupabaseAdminConfig } from '@/lib/env';

export type ApiGuardResult =
  | { ok: true; session: SessionContext }
  | { ok: false; response: NextResponse };

export async function requireApiRole(
  allowedRoles: AppRole[],
  options: { requireMfa?: boolean } = {}
): Promise<ApiGuardResult> {
  if (!hasSupabaseAdminConfig()) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Supabase server configuration is missing in Secrets.' },
        { status: 503 }
      ),
    };
  }

  const { configured, session, inactiveReason } = await getCurrentSessionContext();
  if (!configured) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Authentication service is not configured.' }, { status: 503 }),
    };
  }

  if (inactiveReason === 'disabled') {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Account is disabled.' }, { status: 403 }),
    };
  }

  if (inactiveReason === 'expired') {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Temporary access has expired.' }, { status: 403 }),
    };
  }

  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }),
    };
  }

  if (!allowedRoles.includes(session.role)) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Insufficient role permissions.' }, { status: 403 }),
    };
  }

  const mfaNeeded = options.requireMfa ?? isMfaRequiredForRole(session.role);
  if (mfaNeeded && session.aal !== 'aal2') {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Multi-factor authentication (AAL2) is required for this action.' },
        { status: 403 }
      ),
    };
  }

  return { ok: true, session };
}
