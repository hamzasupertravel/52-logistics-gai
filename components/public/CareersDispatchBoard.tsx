'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Clock,
  MapPin,
  ShieldAlert,
} from 'lucide-react';
import {
  shouldShowFlexCopy,
  shouldShowJobCompensation,
  VERBATIM_FLEX_COPY,
  type PublicJob,
  type PublicSiteSettings,
  type PublicTerminal,
} from '@/lib/public/visibility';
import { MagneticButton } from '@/components/motion/MotionPrimitives';
import { shouldShowTerminalMapPin } from '@/lib/domain/terminals';

const POSITION_TYPE_FILTERS = ['Linehaul URR', 'Hybrid and P&D URR', 'Flex Driver'] as const;

function getJobTerminal(job: PublicJob): PublicTerminal | null {
  if (!job.terminals) return null;
  return Array.isArray(job.terminals) ? (job.terminals[0] ?? null) : job.terminals;
}

function matchesFilter(
  job: PublicJob,
  filterKey: string,
  activeTerminals: PublicTerminal[]
): boolean {
  if (filterKey === 'All Openings') return true;
  if (filterKey.startsWith('terminal:')) {
    const termId = filterKey.slice('terminal:'.length);
    const matchedTerm = activeTerminals.find((t) => t.id === termId);
    const jobTerm = getJobTerminal(job);
    if (job.terminal_id === termId || jobTerm?.id === termId) return true;
    if (matchedTerm?.code && job.terminal_location.includes(matchedTerm.code)) return true;
    return false;
  }
  return job.position_type === filterKey;
}

export function CareersDispatchBoard({
  jobs,
  terminals = [],
  siteSettings,
  flexBlockBody,
  flexBlockApprovalState,
  jobsError = null,
  isStagingEnv = false,
}: {
  jobs: PublicJob[];
  terminals?: PublicTerminal[];
  siteSettings: PublicSiteSettings;
  flexBlockBody?: string | null;
  flexBlockApprovalState?: string | null;
  jobsError?: string | null;
  isStagingEnv?: boolean;
}) {
  const activeTerminals = useMemo(
    () => terminals.filter((t) => t.is_active),
    [terminals]
  );
  const [selectedFilter, setSelectedFilter] = useState<string>('All Openings');

  const filterOptions = useMemo(() => {
    return [
      { key: 'All Openings', label: 'All Openings' },
      ...activeTerminals.map((t) => ({ key: `terminal:${t.id}`, label: t.name })),
      ...POSITION_TYPE_FILTERS.map((pos) => ({ key: pos, label: pos })),
    ];
  }, [activeTerminals]);

  const counts = useMemo(() => {
    const map: Record<string, number> = {
      'All Openings': jobs.length,
    };
    for (const opt of filterOptions) {
      if (opt.key === 'All Openings') continue;
      map[opt.key] = jobs.filter((job) => matchesFilter(job, opt.key, activeTerminals)).length;
    }
    return map;
  }, [jobs, filterOptions, activeTerminals]);

  const filteredJobs = useMemo(
    () => jobs.filter((job) => matchesFilter(job, selectedFilter, activeTerminals)),
    [jobs, selectedFilter, activeTerminals]
  );

  const activeTerminalSummary = useMemo(() => {
    if (activeTerminals.length === 0) return 'active operations';
    return activeTerminals.map((t) => `${t.name} (${t.city}, ${t.state})`).join(' and ');
  }, [activeTerminals]);

  const flexVisibility = shouldShowFlexCopy({
    blockApprovalState: flexBlockApprovalState,
    settings: siteSettings,
    stagingMode: isStagingEnv,
  });

  if (jobsError) {
    return (
      <div
        role="alert"
        className="border border-[#B91C1C]/40 bg-[#FFFFFF] p-6 text-sm text-[#B91C1C]"
      >
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold text-[#0E0B1F]">Unable to Load Current Openings</p>
            <p className="mt-1 text-[#5C586E]">{jobsError}</p>
            <p className="mt-2 text-xs text-[#5C586E]">
              Please contact{' '}
              <a
                href="mailto:recruiting@52logisticsinc.com"
                className="font-semibold text-[#200C78] underline"
              >
                recruiting@52logisticsinc.com
              </a>{' '}
              if this persists.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      {/* Filter bar */}
      <div className="flex flex-col gap-4 border-b border-[#DDD9CF] pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display-italic text-2xl uppercase text-[#0E0B1F] sm:text-3xl">
            Current Operations Openings
          </h2>
          <p className="mt-1 text-sm text-[#5C586E]">
            Showing{' '}
            <span className="font-mono font-semibold text-[#0E0B1F] tabular-nums">
              {filteredJobs.length}
            </span>{' '}
            of{' '}
            <span className="font-mono font-semibold text-[#0E0B1F] tabular-nums">
              {jobs.length}
            </span>{' '}
            published schedules across {activeTerminalSummary}.
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter openings by terminal or position type"
          className="flex flex-wrap gap-1.5"
        >
          {filterOptions.map((opt) => {
            const active = selectedFilter === opt.key;
            const count = counts[opt.key] ?? 0;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSelectedFilter(opt.key)}
                aria-pressed={active}
                className={`min-h-[40px] whitespace-nowrap shrink-0 border px-3.5 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[#0E0B1F] bg-[#0E0B1F] text-[#F7F6F2]'
                    : 'border-[#DDD9CF] bg-[#FFFFFF] text-[#0E0B1F] hover:border-[#F4640C] hover:text-[#B34100]'
                }`}
              >
                {opt.label}{' '}
                <span className="font-mono tabular-nums opacity-75">({count})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Operating Terminals Strip */}
      {activeTerminals.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {activeTerminals.map((t) => {
            const showPin = shouldShowTerminalMapPin(t);
            const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              `${t.street}, ${t.city}, ${t.state} ${t.zip}`
            )}`;
            return (
              <div
                key={t.id}
                className="flex items-start justify-between gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-4 text-xs"
              >
                <div>
                  <p className="font-bold text-[#200C78]">
                    {t.name} ({t.operation_types || 'Operations'})
                  </p>
                  <p className="mt-1 font-mono text-[#0E0B1F]">
                    {t.street}, {t.city}, {t.state} {t.zip}
                  </p>
                  {showPin ? (
                    <a
                      href={mapsHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#200C78] underline hover:text-[#B34100]"
                    >
                      <MapPin className="h-3 w-3 text-[#F4640C]" aria-hidden="true" />
                      <span>View Map Pin</span>
                    </a>
                  ) : !t.address_verified && isStagingEnv ? (
                    <p className="mt-1 text-[11px] font-medium text-[#B34100]">
                      Address pending owner verification
                    </p>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Dispatch Board Grid */}
      {filteredJobs.length === 0 ? (
        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-8 text-center">
          <p className="text-sm font-medium text-[#0E0B1F]">
            No active openings match the selected filter.
          </p>
          <button
            type="button"
            onClick={() => setSelectedFilter('All Openings')}
            className="mt-4 inline-flex min-h-[40px] items-center bg-[#200C78] px-4 py-2 text-xs font-semibold text-[#F7F6F2] hover:bg-[#2C1299]"
          >
            Show All Openings
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {filteredJobs.map((job, idx) => {
            const terminal = getJobTerminal(job);
            const activeNamesLabel =
              activeTerminals.length > 0
                ? activeTerminals.map((t) => t.name).join(' & ')
                : 'Flex Coverage Pool';
            const terminalHeader = terminal
              ? `${terminal.name} · ${terminal.city}, ${terminal.state}`
              : activeNamesLabel;

            const comp = shouldShowJobCompensation(job, siteSettings, isStagingEnv);
            const showPendingStatus = isStagingEnv && !job.details_owner_approved;
            const hasQualifications = Boolean(job.qualifications_summary);
            const showCardPin = terminal ? shouldShowTerminalMapPin(terminal) : false;

            return (
              <article
                key={job.slug}
                className="flex flex-col justify-between border border-[#DDD9CF] bg-[#FFFFFF] transition-colors hover:border-[#200C78]"
              >
                <div>
                  {/* Dispatch header bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD9CF] bg-[#0E0B1F] px-5 py-3.5 text-[#F7F6F2]">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs font-semibold text-[#F4640C] tabular-nums">
                        0{job.sort_order || idx + 1}
                      </span>
                      <h3 className="font-display-italic text-2xl uppercase tracking-tight text-[#F7F6F2]">
                        {job.title}
                      </h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {showPendingStatus && (
                        <span className="border border-[#F4640C]/60 bg-[#F4640C]/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#F4640C]">
                          Pending confirmation
                        </span>
                      )}
                      <span className="font-mono text-xs text-[#A9A5BA]">{terminalHeader}</span>
                    </div>
                  </div>

                  {/* Schedule readout strip */}
                  <div className="grid grid-cols-1 divide-y divide-[#DDD9CF] border-b border-[#DDD9CF] bg-[#F7F6F2]/70 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                    <div className="flex items-center gap-2.5 px-5 py-3.5">
                      <Calendar className="h-4 w-4 shrink-0 text-[#B34100]" aria-hidden="true" />
                      <div>
                        <span className="block text-[11px] font-medium uppercase tracking-wider text-[#5C586E]">
                          Schedule Days
                        </span>
                        <span className="font-mono text-sm font-semibold text-[#0E0B1F] tabular-nums">
                          {job.days_schedule}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 px-5 py-3.5">
                      <Clock className="h-4 w-4 shrink-0 text-[#B34100]" aria-hidden="true" />
                      <div>
                        <span className="block text-[11px] font-medium uppercase tracking-wider text-[#5C586E]">
                          Hours / Shift
                        </span>
                        <span className="font-mono text-sm font-semibold text-[#0E0B1F] tabular-nums">
                          {job.hours_schedule}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Terminal, Compensation, Qualifications & Status */}
                  <div className="space-y-4 p-5 sm:p-6">
                    <div className="flex items-start justify-between gap-2 text-xs font-medium text-[#200C78]">
                      <div className="flex items-start gap-2">
                        {showCardPin && (
                          <MapPin
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F4640C]"
                            aria-hidden="true"
                          />
                        )}
                        <div>
                          <span>{job.terminal_location}</span>
                          {terminal && !terminal.address_verified && isStagingEnv && (
                            <span className="mt-0.5 block text-[11px] font-normal text-[#B34100]">
                              Address pending owner verification
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] uppercase text-[#5C586E]">
                        {showPendingStatus ? 'Pending confirmation' : 'Open'}
                      </span>
                    </div>

                    <p className="text-sm leading-relaxed text-[#0E0B1F]">{job.standard_copy}</p>

                    <dl className="space-y-2.5 border-t border-[#DDD9CF] pt-4 text-xs text-[#0E0B1F]">
                      {comp.show ? (
                        <div>
                          <dt className="flex flex-wrap items-center gap-2 font-semibold text-[#5C586E]">
                            <span>Compensation Notes</span>
                            {comp.pendingConfirmation && (
                              <span className="border border-[#F4640C]/40 bg-[#F7F6F2] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#B34100]">
                                Pending confirmation
                              </span>
                            )}
                          </dt>
                          <dd className="mt-0.5 leading-relaxed">{job.pay_summary}</dd>
                        </div>
                      ) : (
                        <div>
                          <dt className="font-semibold text-[#5C586E]">Compensation</dt>
                          <dd className="mt-0.5 text-[#5C586E]">
                            Compensation details are pending owner confirmation and will be
                            reviewed directly with recruiting.
                          </dd>
                        </div>
                      )}

                      {job.benefits_summary && (
                        <div>
                          <dt className="font-semibold text-[#5C586E]">Home Time / Structure</dt>
                          <dd className="mt-0.5">{job.benefits_summary}</dd>
                        </div>
                      )}

                      {hasQualifications && (
                        <div>
                          <dt className="flex flex-wrap items-center gap-2 font-semibold text-[#5C586E]">
                            <span>Qualifications</span>
                            {!job.details_owner_approved && job.slug !== 'flex-driver-program' && (
                              <span className="border border-[#F4640C]/40 bg-[#F7F6F2] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#B34100]">
                                Pending confirmation
                              </span>
                            )}
                          </dt>
                          <dd className="mt-0.5 leading-relaxed">{job.qualifications_summary}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                </div>

                <div className="flex flex-col items-start gap-3 border-t border-[#DDD9CF] bg-[#F7F6F2]/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <span className="text-xs text-[#5C586E]">
                    {job.slug === 'flex-driver-program'
                      ? `Availability 1–7 days · ${
                          activeTerminals.length > 0
                            ? activeTerminals.map((t) => t.name).join(' or ')
                            : 'Active Terminals'
                        }`
                      : 'Choice carries into application and can be changed'}
                  </span>
                  <MagneticButton>
                    <Link
                      href={`/apply?position=${encodeURIComponent(job.slug)}`}
                      className="cut-corner-br inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap shrink-0 bg-[#F4640C] px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#FF7824]"
                    >
                      <span>
                        {job.slug === 'flex-driver-program'
                          ? 'Apply as Flex Driver'
                          : 'Apply for This Position'}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </MagneticButton>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Flex Driver Program Featured Section (B4 / B5) */}
      <section className="border-2 border-[#0E0B1F] bg-[#0E0B1F] text-[#F7F6F2] p-6 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-3 lg:max-w-3xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="bg-[#F4640C] px-2.5 py-1 text-[11px] font-bold uppercase tracking-widest text-[#0E0B1F]">
                Flex Driver Program
              </span>
              {flexVisibility.pendingConfirmation && (
                <span className="border border-[#F4640C]/60 px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#F4640C]">
                  Pending confirmation
                </span>
              )}
              <span className="font-mono text-xs text-[#A9A5BA]">
                {activeTerminals.length > 0
                  ? `${activeTerminals.map((t) => t.name).join(' · ')}${
                      activeTerminals.length >= 2 ? ' · Either' : ''
                    }`
                  : 'No active terminals'}
              </span>
            </div>

            <h2 className="font-display-italic text-2xl uppercase tracking-tight text-[#F7F6F2] sm:text-3xl">
              Need 1–7 Day Coverage Flexibility?
            </h2>

            {flexVisibility.show ? (
              <p className="text-sm leading-relaxed text-[#F7F6F2]/90">
                {flexBlockBody || VERBATIM_FLEX_COPY}
              </p>
            ) : (
              <p className="flex items-start gap-2 text-sm text-[#A9A5BA]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#F4640C]" aria-hidden="true" />
                <span>
                  Flex Driver Program details are awaiting owner confirmation for public display.
                  You can still submit your Flex availability directly using the application form.
                </span>
              </p>
            )}
          </div>

          <div className="shrink-0">
            <MagneticButton>
              <Link
                href="/apply?position=flex-driver-program"
                className="cut-corner-br inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap bg-[#F4640C] px-6 py-3 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#FF7824]"
              >
                <span>Apply as Flex Driver</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </MagneticButton>
          </div>
        </div>
      </section>
    </div>
  );
}
