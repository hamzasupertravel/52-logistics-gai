'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import type { TerminalSummary } from '@/lib/domain/terminals';
import {
  SYSTEM_LESSON_STATUS_LABELS,
  SYSTEM_LESSON_STATUSES,
  type SystemLessonStatus,
} from '@/lib/domain/system-lessons';
import {
  filterSystemsProgressRows,
  summarizeSystemsProgressRows,
  type SystemsProgressBoardRow,
} from '@/lib/admin/systems-progress';

function statusBadgeStyle(status: SystemLessonStatus): string {
  switch (status) {
    case 'complete':
      return 'border-[#15803D]/30 bg-[#F0FDF4] text-[#15803D]';
    case 'awaiting_practical':
    case 'passed':
      return 'border-[#0369A1]/30 bg-[#E0F2FE] text-[#075985]';
    case 'failed':
    case 'expired':
      return 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]';
    case 'in_progress':
      return 'border-[#200C78]/30 bg-[#EEF2FF] text-[#200C78]';
    default:
      return 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]';
  }
}

function formatDateCell(iso: string | null): string {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

export function SystemsProgressBoardClient({
  rows,
  systems,
  terminals,
}: {
  rows: SystemsProgressBoardRow[];
  systems: Array<{ id: string; slug: string; name: string }>;
  terminals: TerminalSummary[];
}) {
  const [terminalId, setTerminalId] = useState('all');
  const [systemSlug, setSystemSlug] = useState('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [overdueOnly, setOverdueOnly] = useState(false);

  const filtered = filterSystemsProgressRows(rows, {
    terminalId,
    systemSlug,
    state: stateFilter,
    overdueOnly,
  });
  const summary = summarizeSystemsProgressRows(filtered);

  const exportParams = new URLSearchParams();
  if (terminalId !== 'all') exportParams.set('terminalId', terminalId);
  if (systemSlug !== 'all') exportParams.set('system', systemSlug);
  if (stateFilter !== 'all') exportParams.set('state', stateFilter);
  if (overdueOnly) exportParams.set('overdue', 'true');
  const exportHref = `/api/admin/systems/progress/export${
    exportParams.toString() ? `?${exportParams.toString()}` : ''
  }`;

  return (
    <div className="space-y-6">
      {/* Top Summary Counts */}
      <section aria-label="Systems orientation summary counts" className="grid gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {SYSTEM_LESSON_STATUSES.map((st) => (
          <div key={st} className="border border-[#DDD9CF] bg-[#FFFFFF] p-3">
            <p className="font-mono text-[10px] uppercase text-[#5C586E]">
              {SYSTEM_LESSON_STATUS_LABELS[st]}
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#0E0B1F] tabular-nums">
              {summary.byStatus[st]}
            </p>
          </div>
        ))}
        <div className="border border-[#B91C1C]/30 bg-[#FEF2F2] p-3">
          <p className="font-mono text-[10px] uppercase text-[#991B1B]">Overdue</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#991B1B] tabular-nums">
            {summary.overdue}
          </p>
        </div>
      </section>

      {/* Filter Bar & CSV Export */}
      <div className="flex flex-wrap items-end justify-between gap-4 border border-[#DDD9CF] bg-[#FFFFFF] p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label
              htmlFor="progressTerminalFilter"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#5C586E]"
            >
              Terminal
            </label>
            <select
              id="progressTerminalFilter"
              value={terminalId}
              onChange={(e) => setTerminalId(e.target.value)}
              className="mt-1 min-h-[38px] border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-xs"
            >
              <option value="all">All Terminals</option>
              {terminals.map((t) => (
                <option key={t.id} value={t.id}>
                  Terminal {t.code} — {t.city || t.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="progressSystemFilter"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#5C586E]"
            >
              System
            </label>
            <select
              id="progressSystemFilter"
              value={systemSlug}
              onChange={(e) => setSystemSlug(e.target.value)}
              className="mt-1 min-h-[38px] border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-xs"
            >
              <option value="all">All Systems</option>
              {systems.map((s) => (
                <option key={s.id} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="progressStateFilter"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#5C586E]"
            >
              State
            </label>
            <select
              id="progressStateFilter"
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              className="mt-1 min-h-[38px] border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-xs"
            >
              <option value="all">All States</option>
              {SYSTEM_LESSON_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {SYSTEM_LESSON_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </div>

          <label className="flex min-h-[38px] items-center gap-2 border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-xs font-semibold text-[#0E0B1F]">
            <input
              type="checkbox"
              checked={overdueOnly}
              onChange={(e) => setOverdueOnly(e.target.checked)}
              className="h-4 w-4 accent-[#B91C1C]"
            />
            <span>Overdue Only</span>
          </label>
        </div>

        <a
          href={exportHref}
          className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Export CSV ({filtered.length})</span>
        </a>
      </div>

      {/* Table */}
      <div className="overflow-x-auto border border-[#DDD9CF] bg-[#FFFFFF]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#DDD9CF] bg-[#F7F6F2] font-mono text-[11px] uppercase text-[#5C586E]">
            <tr>
              <th className="px-3 py-2.5">Driver</th>
              <th className="px-3 py-2.5">Terminal</th>
              <th className="px-3 py-2.5">System</th>
              <th className="px-3 py-2.5">Ver</th>
              <th className="px-3 py-2.5">State</th>
              <th className="px-3 py-2.5">Due</th>
              <th className="px-3 py-2.5">Expires</th>
              <th className="px-3 py-2.5">Practical Verifier</th>
              <th className="px-3 py-2.5">Verified At</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DDD9CF]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-sm text-[#5C586E]">
                  No system lesson progress rows match the selected filters.
                </td>
              </tr>
            ) : (
              filtered.map((row) => (
                <tr key={row.progressId} className="hover:bg-[#F7F6F2]">
                  <td className="px-3 py-2.5 font-semibold text-[#0E0B1F]">{row.driverName}</td>
                  <td className="px-3 py-2.5 text-[#5C586E]">{row.terminalName}</td>
                  <td className="px-3 py-2.5 font-medium text-[#0E0B1F]">{row.systemName}</td>
                  <td className="px-3 py-2.5 font-mono text-[#5C586E]">v{row.lessonVersion}</td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-block border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${statusBadgeStyle(
                        row.status
                      )}`}
                    >
                      {SYSTEM_LESSON_STATUS_LABELS[row.status]}
                    </span>
                    {row.isOverdue && (
                      <span className="ml-1.5 font-mono text-[10px] font-bold uppercase text-[#B91C1C]">
                        Overdue
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[#5C586E]">{formatDateCell(row.dueAt)}</td>
                  <td className="px-3 py-2.5 font-mono text-[#5C586E]">
                    {formatDateCell(row.expiresAt)}
                  </td>
                  <td className="px-3 py-2.5 text-[#5C586E]">
                    {row.practicalVerifiedByName || '—'}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[#5C586E]">
                    {formatDateCell(row.practicalVerifiedAt)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
