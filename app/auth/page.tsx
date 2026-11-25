import { redirect } from 'next/navigation';
import { AuthChrome } from '@/components/auth/AuthChrome';
import { LoginForm } from '@/components/auth/LoginForm';
import { getCurrentSessionContext } from '@/lib/auth/guards';
import { getHomeRouteForRole, isMfaRequiredForRole } from '@/lib/domain/rules';
import { hasSupabaseConfig } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default async function AuthPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const { configured, session } = await getCurrentSessionContext();

  if (session) {
    if (isMfaRequiredForRole(session.role) && session.aal !== 'aal2') {
      redirect('/auth/mfa');
    }
    redirect(getHomeRouteForRole(session.role));
  }

  const initialError =
    params.error === 'unconfigured'
      ? 'Protected portals require Supabase Secrets configuration before sign-in.'
      : params.error === 'session_cookie'
      ? 'Your session cookie was blocked by the browser in this embedded preview. Open this preview in a standalone browser tab (Open in New Tab) and sign in again.'
      : undefined;

  return (
    <AuthChrome
      title="Portal & Staff Sign In"
      subtitle="Authorized access for 52 Logistics drivers, recruiters, and administrators."
    >
      <LoginForm
        supabaseConfigured={configured && hasSupabaseConfig()}
        initialError={initialError}
      />
    </AuthChrome>
  );
}
