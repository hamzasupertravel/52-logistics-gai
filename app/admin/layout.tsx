import { requireRole } from '@/lib/auth/guards';
import { WorkspaceShell, type WorkspaceNavItem } from '@/components/layout/WorkspaceShell';

export const dynamic = 'force-dynamic';

const ADMIN_ONLY_ROUTES = new Set([
  '/admin/applications',
  '/admin/terminals',
  '/admin/drivers',
  '/admin/driver-documents',
  '/admin/offboarding',
  '/admin/users',
  '/admin/systems/progress',
  '/admin/systems/verification',
  '/admin/acknowledgements',
  '/admin/forms',
  '/admin/reports',
  '/admin/incidents',
  '/admin/lessons-learned',
  '/admin/settings',
  '/admin/audit-log',
  '/admin/launch-checklist',
]);

const TEMP_DEV_ROUTES = new Set([
  '/admin',
  '/admin/audit-log',
  '/admin/launch-checklist',
]);

const FULL_ADMIN_NAV: WorkspaceNavItem[] = [
  { href: '/admin', label: 'Admin Dashboard' },
  { href: '/admin/pages', label: 'Pages & Public Copy' },
  { href: '/admin/terminals', label: 'Terminals' },
  { href: '/admin/jobs', label: 'Openings & Jobs' },
  { href: '/admin/applications', label: 'Applications' },
  { href: '/admin/drivers', label: 'Drivers' },
  { href: '/admin/driver-documents', label: 'Driver Documents' },
  { href: '/admin/offboarding', label: 'Offboarding' },
  { href: '/admin/users', label: 'Users & Roles' },
  { href: '/admin/academy', label: 'Driver Academy' },
  { href: '/admin/systems', label: 'Apps & Systems' },
  { href: '/admin/systems/progress', label: 'Systems Progress' },
  { href: '/admin/systems/verification', label: 'Systems Verification' },
  { href: '/admin/handbook', label: 'Handbook' },
  { href: '/admin/safety', label: 'Safety Center' },
  { href: '/admin/meetings', label: 'Safety Meetings' },
  { href: '/admin/announcements', label: 'Announcements' },
  { href: '/admin/acknowledgements', label: 'Acknowledgements' },
  { href: '/admin/forms', label: 'Forms & Retention' },
  { href: '/admin/reports', label: 'Reports & Exports' },
  { href: '/admin/incidents', label: 'Incidents' },
  { href: '/admin/lessons-learned', label: 'Lessons Learned' },
  { href: '/admin/media', label: 'Media Register' },
  { href: '/admin/email-templates', label: 'Email & Templates' },
  { href: '/admin/social-links', label: 'Social & Indeed' },
  { href: '/admin/settings', label: 'Settings' },
  { href: '/admin/audit-log', label: 'Audit Log' },
  { href: '/admin/launch-checklist', label: 'Launch Checklist' },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole(['admin', 'content_manager', 'temp_developer']);

  const navItems = FULL_ADMIN_NAV.filter((item) => {
    if (session.role === 'admin') return true;
    if (session.role === 'temp_developer') return TEMP_DEV_ROUTES.has(item.href);
    return !ADMIN_ONLY_ROUTES.has(item.href);
  });

  return (
    <WorkspaceShell
      area="admin"
      homeHref="/admin"
      homeLabel="Admin Dashboard"
      userEmail={session.email}
      userName={session.fullName || session.preferredName}
      role={session.role}
      navItems={navItems}
    >
      {children}
    </WorkspaceShell>
  );
}
