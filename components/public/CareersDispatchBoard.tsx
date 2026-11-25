'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Calendar, Clock, MapPin } from 'lucide-react';
import type { PublicJob } from '@/lib/public/content';
import { MagneticButton } from '@/components/motion/MotionPrimitives';

const POSITION_FILTERS = ['All Openings', 'Linehaul URR', 'P&D URR', 'Hybrid URR', 'Spare URR'] as const;

export function CareersDispatchBoard({ jobs }: { jobs: PublicJob[] }) {
  const [selectedType, setSelectedType] = useState<string>('All Openings');

  const counts = useMemo(() => {
    const map: Record<string, number> = { 'All Openings': jobs.length };
    for (const job of jobs) {
      map[job.position_type] = (map[job.position_type] ?? 0) + 1;
    }
    return map;
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    if (selectedType === 'All Openings') return jobs;
    return jobs.filter((job) => job.position_type === selectedType);
  }, [jobs, selectedType]);

  return (
    <div>
      {/* Filter bar */}
      <div className="flex flex-col gap-4 border-b border-[#DDD9CF] pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display-italic text-2xl uppercase text-[#0E0B1F] sm:text-3xl">
            Current Harrisburg Openings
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
            published schedules at FedEx – Harrisburg, Terminal 170.
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter openings by schedule type"
          className="flex flex-wrap gap-1.5"
        >
          {POSITION_FILTERS.map((filter) => {
            const active = selectedType === filter;
            const count = counts[filter] ?? 0;
            return (
              <button
                key={filter}
                type="button"
                onClick={() => setSelectedType(filter)}
                aria-pressed={active}
                className={`min-h-[40px] whitespace-nowrap shrink-0 border px-3.5 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[#0E0B1F] bg-[#0E0B1F] text-[#F7F6F2]'
                    : 'border-[#DDD9CF] bg-[#FFFFFF] text-[#0E0B1F] hover:border-[#F4640C] hover:text-[#B34100]'
                }`}
              >
                {filter}{' '}
                <span className="font-mono tabular-nums opacity-75">({count})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Dispatch Board Grid */}
      {filteredJobs.length === 0 ? (
        <div className="mt-8 border border-[#DDD9CF] bg-[#FFFFFF] p-8 text-center">
          <p className="text-sm font-medium text-[#0E0B1F]">
            No openings match the selected filter.
          </p>
          <button
            type="button"
            onClick={() => setSelectedType('All Openings')}
            className="mt-4 inline-flex min-h-[40px] items-center bg-[#200C78] px-4 py-2 text-xs font-semibold text-[#F7F6F2] hover:bg-[#2C1299]"
          >
            Show All Openings
          </button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
          {filteredJobs.map((job, idx) => (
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
                  <span className="font-mono text-xs text-[#A9A5BA]">Harrisburg Terminal 170</span>
                </div>

                {/* Schedule readout strip */}
                <div className="grid grid-cols-1 divide-y divide-[#DDD9CF] border-b border-[#DDD9CF] bg-[#F7F6F2]/70 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                  <div className="flex items-center gap-2.5 px-5 py-3.5">
                    <Calendar className="h-4 w-4 shrink-0 text-[#B34100]" aria-hidden="true" />
                    <div>
                      <span className="block text-[11px] font-medium uppercase tracking-wider text-[#5C586E]">
                        Operating Days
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
                        Schedule Window
                      </span>
                      <span className="font-mono text-sm font-semibold text-[#0E0B1F] tabular-nums">
                        {job.hours_schedule}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Location & Mandatory Standard Copy */}
                <div className="space-y-4 p-5 sm:p-6">
                  <div className="flex items-start gap-2 text-xs font-medium text-[#200C78]">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F4640C]" aria-hidden="true" />
                    <span>{job.terminal_location}</span>
                  </div>

                  <p className="text-sm leading-relaxed text-[#0E0B1F]">{job.standard_copy}</p>

                  {/* Owner-approved details only */}
                  {job.details_owner_approved &&
                  (job.pay_info || job.benefits_info || job.qualifications_info) ? (
                    <dl className="space-y-2 border-t border-[#DDD9CF] pt-4 text-xs text-[#0E0B1F]">
                      {job.pay_info && (
                        <div>
                          <dt className="font-semibold text-[#5C586E]">Compensation</dt>
                          <dd className="mt-0.5">{job.pay_info}</dd>
                        </div>
                      )}
                      {job.benefits_info && (
                        <div>
                          <dt className="font-semibold text-[#5C586E]">Benefits</dt>
                          <dd className="mt-0.5">{job.benefits_info}</dd>
                        </div>
                      )}
                      {job.qualifications_info && (
                        <div>
                          <dt className="font-semibold text-[#5C586E]">Qualifications</dt>
                          <dd className="mt-0.5">{job.qualifications_info}</dd>
                        </div>
                      )}
                    </dl>
                  ) : (
                    <p className="border-t border-[#DDD9CF] pt-3 text-xs text-[#5C586E]">
                      Pay, benefits, route assignment, and detailed qualification disclosures are
                      verified with recruiting and published only upon owner approval.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col items-start gap-3 border-t border-[#DDD9CF] bg-[#F7F6F2]/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <span className="text-xs text-[#5C586E]">Selection may be changed before submitting</span>
                <MagneticButton>
                  <Link
                    href={`/apply?position=${encodeURIComponent(job.slug)}`}
                    className="cut-corner-br inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap shrink-0 bg-[#F4640C] px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#FF7824]"
                  >
                    <span>Apply for This Position</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </MagneticButton>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
