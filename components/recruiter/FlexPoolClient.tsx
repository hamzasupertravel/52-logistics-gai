'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_BADGE_CLASSES,
  APPLICATION_STATUS_LABELS,
  type ApplicationStatus,
} from '@/lib/domain/rules';
import { FLEX_DAYS } from '@/lib/recruiting/validation';

export interface FlexTerminalOption {
  id: string;
  code: string;
  name: string;
  city: string;
  state: string;
  is_active: boolean;
}

export interface FlexPoolRow {
  id: string;
  reference_number: string;
  applicant_name: string;
  email: string;
  mobile_phone: string;
  status: ApplicationStatus;
  terminal_id?: string | null;
  assigned_terminal_name?: string | null;
  flex_preferred_terminal: string;
  flex_days_available: string[];
  flex_preferred_hours: string;
  flex_restrictions: string;
  flex_notes: string;
  fedex_id_status: string;
  fedex_id_number?: string | null;
  flex_approved_at: string | null;
  submitted_at: string | null;
}

const FEDEX_ID_LABELS: Record<string, string> = {
  active: 'Active FedEx ID',
  expired_or_former: 'Expired / Former FedEx ID',
  none: 'No FedEx ID (First Advantage & FedEx approval needed)',
  unsure: 'Unsure',
};

export function FlexPoolClient({
  rows,
  terminals = [],
  canApproveFlex,
}: {
  rows: FlexPoolRow[];
  terminals?: FlexTerminalOption[];
  canApproveFlex: boolean;
}) {
  const router = useRouter();
  const [terminalPref, setTerminalPref] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [dayFilter, setDayFilter] = useState<string>('all');
  const [fedexFilter, setFedexFilter] = useState<string>('all');
  const [approvalFilter, setApprovalFilter] = useState<'all' | 'approved' | 'pending'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) {
        return false;
      }
      if (terminalPref !== 'all' && row.flex_preferred_terminal !== terminalPref) {
        return false;
      }
      if (dayFilter !== 'all' && !row.flex_days_available.includes(dayFilter)) {
        return false;
      }
      if (fedexFilter !== 'all' && row.fedex_id_status !== fedexFilter) {
        return false;
      }
      if (approvalFilter === 'approved' && !row.flex_approved_at) return false;
      if (approvalFilter === 'pending' && row.flex_approved_at) return false;
      return true;
    });
  }, [rows, statusFilter, terminalPref, dayFilter, fedexFilter, approvalFilter]);

  async function toggleApproval(row: FlexPoolRow, approve: boolean) {
    setBusyId(row.id);
    try {
      const res = await fetch(`/api/recruiter/applications/${row.id}/flex-approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          approved: approve,
          reason: approve
            ? 'Approved for Flex Driver Pool availability roster.'
            : 'Flex Driver Pool approval revoked.',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Action failed.');
      toast.success(
        approve
          ? `${row.applicant_name} approved for Flex Driver Pool.`
          : `Approval revoked for ${row.applicant_name}.`
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update Flex approval.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
            Preferred Terminal
          </label>
          <select
            value={terminalPref}
            onChange={(e) => setTerminalPref(e.target.value)}
            className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 text-xs"
          >
            <option value="all">All Preferences</option>
            {terminals.length > 0 ? (
              terminals.map((t) => (
                <option key={t.id} value={t.code}>
                  {t.name} ({t.city}) {!t.is_active ? '— Inactive' : ''}
                </option>
              ))
            ) : (
              <>
                <option value="170">Terminal 170 — Harrisburg (Lewisberry)</option>
                <option value="176">Terminal 176 — East Harrisburg (Middletown)</option>
              </>
            )}
            <option value="either">Any Active Terminal (Legacy Either)</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
            Pipeline Status
          </label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 text-xs"
          >
            <option value="all">All Statuses</option>
            {APPLICATION_STATUSES.map((st) => (
              <option key={st} value={st}>
                {APPLICATION_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
            Available Day
          </label>
          <select
            value={dayFilter}
            onChange={(e) => setDayFilter(e.target.value)}
            className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 text-xs"
          >
            <option value="all">Any Day (Sun–Sat)</option>
            {FLEX_DAYS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
            FedEx ID Status
          </label>
          <select
            value={fedexFilter}
            onChange={(e) => setFedexFilter(e.target.value)}
            className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 text-xs"
          >
            <option value="all">All FedEx ID States</option>
            <option value="active">Active FedEx ID</option>
            <option value="expired_or_former">Expired / Former</option>
            <option value="none">No FedEx ID</option>
            <option value="unsure">Unsure</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase text-[#5C586E]">
            Pool Approval Status
          </label>
          <select
            value={approvalFilter}
            onChange={(e) => setApprovalFilter(e.target.value as 'all' | 'approved' | 'pending')}
            className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 text-xs"
          >
            <option value="all">All ({rows.length})</option>
            <option value="pending">Pending Management Approval</option>
            <option value="approved">Approved Flex Pool</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 text-sm text-[#5C586E]">
          No Flex Driver applications match the selected filters.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((row) => (
            <div
              key={row.id}
              className="border border-[#DDD9CF] bg-[#FFFFFF] p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[#200C78]">
                    {row.reference_number}
                  </span>
                  <h2 className="text-base font-bold text-[#0E0B1F]">{row.applicant_name}</h2>
                  {row.flex_approved_at ? (
                    <span className="inline-flex items-center gap-1 border border-[#15803D]/30 bg-[#DCFCE7] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#14532D]">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Approved Flex Driver
                    </span>
                  ) : (
                    <span className="border border-[#B45309]/40 bg-[#FEF3C7] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#92400E]">
                      Pending Flex Approval
                    </span>
                  )}
                </div>

                <p className="flex flex-wrap items-center gap-1.5 text-xs text-[#5C586E]">
                  <span>
                    {row.email} {row.mobile_phone ? `· ${row.mobile_phone}` : ''} · Pipeline:
                  </span>
                  <span
                    className={`inline-block border px-2 py-0.5 text-[11px] font-semibold ${APPLICATION_STATUS_BADGE_CLASSES[row.status] || 'border-[#DDD9CF] bg-[#F7F6F2] text-[#0E0B1F]'}`}
                  >
                    {APPLICATION_STATUS_LABELS[row.status] || row.status}
                  </span>
                </p>

                <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#0E0B1F]">
                  <span>
                    <strong>Assignment Model:</strong>{' '}
                    {row.flex_preferred_terminal === 'either'
                      ? 'Legacy pref: Any Active Terminal'
                      : row.flex_preferred_terminal
                        ? `Legacy pref: Terminal ${row.flex_preferred_terminal}`
                        : 'No assigned terminal (Driver Portal shifts once approved)'}
                    {row.assigned_terminal_name ? ` (${row.assigned_terminal_name})` : ''}
                  </span>
                  {row.flex_days_available.length > 0 && (
                    <span>
                      <strong>Legacy Days:</strong> {row.flex_days_available.join(', ')}
                    </span>
                  )}
                  <span>
                    <strong>FedEx ID:</strong>{' '}
                    {FEDEX_ID_LABELS[row.fedex_id_status] || row.fedex_id_status}
                    {row.fedex_id_number ? ` (#${row.fedex_id_number})` : ''}
                  </span>
                  {row.flex_preferred_hours && (
                    <span>
                      <strong>Legacy Hours:</strong> {row.flex_preferred_hours}
                    </span>
                  )}
                </div>

                {(row.flex_restrictions || row.flex_notes) && (
                  <p className="text-xs text-[#5C586E]">
                    {row.flex_restrictions ? `Restrictions: ${row.flex_restrictions}` : ''}
                    {row.flex_restrictions && row.flex_notes ? ' · ' : ''}
                    {row.flex_notes ? `Notes: ${row.flex_notes}` : ''}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Link
                  href={`/recruiter/applications/${row.id}`}
                  className="inline-flex min-h-[38px] items-center border border-[#0E0B1F] px-3 py-1.5 text-xs font-bold uppercase text-[#0E0B1F] hover:bg-[#F7F6F2]"
                >
                  Open Full Review
                </Link>
                {canApproveFlex && (
                  <button
                    type="button"
                    disabled={busyId === row.id}
                    onClick={() => toggleApproval(row, !row.flex_approved_at)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 px-3 py-1.5 text-xs font-bold uppercase text-[#FFFFFF] disabled:opacity-60 ${
                      row.flex_approved_at
                        ? 'bg-[#5C586E] hover:bg-[#3F3B52]'
                        : 'bg-[#200C78] hover:bg-[#160755]'
                    }`}
                  >
                    {busyId === row.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {row.flex_approved_at ? 'Revoke Flex Approval' : 'Approve Flex Driver'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
