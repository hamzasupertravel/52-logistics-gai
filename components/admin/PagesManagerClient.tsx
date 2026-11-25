'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Save } from 'lucide-react';
import { toast } from 'sonner';

export interface AdminContentBlockRow {
  id: string;
  page_slug: string;
  block_key: string;
  title: string;
  body: string;
  approval_state: 'draft' | 'under_review' | 'approved' | 'retired';
  sort_order: number;
  version: number;
}

export interface AdminPageRow {
  slug: string;
  title: string;
  meta_description: string;
  approval_state: 'draft' | 'under_review' | 'approved' | 'retired';
  legal_draft_notice: boolean;
  updated_at: string;
}

interface PagesManagerClientProps {
  pages: AdminPageRow[];
  blocks: AdminContentBlockRow[];
  canApproveLegal: boolean;
}

const LEGAL_SLUGS = new Set(['privacy', 'applicant-notice', 'terms', 'accessibility']);

export function PagesManagerClient({
  pages,
  blocks,
  canApproveLegal,
}: PagesManagerClientProps) {
  const router = useRouter();
  const [selectedSlug, setSelectedSlug] = useState<string>(pages[0]?.slug || 'home');
  const currentPage = pages.find((p) => p.slug === selectedSlug) || pages[0];

  const [title, setTitle] = useState(currentPage?.title || '');
  const [metaDescription, setMetaDescription] = useState(currentPage?.meta_description || '');
  const [approvalState, setApprovalState] = useState<AdminPageRow['approval_state']>(
    currentPage?.approval_state || 'draft'
  );
  const [legalDraftNotice, setLegalDraftNotice] = useState(
    Boolean(currentPage?.legal_draft_notice)
  );
  const [pageBlocks, setPageBlocks] = useState<AdminContentBlockRow[]>(
    blocks.filter((b) => b.page_slug === (currentPage?.slug || 'home'))
  );
  const [saving, setSaving] = useState(false);

  function selectPage(slug: string) {
    setSelectedSlug(slug);
    const p = pages.find((row) => row.slug === slug);
    if (!p) return;
    setTitle(p.title);
    setMetaDescription(p.meta_description);
    setApprovalState(p.approval_state);
    setLegalDraftNotice(Boolean(p.legal_draft_notice));
    setPageBlocks(blocks.filter((b) => b.page_slug === slug));
  }

  function updateBlockField(
    blockKey: string,
    field: 'title' | 'body' | 'approval_state',
    value: string
  ) {
    setPageBlocks((prev) =>
      prev.map((b) => (b.block_key === blockKey ? { ...b, [field]: value } : b))
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/pages', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: selectedSlug,
          title,
          metaDescription,
          approvalState,
          legalDraftNotice,
          blocks: pageBlocks.map((b) => ({
            id: b.id,
            blockKey: b.block_key,
            title: b.title,
            body: b.body,
            approvalState: b.approval_state,
            sortOrder: b.sort_order,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Unable to save page changes.');
      }
      toast.success(`Saved page "${selectedSlug}".`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  const isLegalPage = LEGAL_SLUGS.has(selectedSlug);

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="lg:col-span-4 border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
            Public &amp; Legal Pages ({pages.length})
          </h2>
        </div>
        <div className="divide-y divide-[#DDD9CF]">
          {pages.map((p) => (
            <button
              key={p.slug}
              type="button"
              onClick={() => selectPage(p.slug)}
              className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors ${
                selectedSlug === p.slug ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
              }`}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">/{p.slug === 'home' ? '' : p.slug}</p>
                <p
                  className={`truncate text-xs ${
                    selectedSlug === p.slug ? 'text-[#DDD9CF]' : 'text-[#5C586E]'
                  }`}
                >
                  {p.approval_state.replace('_', ' ')}
                  {p.legal_draft_notice ? ' · Draft Notice Active' : ''}
                </p>
              </div>
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="lg:col-span-8 space-y-5 border border-[#DDD9CF] bg-[#FFFFFF] p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-4">
          <div>
            <p className="font-mono text-xs uppercase text-[#5C586E]">
              Editing /{selectedSlug === 'home' ? '' : selectedSlug}
            </p>
            <h2 className="text-lg font-bold text-[#0E0B1F]">Page Metadata &amp; Copy Blocks</h2>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saving ? 'Saving...' : 'Save Page & Blocks'}</span>
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              SEO Page Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 min-h-[42px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Meta Description
            </label>
            <textarea
              rows={2}
              value={metaDescription}
              onChange={(e) => setMetaDescription(e.target.value)}
              className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Approval State
            </label>
            <select
              value={approvalState}
              onChange={(e) =>
                setApprovalState(e.target.value as AdminPageRow['approval_state'])
              }
              disabled={isLegalPage && !canApproveLegal}
              className="mt-1 min-h-[42px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none disabled:opacity-60"
            >
              <option value="draft">Draft</option>
              <option value="under_review">Under Review</option>
              <option value="approved">Approved</option>
              <option value="retired">Retired</option>
            </select>
          </div>

          <div className="flex items-center gap-2 pt-6">
            <input
              id="legal-draft-notice"
              type="checkbox"
              checked={legalDraftNotice}
              disabled={isLegalPage && !canApproveLegal}
              onChange={(e) => setLegalDraftNotice(e.target.checked)}
              className="h-4 w-4 accent-[#200C78]"
            />
            <label htmlFor="legal-draft-notice" className="text-xs font-medium text-[#0E0B1F]">
              Display &quot;Draft Pending Legal Approval&quot; banner
            </label>
          </div>
        </div>

        <div className="border-t border-[#DDD9CF] pt-4">
          <h3 className="text-sm font-bold text-[#0E0B1F]">
            Content Blocks ({pageBlocks.length})
          </h3>
          {pageBlocks.length === 0 ? (
            <p className="mt-2 text-xs text-[#5C586E]">
              This page renders core legal/operational templates directly; metadata and approval
              status are controlled above.
            </p>
          ) : (
            <div className="mt-3 space-y-4">
              {pageBlocks.map((block) => (
                <div key={block.block_key} className="border border-[#DDD9CF] bg-[#F7F6F2] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#200C78]">
                      {block.block_key} · v{block.version}
                    </span>
                    <select
                      value={block.approval_state}
                      onChange={(e) =>
                        updateBlockField(block.block_key, 'approval_state', e.target.value)
                      }
                      className="border border-[#DDD9CF] bg-[#FFFFFF] px-2 py-1 text-xs text-[#0E0B1F]"
                    >
                      <option value="draft">Draft</option>
                      <option value="under_review">Under Review</option>
                      <option value="approved">Approved</option>
                      <option value="retired">Retired</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    value={block.title}
                    onChange={(e) => updateBlockField(block.block_key, 'title', e.target.value)}
                    placeholder="Block title"
                    className="mt-2 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-sm font-medium text-[#0E0B1F]"
                  />
                  <textarea
                    rows={3}
                    value={block.body}
                    onChange={(e) => updateBlockField(block.block_key, 'body', e.target.value)}
                    className="mt-2 w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2 text-sm text-[#0E0B1F]"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
