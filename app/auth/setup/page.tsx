import { AuthChrome } from '@/components/auth/AuthChrome';
import { SetupAccountClient } from '@/components/auth/SetupAccountClient';

export const dynamic = 'force-dynamic';

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;

  return (
    <AuthChrome
      title="Activate Portal Account"
      subtitle="Complete your invitation setup to access the 52 Logistics platform."
    >
      <SetupAccountClient token={params.token || ''} />
    </AuthChrome>
  );
}
