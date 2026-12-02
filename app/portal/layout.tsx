import type { Metadata } from 'next';
import { requireRole } from '@/lib/auth/guards';
import { WorkspaceShell, type WorkspaceNavItem } from '@/components/layout/WorkspaceShell';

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
];

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });

  return (
    <WorkspaceShell
      area="portal"
      homeHref="/portal"
      homeLabel="Portal Home"
      userEmail={session.email}
      userName={session.fullName || session.preferredName}
      role={session.role}
      navItems={PORTAL_NAV}
    >
      {children}
    </WorkspaceShell>
  );
}
