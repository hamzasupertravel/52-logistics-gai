import Link from 'next/link';
import {
  AlertTriangle,
  CheckSquare,
  FileBarChart2,
  Image as ImageIcon,
  Mail,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { hasSmtpConfig, hasSupabaseAdminConfig, hasSupabaseConfig, isStaging } from '@/lib/env';
import { getLaunchChecklistEvaluation } from '@/lib/admin/data';
import { StagingLinksPanel } from '@/components/admin/StagingLinksPanel';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import {
  firstQueryErrorMessage,
  MISSING_SUPABASE_SECRET_ERROR,
} from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

export default async function AdminDashboardPage() {
  const session = await requireRole(['admin', 'content_manager', 'temp_developer']);
  const smtpConfigured = hasSmtpConfig();
  const stagingMode = isStaging();
  const admin = createSupabaseAdminClient();

  let metrics = {
    publishedJobs: 0,
    activeDrivers: 0,
    submittedApps: 0,
    pendingMedia: 0,
    failedNotifications: 0,
    totalAcks: 0,
  };

  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  if (admin) {
    const [
      jobsRes,
      driversRes,
      appsRes,
      mediaPendingRes,
      failedNotifRes,
      acksRes,
    ] = await Promise.all([
      admin.from('jobs').select('id', { count: 'exact', head: true }).eq('status', 'published'),
      admin.from('drivers').select('id', { count: 'exact', head: true }).is('disabled_at', null),
      session.role === 'admin'
        ? admin.from('applications').select('id', { count: 'exact', head: true }).not('submitted_at', 'is', null)
        : Promise.resolve({ count: 0, error: null }),
      admin
        .from('media_assets')
        .select('id', { count: 'exact', head: true })
        .in('approval_state', ['pending', 'hold_owner_confirmation']),
      session.role === 'admin'
        ? admin.from('notification_log').select('id', { count: 'exact', head: true }).eq('status', 'failed')
        : Promise.resolve({ count: 0, error: null }),
      session.role === 'admin'
        ? admin.from('acknowledgements').select('id', { count: 'exact', head: true })
        : Promise.resolve({ count: 0, error: null }),
    ]);

    queryError = firstQueryErrorMessage(
      [
        jobsRes.error,
        driversRes.error,
        appsRes.error,
        mediaPendingRes.error,
        failedNotifRes.error,
        acksRes.error,
      ],
      'Unable to load admin dashboard metrics'
    );

    metrics = {
      publishedJobs: jobsRes.count ?? 0,
      activeDrivers: driversRes.count ?? 0,
      submittedApps: appsRes.count ?? 0,
      pendingMedia: mediaPendingRes.count ?? 0,
      failedNotifications: failedNotifRes.count ?? 0,
      totalAcks: acksRes.count ?? 0,
    };
  }

  const launchEval = await getLaunchChecklistEvaluation();
  const effectiveError = queryError || launchEval.queryError;

  const envChecks = [
    {
      label: 'Supabase Public Client',
      ok: hasSupabaseConfig(),
      hint: 'NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    },
    {
      label: 'Supabase Server Secret Key',
      ok: hasSupabaseAdminConfig(),
      hint: 'SUPABASE_SECRET_KEY (server-only)',
    },
    {
      label: 'Authenticated Domain SMTP',
      ok: smtpConfigured,
      hint: 'SMTP_HOST, SMTP_PORT (secure: true for 465), SMTP_USER, SMTP_PASS, SMTP_FROM',
    },
    {
      label: 'Cron Secret',
      ok: Boolean(process.env.CRON_SECRET && process.env.CRON_SECRET.length >= 16),
      hint: 'CRON_SECRET',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Admin Console
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Environment: {stagingMode ? 'Staging (Noindex Active)' : 'Production'} · Harrisburg
          Terminal 170 · Role: {session.role.replace('_', ' ')}
        </p>
      </div>

      {!smtpConfigured && (
        <div
          role="status"
          className="flex items-start gap-3 border border-[#B45309]/50 bg-[#FEF3C7] p-4 text-sm text-[#0E0B1F]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" aria-hidden="true" />
          <div>
            <p className="font-bold">Email delivery is deferred: SMTP not configured</p>
            <p className="mt-1 text-xs text-[#3F3B52]">
              Automated notifications do not send live emails and are recorded in{' '}
              <code className="font-mono">notification_log</code> as{' '}
              <code className="font-mono">&quot;Not sent: SMTP not configured&quot;</code>. Workflows
              remain unblocked, and delivery confirmations are withheld until live SMTP succeeds.
            </p>
          </div>
        </div>
      )}

      {effectiveError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load admin metrics"
          message={effectiveError}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Published Openings
            </p>
            <p className="mt-2 font-mono text-2xl font-bold text-[#0E0B1F] tabular-nums">
              {metrics.publishedJobs}
            </p>
            <p className="mt-1 text-xs text-[#5C586E]">Terminals 170, 176 &amp; Flex</p>
          </div>

          <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Active Drivers
            </p>
            <p className="mt-2 font-mono text-2xl font-bold text-[#0E0B1F] tabular-nums">
              {metrics.activeDrivers}
            </p>
            <p className="mt-1 text-xs text-[#5C586E]">Driver Portal roster</p>
          </div>

          <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Media Awaiting Approval
            </p>
            <p className="mt-2 font-mono text-2xl font-bold text-[#B45309] tabular-nums">
              {metrics.pendingMedia}
            </p>
            <p className="mt-1 text-xs text-[#5C586E]">Logo + Sets A–D register</p>
          </div>

          <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Launch Gates Passed
            </p>
            <p className="mt-2 font-mono text-2xl font-bold text-[#200C78] tabular-nums">
              {launchEval.evaluation.summary.pass}/{launchEval.evaluation.summary.total}
            </p>
            <p className="mt-1 text-xs text-[#5C586E]">
              {launchEval.evaluation.summary.blocked} blocked · {launchEval.evaluation.summary.pending}{' '}
              pending
            </p>
          </div>
        </div>
      )}

      {/* Primary shortcuts */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {session.role !== 'temp_developer' && (
          <Link
            href="/admin/email-templates"
            className="flex items-start gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-5 transition-colors hover:border-[#200C78]"
          >
            <Mail className="mt-0.5 h-5 w-5 shrink-0 text-[#200C78]" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-[#0E0B1F]">Email Templates &amp; Notification Log</p>
              <p className="mt-1 text-xs text-[#5C586E]">
                Manage 10 SRS templates, inspect failed logs ({metrics.failedNotifications}), and
                test SMTP delivery.
              </p>
            </div>
          </Link>
        )}

        <Link
          href="/admin/launch-checklist"
          className="flex items-start gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-5 transition-colors hover:border-[#200C78]"
        >
          <CheckSquare className="mt-0.5 h-5 w-5 shrink-0 text-[#200C78]" aria-hidden="true" />
          <div>
            <p className="text-sm font-bold text-[#0E0B1F]">Production Launch Checklist</p>
            <p className="mt-1 text-xs text-[#5C586E]">
              19 SRS launch readiness gates. Blocks production cutover until live test email succeeds.
            </p>
          </div>
        </Link>

        {session.role === 'admin' && (
          <>
            <Link
              href="/admin/users"
              className="flex items-start gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-5 transition-colors hover:border-[#200C78]"
            >
              <Users className="mt-0.5 h-5 w-5 shrink-0 text-[#200C78]" aria-hidden="true" />
              <div>
                <p className="text-sm font-bold text-[#0E0B1F]">Users, Roles &amp; Invitations</p>
                <p className="mt-1 text-xs text-[#5C586E]">
                  Manage Admin, Recruiter, Driver, Content Manager, authorized management &amp;
                  expiring Temp Developer access.
                </p>
              </div>
            </Link>

            <Link
              href="/admin/reports"
              className="flex items-start gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-5 transition-colors hover:border-[#200C78]"
            >
              <FileBarChart2 className="mt-0.5 h-5 w-5 shrink-0 text-[#200C78]" aria-hidden="true" />
              <div>
                <p className="text-sm font-bold text-[#0E0B1F]">Reports &amp; CSV/PDF Exports</p>
                <p className="mt-1 text-xs text-[#5C586E]">
                  {metrics.submittedApps} submitted apps · {metrics.totalAcks} recorded signatures
                  across 5 SRS reports.
                </p>
              </div>
            </Link>
          </>
        )}

        {session.role !== 'temp_developer' && (
          <Link
            href="/admin/media"
            className="flex items-start gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-5 transition-colors hover:border-[#200C78]"
          >
            <ImageIcon className="mt-0.5 h-5 w-5 shrink-0 text-[#200C78]" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-[#0E0B1F]">Media Register (Sets A–D &amp; Logo)</p>
              <p className="mt-1 text-xs text-[#5C586E]">
                Upload masters, verify SHA-256 checksums, enforce Set B holds, and publish WebP
                derivatives.
              </p>
            </div>
          </Link>
        )}

        <Link
          href="/admin/audit-log"
          className="flex items-start gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-5 transition-colors hover:border-[#200C78]"
        >
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#200C78]" aria-hidden="true" />
          <div>
            <p className="text-sm font-bold text-[#0E0B1F]">Append-Only Audit Log</p>
            <p className="mt-1 text-xs text-[#5C586E]">
              Inspect security events, privilege updates, content approvals, and exports.
            </p>
          </div>
        </Link>
      </div>

      {/* Staging-only link fallbacks — completely hidden when APP_ENV=production */}
      {stagingMode && session.role === 'admin' && <StagingLinksPanel />}

      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="text-base font-semibold text-[#0E0B1F]">
          Environment &amp; Secrets Readiness
        </h2>
        <div className="mt-4 divide-y divide-[#DDD9CF] border-y border-[#DDD9CF]">
          {envChecks.map((item) => (
            <div
              key={item.label}
              className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="text-sm font-medium text-[#0E0B1F]">{item.label}</p>
                <p className="font-mono text-xs text-[#5C586E]">{item.hint}</p>
              </div>
              <span
                className={`text-xs font-semibold uppercase tracking-wider ${
                  item.ok ? 'text-[#15803D]' : 'text-[#B45309]'
                }`}
              >
                {item.ok ? 'Configured' : 'Missing Secret'}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
