import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { getSystemLessonDetail } from '@/lib/portal/system-lessons';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const guard = await requireApiRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });
  if (!guard.ok) return guard.response;

  const { slug } = await context.params;
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const detail = await getSystemLessonDetail(guard.session, slug, {
    ensureProgressRow: guard.session.role === 'driver',
    ip,
    auditStaffRestrictedView: true,
  });

  if (!detail) {
    return NextResponse.json({ error: 'System lesson not found.' }, { status: 404 });
  }

  return NextResponse.json(
    {
      ok: true,
      ...detail,
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
      },
    }
  );
}
