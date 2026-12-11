import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { getAcademyModuleDetail } from '@/lib/portal/data';
import { ModuleWorkspace } from '@/components/portal/ModuleWorkspace';
import { ProtectedContent } from '@/components/security/ProtectedContent';

export const dynamic = 'force-dynamic';

export default async function PortalAcademyModulePage({
  params,
}: {
  params: Promise<{ module: string }>;
}) {
  const session = await requireRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });

  const { module: moduleParam } = await params;
  const detail = await getAcademyModuleDetail(session, moduleParam);

  if (!detail) {
    notFound();
  }

  const currentIdx = detail.modules.findIndex((m) => m.id === detail.module.id);
  const prevMod = currentIdx > 0 ? detail.modules[currentIdx - 1] : null;
  const nextMod =
    currentIdx >= 0 && currentIdx < detail.modules.length - 1
      ? detail.modules[currentIdx + 1]
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DDD9CF] pb-4">
        <div>
          <Link
            href="/portal/academy"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#200C78] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Driver Academy</span>
          </Link>
          <h1 className="font-display-italic mt-2 text-3xl uppercase text-[#200C78]">
            {detail.module.title}
          </h1>
        </div>
      </div>

      <ProtectedContent>
        <ModuleWorkspace
          module={detail.module}
          quiz={detail.quiz}
          systems={detail.systems}
          defaultSignerName={session.fullName || ''}
          isVerifier={detail.isVerifier}
          verificationQueue={detail.verificationQueue}
        />
      </ProtectedContent>

      <nav
        aria-label="Module sequence navigation"
        className="flex flex-wrap items-center justify-between gap-4 border-t border-[#DDD9CF] pt-5"
      >
        {prevMod ? (
          <Link
            href={`/portal/academy/${prevMod.slug}`}
            className="inline-flex min-h-[40px] items-center gap-2 border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Previous: {prevMod.title}</span>
          </Link>
        ) : (
          <span />
        )}
        {nextMod && (
          <Link
            href={`/portal/academy/${nextMod.slug}`}
            className="inline-flex min-h-[40px] items-center gap-2 border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
          >
            <span>Next: {nextMod.title}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}
      </nav>
    </div>
  );
}
