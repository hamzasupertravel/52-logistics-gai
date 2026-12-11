import type { Metadata } from 'next';
import { requireRole } from '@/lib/auth/guards';
import { WorkspaceShell, type WorkspaceNavItem } from '@/components/layout/WorkspaceShell';
import { PortalProtectedSurface } from '@/components/security/ProtectedWatermark';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

const PORTAL_NAV: WorkspaceNavItem[] = [
  { href: '/portal', label: 'Portal Home' },
  { href: '/portal/profile', label: 'My Profile' },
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

  return (
    <WorkspaceShell
      area={isRecruiter ? 'recruiter' : 'portal'}
      homeHref={isRecruiter ? '/recruiter' : '/portal'}
      homeLabel={isRecruiter ? 'Recruiter Dashboard' : 'Portal Home'}
      userEmail={session.email}
      userName={session.fullName || session.preferredName}
      role={session.role}
      navItems={isRecruiter ? RECRUITER_PORTAL_NAV : PORTAL_NAV}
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
