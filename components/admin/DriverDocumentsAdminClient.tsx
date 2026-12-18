'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS,
  DRIVER_DOCUMENT_STATUS_LABELS,
  type DocumentCategory,
  type DocumentRequirementScope,
  type DriverDocumentStatus,
} from '@/lib/compliance/documents';
import type {
  AdminDocumentRequirementRow,
  AdminDocumentTypeRow,
  AdminDriverDocumentRow,
  AdminDriverOption,
  AdminTerminalOption,
} from '@/lib/compliance/documents-server';
import { DriverDocumentReviewDialog } from '@/components/admin/DriverDocumentReviewDialog';
import { ExpiringDocumentsTab } from '@/components/admin/ExpiringDocumentsTab';

type TabKey = 'queue' | 'all' | 'expiring' | 'types' | 'requirements';

interface DriverDocumentsAdminClientProps {
  initialTab?: TabKey;
  initialDriverId?: string;
  initialQueue: {
    items: AdminDriverDocumentRow[];
    total: number;
    pendingCount: number;
    page: number;
    pageSize: number;
  };
  initialTypes: AdminDocumentTypeRow[];
  initialRequirements: AdminDocumentRequirementRow[];
  drivers: AdminDriverOption[];
  terminals: AdminTerminalOption[];
  authorizedManagement: boolean;
  currentUserId: string;
}

function statusBadgeClasses(status: DriverDocumentStatus): string {
  switch (status) {
    case 'verified':
      return 'border-[#15803D]/30 bg-[#DCFCE7] text-[#15803D]';
    case 'pending_review':
      return 'border-[#B45309]/30 bg-[#FEF3C7] text-[#92400E]';
    case 'rejected':
      return 'border-[#B91C1C]/30 bg-[#FEE2E2] text-[#7F1D1D]';
    case 'superseded':
    default:
      return 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]';
  }
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function formatRequirementTarget(req: AdminDocumentRequirementRow): string {
  if (req.scope === 'all') return 'All drivers';
  if (req.scope === 'flex') return 'Flex drivers';
  if (req.scope === 'terminal') {
    return req.terminalName || (req.terminalCode ? `Terminal ${req.terminalCode}` : 'Terminal');
  }
  return req.driverName || req.driverEmail || 'Specific driver';
}

export function DriverDocumentsAdminClient({
  initialTab = 'queue',
  initialDriverId = '',
  initialQueue,
  initialTypes,
  initialRequirements,
  drivers,
  terminals,
  authorizedManagement,
  currentUserId,
}: DriverDocumentsAdminClientProps) {
  const [activeTab, setActiveTab] = useState<TabKey>(initialTab);
  const [pendingCount, setPendingCount] = useState(initialQueue.pendingCount);

  // Review Queue state
  const [queueItems, setQueueItems] = useState<AdminDriverDocumentRow[]>(initialQueue.items);
  const [queuePage, setQueuePage] = useState(initialQueue.page);
  const [queueTotal, setQueueTotal] = useState(initialQueue.total);
  const [queueLoading, setQueueLoading] = useState(false);

  // All Documents state
  const [allItems, setAllItems] = useState<AdminDriverDocumentRow[]>([]);
  const [allTotal, setAllTotal] = useState(0);
  const [allPage, setAllPage] = useState(1);
  const [allLoadedKey, setAllLoadedKey] = useState<string | null>(null);
  const [allRefreshNonce, setAllRefreshNonce] = useState(0);
  const [filterDriverId, setFilterDriverId] = useState(initialDriverId);
  const [filterTypeKey, setFilterTypeKey] = useState('');
  const [filterStatus, setFilterStatus] = useState<
    'all' | 'pending_review' | 'verified' | 'rejected' | 'superseded'
  >('all');
  const currentAllQueryKey = `${allPage}|${filterDriverId}|${filterTypeKey}|${filterStatus}|${allRefreshNonce}`;
  const allLoading = activeTab === 'all' && allLoadedKey !== currentAllQueryKey;

  // Review dialog state
  const [reviewDoc, setReviewDoc] = useState<AdminDriverDocumentRow | null>(null);

  // Document Types state
  const [docTypes, setDocTypes] = useState<AdminDocumentTypeRow[]>(initialTypes);
  const [typeEditorOpen, setTypeEditorOpen] = useState(false);
  const [editingType, setEditingType] = useState<AdminDocumentTypeRow | null>(null);
  const [typeKey, setTypeKey] = useState('');
  const [typeName, setTypeName] = useState('');
  const [typeCategory, setTypeCategory] = useState<DocumentCategory>('other');
  const [typeDescription, setTypeDescription] = useState('');
  const [typeRequiresIssueDate, setTypeRequiresIssueDate] = useState(false);
  const [typeRequiresExpiry, setTypeRequiresExpiry] = useState(false);
  const [typeMandatory, setTypeMandatory] = useState(false);
  const [typeActive, setTypeActive] = useState(true);
  const [typeSortOrder, setTypeSortOrder] = useState(100);
  const [typeBusy, setTypeBusy] = useState(false);
  const [typeError, setTypeError] = useState<string | null>(null);
  const [pendingDeactivateConfirm, setPendingDeactivateConfirm] = useState<number | null>(null);

  // Requirements state
  const [requirements, setRequirements] = useState<AdminDocumentRequirementRow[]>(initialRequirements);
  const [reqTypeId, setReqTypeId] = useState(initialTypes.find((t) => t.active)?.id || '');
  const [reqScope, setReqScope] = useState<DocumentRequirementScope>('all');
  const [reqTerminalId, setReqTerminalId] = useState(terminals[0]?.id || '');
  const [reqDriverId, setReqDriverId] = useState(drivers[0]?.id || '');
  const [reqBusy, setReqBusy] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);

  const loadQueue = useCallback(async (page: number) => {
    setQueueLoading(true);
    try {
      const res = await fetch(`/api/admin/driver-documents?status=pending_review&page=${page}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to load review queue.');
      setQueueItems(json.items || []);
      setQueueTotal(json.total ?? 0);
      setPendingCount(json.pendingCount ?? 0);
      setQueuePage(json.page ?? page);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load review queue.');
    } finally {
      setQueueLoading(false);
    }
  }, []);

  const refreshTypes = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/document-types');
      const json = await res.json();
      if (res.ok) {
        setDocTypes(json.documentTypes || []);
      }
    } catch {
      // handled gracefully
    }
  }, []);

  const refreshRequirements = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/document-requirements');
      const json = await res.json();
      if (res.ok) {
        setRequirements(json.requirements || []);
      }
    } catch {
      // handled gracefully
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'all') return;
    const controller = new AbortController();
    const sp = new URLSearchParams({
      status: filterStatus,
      page: String(allPage),
    });
    if (filterDriverId) sp.set('driverId', filterDriverId);
    if (filterTypeKey) sp.set('typeKey', filterTypeKey);

    fetch(`/api/admin/driver-documents?${sp.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Unable to load documents.');
        if (controller.signal.aborted) return;
        setAllItems(json.items || []);
        setAllTotal(json.total ?? 0);
        setPendingCount(json.pendingCount ?? 0);
        setAllPage(json.page ?? allPage);
        setAllLoadedKey(currentAllQueryKey);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setAllLoadedKey(currentAllQueryKey);
        toast.error(err instanceof Error ? err.message : 'Unable to load documents.');
      });

    return () => controller.abort();
  }, [activeTab, allPage, filterDriverId, filterTypeKey, filterStatus, currentAllQueryKey]);

  function openCreateType() {
    setEditingType(null);
    setTypeKey('');
    setTypeName('');
    setTypeCategory('other');
    setTypeDescription('');
    setTypeRequiresIssueDate(false);
    setTypeRequiresExpiry(false);
    setTypeMandatory(false);
    setTypeActive(true);
    setTypeSortOrder(100);
    setTypeError(null);
    setPendingDeactivateConfirm(null);
    setTypeEditorOpen(true);
  }

  function openEditType(t: AdminDocumentTypeRow) {
    setEditingType(t);
    setTypeKey(t.key);
    setTypeName(t.name);
    setTypeCategory(t.category);
    setTypeDescription(t.description);
    setTypeRequiresIssueDate(t.requiresIssueDate);
    setTypeRequiresExpiry(t.requiresExpiry);
    setTypeMandatory(t.mandatoryQualification);
    setTypeActive(t.active);
    setTypeSortOrder(t.sortOrder);
    setTypeError(null);
    setPendingDeactivateConfirm(null);
    setTypeEditorOpen(true);
  }

  async function saveDocumentType(deactivateRequirements = false) {
    if (!authorizedManagement) return;
    setTypeBusy(true);
    setTypeError(null);
    try {
      if (editingType) {
        const res = await fetch('/api/admin/document-types', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: editingType.id,
            name: typeName.trim(),
            category: typeCategory,
            description: typeDescription.trim(),
            requiresIssueDate: typeRequiresIssueDate,
            requiresExpiry: typeMandatory ? true : typeRequiresExpiry,
            mandatoryQualification: typeMandatory,
            active: typeActive,
            sortOrder: Number(typeSortOrder) || 100,
            deactivateRequirements,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          if (res.status === 409 && typeof json.activeRequirementCount === 'number') {
            setPendingDeactivateConfirm(json.activeRequirementCount);
          }
          setTypeError(json.error || 'Unable to update document type.');
          return;
        }
        toast.success('Document type updated.');
      } else {
        const res = await fetch('/api/admin/document-types', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            key: typeKey.trim().toLowerCase(),
            name: typeName.trim(),
            category: typeCategory,
            description: typeDescription.trim(),
            requiresIssueDate: typeRequiresIssueDate,
            requiresExpiry: typeMandatory ? true : typeRequiresExpiry,
            mandatoryQualification: typeMandatory,
            active: typeActive,
            sortOrder: Number(typeSortOrder) || 100,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          setTypeError(json.error || 'Unable to create document type.');
          return;
        }
        toast.success('Document type created.');
      }
      setTypeEditorOpen(false);
      setPendingDeactivateConfirm(null);
      await Promise.all([refreshTypes(), refreshRequirements()]);
    } catch (err) {
      setTypeError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setTypeBusy(false);
    }
  }

  async function handleAssignRequirement() {
    if (!authorizedManagement) return;
    setReqBusy(true);
    setReqError(null);
    try {
      const payload: Record<string, unknown> = {
        documentTypeId: reqTypeId,
        scope: reqScope,
      };
      if (reqScope === 'terminal') payload.terminalId = reqTerminalId;
      if (reqScope === 'driver') payload.driverId = reqDriverId;

      const res = await fetch('/api/admin/document-requirements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setReqError(json.error || 'Unable to assign requirement.');
        return;
      }
      toast.success(
        json.alreadyAssigned
          ? 'That requirement is already active.'
          : 'Requirement assigned.'
      );
      await Promise.all([refreshRequirements(), refreshTypes()]);
    } catch (err) {
      setReqError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setReqBusy(false);
    }
  }

  async function handleRemoveRequirement(id: string) {
    if (!authorizedManagement) return;
    setReqBusy(true);
    setReqError(null);
    try {
      const res = await fetch(`/api/admin/document-requirements?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) {
        setReqError(json.error || 'Unable to remove requirement.');
        return;
      }
      toast.success('Requirement removed.');
      await Promise.all([refreshRequirements(), refreshTypes()]);
    } catch (err) {
      setReqError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setReqBusy(false);
    }
  }

  function handleReviewed() {
    void loadQueue(queuePage);
    if (activeTab === 'all') {
      setAllRefreshNonce((n) => n + 1);
    }
  }

  const queuePages = Math.max(1, Math.ceil(queueTotal / 25));
  const allPages = Math.max(1, Math.ceil(allTotal / 25));
  const activeTypes = docTypes.filter((t) => t.active);

  return (
    <div className="space-y-6">
      {!authorizedManagement && (
        <div className="flex items-start gap-2.5 border border-[#B45309]/40 bg-[#FEF3C7] p-4 text-xs text-[#92400E]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold">Needs authorized management</p>
            <p className="mt-0.5">
              You have read-only access to the Driver Documents queue, document types, and
              requirements. Verifying, rejecting, creating/editing types, and changing requirements
              require an active administrator marked as authorized management.
            </p>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Driver documents management sections"
        className="flex flex-wrap gap-1 border-b border-[#DDD9CF]"
      >
        {(
          [
            { key: 'queue', label: 'Review queue', count: pendingCount },
            { key: 'expiring', label: 'Expiring documents' },
            { key: 'all', label: 'All documents' },
            { key: 'types', label: 'Document types' },
            { key: 'requirements', label: 'Requirements' },
          ] as Array<{ key: TabKey; label: string; count?: number }>
        ).map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex min-h-[42px] items-center gap-2 border-b-2 px-4 py-2 text-xs font-bold uppercase tracking-wider transition-colors ${
                isActive
                  ? 'border-[#F4640C] bg-[#FFFFFF] text-[#200C78]'
                  : 'border-transparent text-[#5C586E] hover:text-[#0E0B1F]'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`inline-flex min-w-[22px] items-center justify-center px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                    tab.count > 0
                      ? 'bg-[#F4640C] text-[#0E0B1F]'
                      : 'bg-[#E5E2D9] text-[#5C586E]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Review queue */}
      {activeTab === 'queue' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#5C586E]">
              Pending submissions ordered oldest first ({queueTotal} waiting).
            </p>
            <button
              type="button"
              onClick={() => loadQueue(queuePage)}
              disabled={queueLoading}
              className="inline-flex min-h-[36px] items-center gap-1.5 border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0E0B1F] hover:bg-[#F7F6F2]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${queueLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>

          {queueItems.length === 0 ? (
            <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-8 text-center">
              <CheckCircle2 className="mx-auto h-7 w-7 text-[#15803D]" aria-hidden="true" />
              <p className="mt-2 text-sm font-bold text-[#0E0B1F]">Review queue is clear</p>
              <p className="mt-1 text-xs text-[#5C586E]">
                No driver documents are waiting for management review right now.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-[#DDD9CF] bg-[#FFFFFF]">
              <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                <thead className="border-b border-[#DDD9CF] bg-[#F7F6F2] text-[11px] uppercase tracking-wider text-[#5C586E]">
                  <tr>
                    <th className="px-4 py-3 font-bold">Driver</th>
                    <th className="px-4 py-3 font-bold">Terminal</th>
                    <th className="px-4 py-3 font-bold">Document</th>
                    <th className="px-4 py-3 font-bold">Entered Expiry</th>
                    <th className="px-4 py-3 font-bold">Submitted</th>
                    <th className="px-4 py-3 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DDD9CF]">
                  {queueItems.map((item) => (
                    <tr key={item.id} className="hover:bg-[#F7F6F2]/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <Link
                            href={`/admin/drivers/${item.driverId}/documents`}
                            className="font-bold text-[#200C78] hover:underline"
                          >
                            {item.driverName}
                          </Link>
                          {item.isFlex && (
                            <span className="border border-[#200C78]/30 bg-[#200C78]/10 px-1 py-0.5 font-mono text-[9px] font-bold uppercase text-[#200C78]">
                              Flex
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[11px] text-[#5C586E]">{item.driverEmail}</p>
                      </td>
                      <td className="px-4 py-3 text-[#5C586E]">
                        {item.isFlex ? 'Flex (multi-terminal)' : item.terminalName}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0E0B1F]">
                          {item.documentTypeName}{' '}
                          <span className="font-mono text-[11px] text-[#5C586E]">
                            v{item.version}
                          </span>
                        </p>
                        {item.currentVerifiedDocument && (
                          <p className="mt-0.5 text-[11px] font-medium text-[#200C78]">
                            Replacement · Current v{item.currentVerifiedDocument.version} expires{' '}
                            {item.currentVerifiedDocument.expirationDate || 'N/A'}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#0E0B1F]">
                        {item.expirationDate || '—'}
                      </td>
                      <td className="px-4 py-3 text-[#5C586E]">
                        {formatDateTime(item.uploadedAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <a
                            href={`/api/admin/driver-documents/${item.id}/file?inline=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[34px] items-center gap-1 border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#0E0B1F] hover:bg-[#F7F6F2]"
                          >
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            <span>View</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => setReviewDoc(item)}
                            className="inline-flex min-h-[34px] items-center gap-1 bg-[#200C78] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755]"
                          >
                            <span>Review</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {queuePages > 1 && (
            <div className="flex items-center justify-between text-xs text-[#5C586E]">
              <span>
                Page {queuePage} of {queuePages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={queuePage <= 1 || queueLoading}
                  onClick={() => loadQueue(queuePage - 1)}
                  className="min-h-[34px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1 font-semibold disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={queuePage >= queuePages || queueLoading}
                  onClick={() => loadQueue(queuePage + 1)}
                  className="min-h-[34px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1 font-semibold disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Expiring documents */}
      {activeTab === 'expiring' && (
        <ExpiringDocumentsTab terminals={terminals} docTypes={docTypes} />
      )}

      {/* TAB 3: All documents */}
      {activeTab === 'all' && (
        <div className="space-y-4">
          <div className="grid gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-4 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5C586E]">
                Driver
              </label>
              <select
                aria-label="Filter by driver"
                value={filterDriverId}
                onChange={(e) => {
                  setFilterDriverId(e.target.value);
                  setAllPage(1);
                }}
                className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1.5 text-xs"
              >
                <option value="">All drivers</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} {d.isFlex ? '(Flex)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5C586E]">
                Document type
              </label>
              <select
                aria-label="Filter by document type"
                value={filterTypeKey}
                onChange={(e) => {
                  setFilterTypeKey(e.target.value);
                  setAllPage(1);
                }}
                className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1.5 text-xs"
              >
                <option value="">All types</option>
                {docTypes.map((t) => (
                  <option key={t.id} value={t.key}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5C586E]">
                Status
              </label>
              <select
                aria-label="Filter by status"
                value={filterStatus}
                onChange={(e) => {
                  setFilterStatus(
                    e.target.value as
                      | 'all'
                      | 'pending_review'
                      | 'verified'
                      | 'rejected'
                      | 'superseded'
                  );
                  setAllPage(1);
                }}
                className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1.5 text-xs"
              >
                <option value="all">All statuses</option>
                <option value="pending_review">Pending Review</option>
                <option value="verified">Verified</option>
                <option value="rejected">Rejected</option>
                <option value="superseded">Superseded</option>
              </select>
            </div>
          </div>

          {allLoading ? (
            <p className="text-xs text-[#5C586E]">Loading documents...</p>
          ) : allItems.length === 0 ? (
            <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-8 text-center">
              <FileText className="mx-auto h-7 w-7 text-[#5C586E]" aria-hidden="true" />
              <p className="mt-2 text-sm font-bold text-[#0E0B1F]">No matching documents</p>
              <p className="mt-1 text-xs text-[#5C586E]">
                Adjust the filters above to see more records.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-[#DDD9CF] bg-[#FFFFFF]">
              <table className="w-full min-w-[860px] border-collapse text-left text-xs">
                <thead className="border-b border-[#DDD9CF] bg-[#F7F6F2] text-[11px] uppercase tracking-wider text-[#5C586E]">
                  <tr>
                    <th className="px-4 py-3 font-bold">Driver</th>
                    <th className="px-4 py-3 font-bold">Document</th>
                    <th className="px-4 py-3 font-bold">Status</th>
                    <th className="px-4 py-3 font-bold">Expiry</th>
                    <th className="px-4 py-3 font-bold">Uploaded</th>
                    <th className="px-4 py-3 font-bold">Reviewer</th>
                    <th className="px-4 py-3 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DDD9CF]">
                  {allItems.map((item) => (
                    <tr key={item.id} className="hover:bg-[#F7F6F2]/70">
                      <td className="px-4 py-3">
                        <Link
                          href={`/admin/drivers/${item.driverId}/documents`}
                          className="font-bold text-[#200C78] hover:underline"
                        >
                          {item.driverName}
                        </Link>
                        <p className="text-[11px] text-[#5C586E]">
                          {item.isFlex ? 'Flex' : item.terminalName}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-semibold text-[#0E0B1F]">{item.documentTypeName}</span>{' '}
                        <span className="font-mono text-[11px] text-[#5C586E]">v{item.version}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${statusBadgeClasses(
                            item.status
                          )}`}
                        >
                          {DRIVER_DOCUMENT_STATUS_LABELS[item.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[#0E0B1F]">
                        {item.expirationDate || '—'}
                      </td>
                      <td className="px-4 py-3 text-[#5C586E]">
                        {formatDateTime(item.uploadedAt)}
                      </td>
                      <td className="px-4 py-3 text-[#5C586E]">{item.reviewerName || '—'}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <a
                            href={`/api/admin/driver-documents/${item.id}/file?inline=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[34px] items-center gap-1 border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#0E0B1F] hover:bg-[#F7F6F2]"
                          >
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            <span>View</span>
                          </a>
                          {item.status === 'pending_review' && (
                            <button
                              type="button"
                              onClick={() => setReviewDoc(item)}
                              className="min-h-[34px] bg-[#200C78] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755]"
                            >
                              Review
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {allPages > 1 && (
            <div className="flex items-center justify-between text-xs text-[#5C586E]">
              <span>
                Showing page {allPage} of {allPages} ({allTotal} total)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={allPage <= 1 || allLoading}
                  onClick={() => setAllPage((p) => p - 1)}
                  className="min-h-[34px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1 font-semibold disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={allPage >= allPages || allLoading}
                  onClick={() => setAllPage((p) => p + 1)}
                  className="min-h-[34px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1 font-semibold disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Document types */}
      {activeTab === 'types' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#5C586E]">
              Manage the document catalog drivers can upload. Keys cannot be changed after creation.
            </p>
            <button
              type="button"
              disabled={!authorizedManagement}
              onClick={openCreateType}
              className="inline-flex min-h-[38px] items-center gap-2 bg-[#200C78] px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add document type</span>
            </button>
          </div>

          <div className="overflow-x-auto border border-[#DDD9CF] bg-[#FFFFFF]">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead className="border-b border-[#DDD9CF] bg-[#F7F6F2] text-[11px] uppercase tracking-wider text-[#5C586E]">
                <tr>
                  <th className="px-4 py-3 font-bold">Name &amp; Key</th>
                  <th className="px-4 py-3 font-bold">Category</th>
                  <th className="px-4 py-3 font-bold">Rules</th>
                  <th className="px-4 py-3 font-bold">Requirements</th>
                  <th className="px-4 py-3 font-bold">Status</th>
                  <th className="px-4 py-3 font-bold text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDD9CF]">
                {docTypes.map((t) => (
                  <tr key={t.id} className="hover:bg-[#F7F6F2]/70">
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#0E0B1F]">{t.name}</p>
                      <p className="font-mono text-[11px] text-[#5C586E]">{t.key}</p>
                    </td>
                    <td className="px-4 py-3 text-[#5C586E]">
                      {DOCUMENT_CATEGORY_LABELS[t.category] || t.category}
                    </td>
                    <td className="px-4 py-3 space-y-0.5 text-[11px]">
                      {t.requiresIssueDate && <p>Issue date field shown</p>}
                      {t.requiresExpiry ? (
                        <p className="font-semibold text-[#0E0B1F]">Expiration date required</p>
                      ) : (
                        <p className="text-[#5C586E]">No expiration date</p>
                      )}
                      {t.mandatoryQualification && (
                        <p className="font-bold text-[#B91C1C]">Expired means restricted</p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#0E0B1F]">
                      {t.activeRequirementCount} active
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          t.active
                            ? 'border-[#15803D]/30 bg-[#DCFCE7] text-[#15803D]'
                            : 'border-[#DDD9CF] bg-[#F7F6F2] text-[#5C586E]'
                        }`}
                      >
                        {t.active ? 'Active' : 'Hidden'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={!authorizedManagement}
                        onClick={() => openEditType(t)}
                        className="min-h-[34px] border border-[#200C78] bg-[#FFFFFF] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#200C78] hover:bg-[#F7F6F2] disabled:opacity-50"
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {typeEditorOpen && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E0B1F]/70 p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="type-editor-title"
            >
              <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto border-2 border-[#0E0B1F] bg-[#FFFFFF] p-5 space-y-4">
                <h3 id="type-editor-title" className="text-lg font-bold text-[#0E0B1F]">
                  {editingType ? `Edit ${editingType.name}` : 'Create Document Type'}
                </h3>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#5C586E]">
                      Key (lowercase letters, numbers, underscores)
                    </label>
                    <input
                      type="text"
                      value={typeKey}
                      disabled={Boolean(editingType) || typeBusy}
                      onChange={(e) => setTypeKey(e.target.value)}
                      placeholder="e.g. tanker_endorsement"
                      className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 font-mono text-xs disabled:bg-[#F7F6F2]"
                    />
                    {editingType && (
                      <p className="mt-0.5 text-[11px] text-[#5C586E]">
                        Keys are permanent and cannot be changed after creation.
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5C586E]">Display Name</label>
                    <input
                      type="text"
                      maxLength={80}
                      value={typeName}
                      disabled={typeBusy}
                      onChange={(e) => setTypeName(e.target.value)}
                      placeholder="e.g. Tanker Endorsement"
                      className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#5C586E]">Category</label>
                    <select
                      value={typeCategory}
                      disabled={typeBusy}
                      onChange={(e) => setTypeCategory(e.target.value as DocumentCategory)}
                      className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs"
                    >
                      {DOCUMENT_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {DOCUMENT_CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5C586E]">Sort Order</label>
                    <input
                      type="number"
                      min={0}
                      max={9999}
                      value={typeSortOrder}
                      disabled={typeBusy}
                      onChange={(e) => setTypeSortOrder(Number(e.target.value))}
                      className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 font-mono text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5C586E]">
                    Plain-language description for drivers
                  </label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={typeDescription}
                    disabled={typeBusy}
                    onChange={(e) => setTypeDescription(e.target.value)}
                    placeholder="Briefly explain what the driver should photograph or scan."
                    className="mt-1 w-full border border-[#DDD9CF] bg-[#FFFFFF] p-2.5 text-xs"
                  />
                </div>

                <div className="space-y-3 border border-[#DDD9CF] bg-[#F7F6F2] p-3 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={typeRequiresIssueDate}
                      disabled={typeBusy}
                      onChange={(e) => setTypeRequiresIssueDate(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#200C78]"
                    />
                    <span>
                      <strong className="text-[#0E0B1F]">Ask for issue date</strong>
                      <span className="block text-[#5C586E]">
                        Shows an optional issue date field when drivers upload this document.
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={typeMandatory ? true : typeRequiresExpiry}
                      disabled={typeBusy || typeMandatory}
                      onChange={(e) => setTypeRequiresExpiry(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#200C78]"
                    />
                    <span>
                      <strong className="text-[#0E0B1F]">Requires expiration date</strong>
                      <span className="block text-[#5C586E]">
                        Drivers must enter an expiration date before uploading, and reminders track
                        when it is coming due.
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={typeMandatory}
                      disabled={typeBusy}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setTypeMandatory(checked);
                        if (checked) setTypeRequiresExpiry(true);
                      }}
                      className="mt-0.5 h-4 w-4 accent-[#B91C1C]"
                    />
                    <span>
                      <strong className="text-[#7F1D1D]">Expired means restricted</strong>
                      <span className="block text-[#5C586E]">
                        Marks this as a mandatory qualification (such as CDL or DOT Medical Card).
                        Requires an expiration date.
                      </span>
                    </span>
                  </label>

                  {typeMandatory && (
                    <div className="flex items-start gap-2 border border-[#B91C1C]/40 bg-[#FEE2E2] p-2.5 text-[11px] text-[#7F1D1D]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <p>
                        <strong>Warning:</strong> When &ldquo;Expired means restricted&rdquo; is
                        enabled, an expired verified document of this type is flagged as a mandatory
                        qualification lapse that can restrict the driver from service.
                      </p>
                    </div>
                  )}

                  {editingType && (
                    <label className="flex items-start gap-2.5 border-t border-[#DDD9CF] pt-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={typeActive}
                        disabled={typeBusy}
                        onChange={(e) => {
                          setTypeActive(e.target.checked);
                          setPendingDeactivateConfirm(null);
                        }}
                        className="mt-0.5 h-4 w-4 accent-[#200C78]"
                      />
                      <span>
                        <strong className="text-[#0E0B1F]">Active (visible for uploads &amp; requirements)</strong>
                        <span className="block text-[#5C586E]">
                          Uncheck to hide this type. Active requirements must be removed or
                          deactivated together before hiding.
                        </span>
                      </span>
                    </label>
                  )}
                </div>

                {typeError && (
                  <div
                    role="alert"
                    className="border border-[#B91C1C]/40 bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D] space-y-2"
                  >
                    <p>{typeError}</p>
                    {pendingDeactivateConfirm !== null && pendingDeactivateConfirm > 0 && (
                      <button
                        type="button"
                        disabled={typeBusy}
                        onClick={() => saveDocumentType(true)}
                        className="min-h-[34px] bg-[#B91C1C] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#FFFFFF]"
                      >
                        Deactivate {pendingDeactivateConfirm} requirement
                        {pendingDeactivateConfirm === 1 ? '' : 's'} &amp; hide type
                      </button>
                    )}
                  </div>
                )}

                <div className="flex justify-end gap-2 border-t border-[#DDD9CF] pt-3">
                  <button
                    type="button"
                    disabled={typeBusy}
                    onClick={() => setTypeEditorOpen(false)}
                    className="min-h-[38px] border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-1.5 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={typeBusy}
                    onClick={() => saveDocumentType(false)}
                    className="min-h-[38px] bg-[#200C78] px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-50"
                  >
                    {typeBusy ? 'Saving...' : editingType ? 'Save changes' : 'Create type'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Requirements */}
      {activeTab === 'requirements' && (
        <div className="space-y-5">
          <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
              Assign Document Requirement
            </h2>
            <p className="text-xs text-[#5C586E]">
              Assign a document type to all drivers, a specific terminal, Flex drivers, or one
              individual driver. Removing a requirement hides it without deleting history.
            </p>
            <div className="grid gap-3 md:grid-cols-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5C586E]">
                  Document type
                </label>
                <select
                  value={reqTypeId}
                  disabled={!authorizedManagement || reqBusy}
                  onChange={(e) => setReqTypeId(e.target.value)}
                  className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1.5 text-xs disabled:opacity-60"
                >
                  {activeTypes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5C586E]">
                  Applies to
                </label>
                <select
                  value={reqScope}
                  disabled={!authorizedManagement || reqBusy}
                  onChange={(e) => setReqScope(e.target.value as DocumentRequirementScope)}
                  className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1.5 text-xs disabled:opacity-60"
                >
                  <option value="all">All drivers</option>
                  <option value="terminal">Specific terminal</option>
                  <option value="flex">Flex drivers</option>
                  <option value="driver">One driver</option>
                </select>
              </div>
              <div>
                {reqScope === 'terminal' ? (
                  <>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5C586E]">
                      Terminal
                    </label>
                    <select
                      value={reqTerminalId}
                      disabled={!authorizedManagement || reqBusy}
                      onChange={(e) => setReqTerminalId(e.target.value)}
                      className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1.5 text-xs disabled:opacity-60"
                    >
                      {terminals.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </>
                ) : reqScope === 'driver' ? (
                  <>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5C586E]">
                      Driver
                    </label>
                    <select
                      value={reqDriverId}
                      disabled={!authorizedManagement || reqBusy}
                      onChange={(e) => setReqDriverId(e.target.value)}
                      className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-2.5 py-1.5 text-xs disabled:opacity-60"
                    >
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.email})
                        </option>
                      ))}
                    </select>
                  </>
                ) : (
                  <div className="hidden md:block" />
                )}
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={!authorizedManagement || reqBusy || !reqTypeId}
                  onClick={handleAssignRequirement}
                  className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 bg-[#200C78] px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Assign requirement</span>
                </button>
              </div>
            </div>
            {reqError && (
              <div role="alert" className="border border-[#B91C1C]/40 bg-[#FEE2E2] p-2.5 text-xs text-[#7F1D1D]">
                {reqError}
              </div>
            )}
          </div>

          <div className="overflow-x-auto border border-[#DDD9CF] bg-[#FFFFFF]">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead className="border-b border-[#DDD9CF] bg-[#F7F6F2] text-[11px] uppercase tracking-wider text-[#5C586E]">
                <tr>
                  <th className="px-4 py-3 font-bold">Document Type</th>
                  <th className="px-4 py-3 font-bold">Scope</th>
                  <th className="px-4 py-3 font-bold">Applies To</th>
                  <th className="px-4 py-3 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDD9CF]">
                {requirements.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-[#5C586E]">
                      No active document requirements configured.
                    </td>
                  </tr>
                ) : (
                  requirements.map((req) => (
                    <tr key={req.id} className="hover:bg-[#F7F6F2]/70">
                      <td className="px-4 py-3">
                        <p className="font-bold text-[#0E0B1F]">{req.documentTypeName}</p>
                        <p className="font-mono text-[11px] text-[#5C586E]">
                          {req.documentTypeKey}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono uppercase text-[11px] text-[#5C586E]">
                        {req.scope}
                      </td>
                      <td className="px-4 py-3 text-[#0E0B1F]">{formatRequirementTarget(req)}</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={!authorizedManagement || reqBusy}
                          onClick={() => handleRemoveRequirement(req.id)}
                          className="inline-flex min-h-[34px] items-center gap-1 border border-[#B91C1C]/40 bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-50"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <DriverDocumentReviewDialog
        document={reviewDoc}
        authorizedManagement={authorizedManagement}
        currentUserId={currentUserId}
        onClose={() => setReviewDoc(null)}
        onReviewed={handleReviewed}
      />
    </div>
  );
}
