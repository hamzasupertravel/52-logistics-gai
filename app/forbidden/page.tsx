import Link from 'next/link';
import { Home, ShieldAlert } from 'lucide-react';
import { AuthChrome } from '@/components/auth/AuthChrome';

export default async function ForbiddenPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const params = await searchParams;
  const isDisabled = params.reason === 'disabled';
  const isExpired = params.reason === 'expired';

  const message = isDisabled
    ? 'Your Driver Portal or staff account has been disabled. Contact 52 Logistics administration if you believe this is an error.'
    : isExpired
      ? 'Your time-limited support access has expired.'
      : 'Your current account role does not have permission to view this screen.';

  return (
    <AuthChrome
      title="Access Restricted"
      subtitle="403 · Authorization Required"
    >
      <div className="space-y-5">
        <div className="flex items-start gap-3 border border-[#B91C1C]/35 bg-[#FEE2E2] p-4 text-sm text-[#7F1D1D]">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p>{message}</p>
        </div>

        <div className="flex flex-wrap gap-3">
          <Link
            href="/"
            className="cut-corner-br inline-flex min-h-[44px] items-center gap-2 bg-[#F4640C] px-5 py-2.5 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            <span>Return Home</span>
          </Link>

          <Link
            href="/auth"
            className="inline-flex min-h-[44px] items-center border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-2.5 text-sm font-semibold text-[#0E0B1F]"
          >
            Sign In
          </Link>
        </div>
      </div>
    </AuthChrome>
  );
}
