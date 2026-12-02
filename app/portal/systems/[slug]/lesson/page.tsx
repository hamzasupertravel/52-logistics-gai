import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getCurrentSessionContext } from '@/lib/auth/guards';
import { getSystemLessonDetail } from '@/lib/portal/system-lessons';
import { SystemLessonWorkspace } from '@/components/portal/SystemLessonWorkspace';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function PortalSystemLessonPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { session } = await getCurrentSessionContext();
  if (!session) redirect('/auth');

  const { slug } = await params;
  const hdrs = await headers();
  const ip = hdrs.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

  const detail = await getSystemLessonDetail(session, slug, {
    ensureProgressRow: true,
    ip,
    auditStaffRestrictedView: true,
  });

  if (!detail) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <Link
          href="/portal/systems"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#200C78] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Required Apps &amp; Systems</span>
        </Link>
        <p className="mt-2 font-mono text-xs uppercase text-[#5C586E]">
          Systems Orientation Lesson · {detail.system.resource_type.replace('_', ' ')}
        </p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
          {detail.system.name}
        </h1>
      </div>

      <SystemLessonWorkspace detail={detail} />
    </div>
  );
}
