import type { Metadata } from 'next';
import { requireRole } from '@/lib/auth/guards';
import { WorkspaceShell, type WorkspaceNavItem } from '@/components/layout/WorkspaceShell';
import { PortalProtectedSurface } from '@/components/security/ProtectedWatermark';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ensureDriverRecord } from '@/lib/portal/data';
import { getDriverDocumentsOverview } from '@/lib/compliance/documents-server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

const BASE_PORTAL_NAV: WorkspaceNavItem[] = [
  { href: '/portal', label: 'Portal Home' },
  { href: '/portal/profile', label: 'My Profile' },
  { href: '/portal/documents', label: 'My Documents' },
  { href: '/portal/academy', label: 'Driver Academy' },
  { href: '/portal/systems', label: 'Required Apps & Systems' },
  { href: '/portal/handbook', label: 'Driver Handbook' },
  { href: '/portal/safety', label: 'Safety Center' },
  { href: '/portal/meetings', label: 'Safety Meetings' },
  { href: '/portal/announcements', label: 'Announcements' },
  { href: '/portal/acknowledgements', label: 'Acknowledgements' },
  { href: '/portal/contacts', label: 'Company Contacts' },
  { href: '/portal/report-incident', label: 'Report Incident' },
];

const RECRUITER_PORTAL_NAV: WorkspaceNavItem[] = [
  { href: '/recruiter', label: 'Recruiter Dashboard' },
  { href: '/portal/report-incident', label: 'Report Incident' },
];

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole(['driver', 'recruiter', 'admin', 'content_manager'], {
    requireMfa: false,
  });

  const isRecruiter = session.role === 'recruiter';
  let documentActionsCount = 0;

  if (!isRecruiter && session.role === 'driver') {
    const admin = createSupabaseAdminClient();
    const driver = await ensureDriverRecord(session);
    if (admin && driver) {
      const docOverview = await getDriverDocumentsOverview(admin, {
        id: driver.id,
        terminal_id: driver.terminal_id,
        is_flex: driver.is_flex,
      });
      documentActionsCount = docOverview.actionNeededCount;
    }
  }

  const portalNav = BASE_PORTAL_NAV.map((item) =>
    item.href === '/portal/documents'
      ? { ...item, badgeCount: documentActionsCount }
      : item
  );

  return (
    <WorkspaceShell
      area={isRecruiter ? 'recruiter' : 'portal'}
      homeHref={isRecruiter ? '/recruiter' : '/portal'}
      homeLabel={isRecruiter ? 'Recruiter Dashboard' : 'Portal Home'}
      userEmail={session.email}
      userName={session.fullName || session.preferredName}
      role={session.role}
      navItems={isRecruiter ? RECRUITER_PORTAL_NAV : portalNav}
    >
      <PortalProtectedSurface
        name={session.fullName || session.preferredName}
        email={session.email}
        userId={session.userId}
        issuedAtIso={new Date().toISOString()}
      >
        {children}
      </PortalProtectedSurface>
    </WorkspaceShell>
  );
}
