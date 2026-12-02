'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, FileSpreadsheet } from 'lucide-react';
import { APPLICATION_STATUSES, APPLICATION_STATUS_LABELS } from '@/lib/domain/rules';
import type { AdminReportResult, AdminReportType } from '@/lib/admin/reports';

const REPORT_TABS: Array<{ type: AdminReportType; shortLabel: string }> = [
  { type: 'applications', shortLabel: 'Completed Applications' },
  { type: 'recruiter_processing', shortLabel: 'Recruiter Processing Time' },
  { type: 'fadv_handoffs', shortLabel: 'First Advantage Cadence' },
  { type: 'academy_completion', shortLabel: 'Academy Completion' },
  { type: 'overdue_compliance', shortLabel: 'Overdue Compliance' },
];

export interface ReportTerminalOption {
  id: string;
  code: string;
  name: string;
  city: string;
  state: string;
  is_active?: boolean;
}

export function ReportsClient({
  reports,
  terminals,
  selectedTerminalId,
  selectedStatus,
}: {
  reports: Record<AdminReportType, AdminReportResult>;
  terminals: ReportTerminalOption[];
  selectedTerminalId: string;
  selectedStatus: string;
}) {
  const router = useRouter();
  const [activeType, setActiveType] = useState<AdminReportType>('applications');
  const active = reports[activeType];
  const terminalQuery = selectedTerminalId
    ? `&terminalId=${encodeURIComponent(selectedTerminalId)}`
    : '';
  const statusQuery = selectedStatus ? `&status=${encodeURIComponent(selectedStatus)}` : '';
  const exportFilterQuery = `${terminalQuery}${statusQuery}`;

  function pushFilters(nextTerminalId: string, nextStatus: string) {
    const params = new URLSearchParams();
    if (nextTerminalId) params.set('terminalId', nextTerminalId);
    if (nextStatus) params.set('status', nextStatus);
    const qs = params.toString();
    router.push(qs ? `/admin/reports?${qs}` : '/admin/reports');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-2">
        <div className="flex flex-wrap gap-1.5">
          {REPORT_TABS.map((tab) => {
            const isCurrent = tab.type === activeType;
            return (
              <button
                key={tab.type}
                type="button"
                onClick={() => setActiveType(tab.type)}
                className={`min-h-[40px] px-3.5 py-2 text-xs font-bold transition-colors ${
                  isCurrent
                    ? 'bg-[#200C78] text-[#F7F6F2]'
                    : 'text-[#0E0B1F] hover:bg-[#F7F6F2]'
                }`}
              >
                {tab.shortLabel}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 px-2">
          <div className="flex items-center gap-2">
            <label htmlFor="reports-terminal-filter" className="text-xs font-semibold text-[#5C586E]">
              Terminal:
            </label>
            <select
              id="reports-terminal-filter"
              value={selectedTerminalId}
              onChange={(e) => pushFilters(e.target.value, selectedStatus)}
              className="min-h-[36px] border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1 text-xs text-[#0E0B1F]"
            >
              <option value="">All Terminals</option>
              {terminals.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.city}, {t.state}){t.is_active === false ? ' (Inactive)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="reports-status-filter" className="text-xs font-semibold text-[#5C586E]">
              Status:
            </label>
            <select
              id="reports-status-filter"
              value={selectedStatus}
              onChange={(e) => pushFilters(selectedTerminalId, e.target.value)}
              className="min-h-[36px] border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1 text-xs text-[#0E0B1F]"
            >
              <option value="">All Statuses</option>
              {activeType === 'academy_completion' ? (
                <>
                  <option value="active">Driver: Active</option>
                  <option value="invited">Driver: Invited</option>
                  <option value="inactive_disabled">Driver: Inactive / Disabled</option>
                </>
              ) : (
                APPLICATION_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {APPLICATION_STATUS_LABELS[st]}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      </div>

      <section className="border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="flex flex-col gap-4 border-b border-[#DDD9CF] p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-[#0E0B1F]">{active.title}</h2>
            <p className="mt-1 text-xs text-[#5C586E]">{active.description}</p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <a
              href={`/api/admin/reports?type=${active.type}&format=csv${exportFilterQuery}`}
              className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#200C78] bg-[#FFFFFF] px-3.5 py-2 text-xs font-bold uppercase text-[#200C78] hover:bg-[#F7F6F2]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </a>
            <a
              href={`/api/admin/reports?type=${active.type}&format=pdf${exportFilterQuery}`}
              className="inline-flex min-h-[40px] items-center gap-1.5 bg-[#200C78] px-3.5 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export PDF</span>
            </a>
          </div>
        </div>

        <div className="grid gap-4 border-b border-[#DDD9CF] bg-[#F7F6F2] px-6 py-4 sm:grid-cols-3">
          {active.highlights.map((h) => (
            <div key={h.label}>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5C586E]">
                {h.label}
              </p>
              <p className="mt-0.5 font-mono text-xl font-bold text-[#200C78] tabular-nums">
                {h.value}
              </p>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto">
          {active.rows.length === 0 ? (
            <p className="p-6 text-sm text-[#5C586E]">
              No matching records found for this report yet.
            </p>
          ) : (
            <table className="min-w-full divide-y divide-[#DDD9CF] text-left text-xs">
              <thead className="bg-[#F7F6F2] text-[#5C586E]">
                <tr>
                  {active.columns.map((col) => (
                    <th key={col} className="px-4 py-3 font-semibold uppercase">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDD9CF]">
                {active.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-4 py-3 font-mono text-[#0E0B1F] tabular-nums">
                        {String(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
