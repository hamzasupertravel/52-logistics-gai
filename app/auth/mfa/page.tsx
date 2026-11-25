import { redirect } from 'next/navigation';
import { AuthChrome } from '@/components/auth/AuthChrome';
import { MfaChallengeClient } from '@/components/auth/MfaChallengeClient';
import { getCurrentSessionContext } from '@/lib/auth/guards';
import { getHomeRouteForRole, isMfaRequiredForRole } from '@/lib/domain/rules';

export const dynamic = 'force-dynamic';

export default async function MfaPage({
  searchParams,
}: {
  searchParams: Promise<{ check?: string }>;
}) {
  const params = await searchParams;
  const { configured, session } = await getCurrentSessionContext();

  if (!configured) {
    redirect('/auth?error=unconfigured');
  }
  if (!session) {
    redirect(params.check === '1' ? '/auth?error=session_cookie' : '/auth');
  }
  if (!isMfaRequiredForRole(session.role) || session.aal === 'aal2') {
    redirect(getHomeRouteForRole(session.role));
  }

  return (
    <AuthChrome
      title="Two-Factor Verification"
      subtitle={`Verify authenticator access for ${session.email}.`}
    >
      <MfaChallengeClient role={session.role} />
    </AuthChrome>
  );
}
