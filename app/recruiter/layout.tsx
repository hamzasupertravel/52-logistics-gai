import { requireRole } from '@/lib/auth/guards';
import { WorkspaceShell, type WorkspaceNavItem } from '@/components/layout/WorkspaceShell';

export const dynamic = 'force-dynamic';

const RECRUITER_NAV: WorkspaceNavItem[] = [
  { href: '/recruiter', label: 'Recruiter Dashboard' },
  { href: '/recruiter/applications', label: 'Applications Pipeline' },
  { href: '/recruiter/flex', label: 'Flex Driver Pool' },
  { href: '/recruiter/exports', label: 'Approved Exports' },
  { href: '/portal/report-incident', label: 'Report Incident' },
];

export default async function RecruiterLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole(['recruiter', 'admin'], { requireMfa: true });

  return (
    <WorkspaceShell
      area="recruiter"
      homeHref="/recruiter"
      homeLabel="Recruiter Dashboard"
      userEmail={session.email}
      userName={session.fullName || session.preferredName}
      role={session.role}
      navItems={RECRUITER_NAV}
    >
      {children}
    </WorkspaceShell>
  );
}
