import Link from 'next/link';
import {
  ArrowRight,
  Bell,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Laptop,
  ShieldAlert,
} from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { getPortalDashboardData, isModuleEffectivelyCompleted } from '@/lib/portal/data';
import {
  ANNOUNCEMENT_CATEGORY_LABELS,
  MEETING_STATE_LABELS,
  MODULE_STATUS_LABELS,
} from '@/lib/portal/academy';
import { isAccessRestrictedStatus } from '@/lib/domain/release-gate';

export const dynamic = 'force-dynamic';

export default async function PortalHomePage() {
  const session = await requireRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });

  const data = await getPortalDashboardData(session);
  const { summary, academy, handbook, announcements, meetingsData, contacts } = data;
  const isStaffPreview = session.role !== 'driver';

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-2 border-b border-[#DDD9CF] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase text-[#5C586E]">
            {session.role === 'driver' && data.profileData?.driver?.terminalName
              ? data.profileData.driver.terminalName
              : 'All Operating Terminals'}{' '}
            · Driver Operations Workspace
          </p>
          <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
            Welcome, {session.preferredName || session.fullName || 'Driver'}
          </h1>
        </div>
        <Link
          href="/portal/academy"
          className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap bg-[#F4640C] px-4 py-2 text-sm font-bold text-[#0E0B1F] transition-colors hover:bg-[#FF7824]"
        >
          <BookOpen className="h-4 w-4" aria-hidden="true" />
          <span>Open Driver Academy</span>
        </Link>
      </div>

      {isStaffPreview && (
        <div className="border border-[#200C78]/30 bg-[#FFFFFF] p-4 text-sm text-[#0E0B1F]">
          <p className="font-semibold text-[#200C78]">
            Staff Preview Mode ({session.role.replace('_', ' ')})
          </p>
          <p className="mt-1 text-xs text-[#5C586E]">
            You can inspect driver portal screens and manage Module 6 verification or meeting rosters. Driver-only completions and signatures are recorded strictly on active driver accounts.
          </p>
        </div>
      )}

      {!isStaffPreview && data.driverReleaseStatus === 'not_released' && (
        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-4 text-sm text-[#0E0B1F]">
          <p className="font-medium text-[#0E0B1F]">
            You are not yet released to service. Management will confirm when you are.
          </p>
        </div>
      )}

      {!isStaffPreview && isAccessRestrictedStatus(data.driverReleaseStatus) && (
        <div className="border border-[#B45309]/40 bg-[#FEF3C7] p-4 text-sm text-[#92400E]">
          <p className="font-medium">
            Your portal access is limited. Please contact management.
          </p>
        </div>
      )}

      {/* Top KPI Summary Strip */}
      <section aria-label="Portal summary metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5">
          <p className="font-mono text-xs uppercase text-[#5C586E]">Outstanding Actions</p>
          <p className="mt-2 font-mono text-3xl font-bold text-[#0E0B1F] tabular-nums">
            {summary.outstandingTasksCount}
          </p>
          <p className="mt-1 text-xs text-[#5C586E]">
            Approved items awaiting action
          </p>
        </div>

        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5">
          <p className="font-mono text-xs uppercase text-[#5C586E]">Academy Progress</p>
          <p className="mt-2 font-mono text-3xl font-bold text-[#200C78] tabular-nums">
            {summary.completedModulesCount}/{summary.totalModules}
          </p>
          <p className="mt-1 text-xs text-[#5C586E] tabular-nums">
            {summary.approvedModulesCount} of {summary.totalModules} modules approved
          </p>
        </div>

        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5">
          <p className="font-mono text-xs uppercase text-[#5C586E]">Driver Handbook</p>
          <p className="mt-2 text-lg font-bold text-[#0E0B1F]">
            {handbook.currentVersion?.approval_state === 'approved'
              ? handbook.signedAcknowledgement
                ? 'Signed & Unlocked'
                : 'Signature Required'
              : 'Draft / Pending'}
          </p>
          <p className="mt-1 font-mono text-xs text-[#5C586E]">
            Version {handbook.currentVersion?.version_label || '0.1-draft'}
          </p>
        </div>

        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5">
          <p className="font-mono text-xs uppercase text-[#5C586E]">Signed Acknowledgements</p>
          <p className="mt-2 font-mono text-3xl font-bold text-[#15803D] tabular-nums">
            {summary.acknowledgementsCount}
          </p>
          <Link
            href="/portal/acknowledgements"
            className="mt-1 inline-block text-xs font-semibold text-[#200C78] hover:underline"
          >
            View signature ledger
          </Link>
        </div>
      </section>

      {/* Main Portal Work Areas */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Driver Academy 6-Module List */}
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 lg:col-span-2">
          <div className="flex items-center justify-between gap-4 border-b border-[#DDD9CF] pb-4">
            <h2 className="text-base font-bold text-[#0E0B1F]">Driver Academy Curriculum</h2>
            <Link
              href="/portal/academy"
              className="text-xs font-semibold text-[#200C78] hover:underline"
            >
              View All Modules
            </Link>
          </div>

          <div className="divide-y divide-[#DDD9CF]">
            {academy.modules.map((mod) => {
              const status = mod.progress?.status ?? 'not_started';
              const isDone = isModuleEffectivelyCompleted(mod);
              const isExpired =
                mod.module_number === 3 && Boolean(mod.module3Evaluation?.hasExpired);
              const statusLabel =
                mod.approval_state !== 'approved'
                  ? 'Pending Approval'
                  : isExpired
                    ? 'Renewal needed'
                    : isDone
                      ? 'Completed'
                      : mod.module_number === 3 && mod.module3Evaluation
                        ? mod.module3Evaluation.statusLabel
                        : MODULE_STATUS_LABELS[status];

              return (
                <div
                  key={mod.id}
                  className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0E0B1F]">{mod.title}</p>
                    <p className="truncate text-xs text-[#5C586E]">{mod.objective}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`font-mono text-xs ${
                        isDone
                          ? 'font-semibold text-[#15803D]'
                          : isExpired
                            ? 'font-semibold text-[#B91C1C]'
                            : 'text-[#5C586E]'
                      }`}
                    >
                      {statusLabel}
                    </span>
                    <Link
                      href={`/portal/academy/${mod.slug}`}
                      className="inline-flex min-h-[36px] items-center gap-1 border border-[#DDD9CF] px-3 py-1 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                    >
                      <span>{isDone ? 'Review' : 'Open'}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Quick Links & Operations Support */}
        <aside className="space-y-6">
          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
            <h2 className="text-base font-bold text-[#0E0B1F]">Quick Operational Access</h2>
            <nav aria-label="Quick operational access" className="mt-4 divide-y divide-[#DDD9CF]">
              <Link
                href="/portal/documents"
                className="flex min-h-[44px] items-center justify-between py-2.5 text-sm font-medium text-[#0E0B1F] hover:text-[#200C78]"
              >
                <span className="flex items-center gap-2.5">
                  <FileText className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
                  <span>My Documents</span>
                  {summary.documentActionsCount > 0 && (
                    <span className="inline-flex min-w-[20px] items-center justify-center bg-[#F4640C]/20 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#92400E] tabular-nums">
                      {summary.documentActionsCount}
                    </span>
                  )}
                </span>
                <ArrowRight className="h-4 w-4 text-[#5C586E]" aria-hidden="true" />
              </Link>
              <Link
                href="/portal/systems"
                className="flex min-h-[44px] items-center justify-between py-2.5 text-sm font-medium text-[#0E0B1F] hover:text-[#200C78]"
              >
                <span className="flex items-center gap-2.5">
                  <Laptop className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
                  <span>Required Apps &amp; Systems</span>
                </span>
                <ArrowRight className="h-4 w-4 text-[#5C586E]" aria-hidden="true" />
              </Link>
              <Link
                href="/portal/handbook"
                className="flex min-h-[44px] items-center justify-between py-2.5 text-sm font-medium text-[#0E0B1F] hover:text-[#200C78]"
              >
                <span className="flex items-center gap-2.5">
                  <ClipboardCheck className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
                  <span>Driver Handbook</span>
                </span>
                <ArrowRight className="h-4 w-4 text-[#5C586E]" aria-hidden="true" />
              </Link>
              <Link
                href="/portal/safety"
                className="flex min-h-[44px] items-center justify-between py-2.5 text-sm font-medium text-[#0E0B1F] hover:text-[#200C78]"
              >
                <span className="flex items-center gap-2.5">
                  <ShieldAlert className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
                  <span>Safety Center</span>
                </span>
                <ArrowRight className="h-4 w-4 text-[#5C586E]" aria-hidden="true" />
              </Link>
              <Link
                href="/portal/meetings"
                className="flex min-h-[44px] items-center justify-between py-2.5 text-sm font-medium text-[#0E0B1F] hover:text-[#200C78]"
              >
                <span className="flex items-center gap-2.5">
                  <CalendarCheck className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
                  <span>Safety Meetings</span>
                </span>
                <ArrowRight className="h-4 w-4 text-[#5C586E]" aria-hidden="true" />
              </Link>
              <Link
                href="/portal/announcements"
                className="flex min-h-[44px] items-center justify-between py-2.5 text-sm font-medium text-[#0E0B1F] hover:text-[#200C78]"
              >
                <span className="flex items-center gap-2.5">
                  <Bell className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
                  <span>Announcements &amp; Updates</span>
                </span>
                <ArrowRight className="h-4 w-4 text-[#5C586E]" aria-hidden="true" />
              </Link>
              <Link
                href="/portal/report-incident"
                className="flex min-h-[44px] items-center justify-between py-2.5 text-sm font-medium text-[#B91C1C] hover:underline"
              >
                <span className="flex items-center gap-2.5">
                  <ShieldAlert className="h-4 w-4 text-[#B91C1C]" aria-hidden="true" />
                  <span>Report Technology / Data Incident</span>
                </span>
                <ArrowRight className="h-4 w-4 text-[#B91C1C]" aria-hidden="true" />
              </Link>
            </nav>
          </section>

          <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 text-sm">
            <h2 className="text-base font-bold text-[#0E0B1F]">Approved Contacts</h2>
            <p className="mt-2 text-xs text-[#5C586E]">{contacts.terminal}</p>
            <dl className="mt-3 space-y-2 text-xs">
              <div>
                <dt className="font-semibold text-[#0E0B1F]">Operations &amp; Support</dt>
                <dd className="font-mono text-[#200C78]">{contacts.officeEmail}</dd>
              </div>
              <div>
                <dt className="font-semibold text-[#0E0B1F]">FedEx AVR Line</dt>
                <dd className="font-mono text-[#0E0B1F]">{contacts.avrPhone}</dd>
              </div>
            </dl>
            <Link
              href="/portal/contacts"
              className="mt-4 inline-block text-xs font-semibold text-[#200C78] hover:underline"
            >
              All Terminal Contacts &amp; Guidance
            </Link>
          </section>
        </aside>
      </div>

      {/* Latest Announcements & Safety Meetings Preview */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <div className="flex items-center justify-between border-b border-[#DDD9CF] pb-3">
            <h2 className="text-base font-bold text-[#0E0B1F]">Recent Announcements</h2>
            <Link href="/portal/announcements" className="text-xs font-semibold text-[#200C78] hover:underline">
              Open Feed
            </Link>
          </div>
          {announcements.length === 0 ? (
            <p className="mt-4 text-sm text-[#5C586E]">
              No published company or terminal announcements at this time.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-[#DDD9CF]">
              {announcements.slice(0, 4).map((ann) => (
                <li key={ann.id} className="py-3">
                  <p className="font-mono text-xs uppercase text-[#5C586E]">
                    {ANNOUNCEMENT_CATEGORY_LABELS[ann.category]}
                    {ann.requires_acknowledgement
                      ? ann.acknowledgedAt
                        ? ' · Acknowledged'
                        : ' · Signature Required'
                      : ''}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[#0E0B1F]">{ann.title}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <div className="flex items-center justify-between border-b border-[#DDD9CF] pb-3">
            <h2 className="text-base font-bold text-[#0E0B1F]">Assigned Safety Meetings</h2>
            <Link href="/portal/meetings" className="text-xs font-semibold text-[#200C78] hover:underline">
              View Meetings
            </Link>
          </div>
          {meetingsData.meetings.length === 0 ? (
            <p className="mt-4 text-sm text-[#5C586E]">
              No active safety meetings are currently assigned.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-[#DDD9CF]">
              {meetingsData.meetings.slice(0, 4).map((meeting) => (
                <li key={meeting.id} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <p className="text-sm font-semibold text-[#0E0B1F]">{meeting.title}</p>
                    <p className="font-mono text-xs text-[#5C586E]">
                      {meeting.delivery_mode.replace('_', ' ')}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#200C78]">
                    {meeting.attendance?.state === 'acknowledged' && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                    )}
                    <span>{MEETING_STATE_LABELS[meeting.attendance?.state ?? 'assigned']}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
