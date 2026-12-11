'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Download, Search } from 'lucide-react';
import { toast } from 'sonner';
import { SafeProse } from '@/components/portal/SafeProse';
import {
  SignaturePadField,
  type ElectronicSignaturePayload,
} from '@/components/portal/SignaturePadField';
import { ProtectedContent } from '@/components/security/ProtectedContent';
import {
  ANNOUNCEMENT_CATEGORY_LABELS,
  type AnnouncementCategory,
} from '@/lib/portal/academy';
import type { AnnouncementItem } from '@/lib/portal/data';

interface AnnouncementFeedClientProps {
  announcements: AnnouncementItem[];
  isDriverAccount: boolean;
  defaultSignerName: string;
}

const CATEGORIES: Array<'all' | AnnouncementCategory> = [
  'all',
  'urgent',
  'company',
  'safety',
  'terminal_fedex_communication',
  'operations',
  'training',
];

export function AnnouncementFeedClient({
  announcements,
  isDriverAccount,
  defaultSignerName,
}: AnnouncementFeedClientProps) {
  const router = useRouter();
  const [selectedCategory, setSelectedCategory] = useState<'all' | AnnouncementCategory>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return announcements.filter((a) => {
      if (selectedCategory !== 'all' && a.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.content_markdown.toLowerCase().includes(q)
      );
    });
  }, [announcements, selectedCategory, query]);

  async function handleAcknowledge(id: string, sig: ElectronicSignaturePayload) {
    const res = await fetch(`/api/portal/announcements/${id}/acknowledge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sig),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Unable to record acknowledgement.');
    }
    toast.success('Announcement acknowledgement recorded.');
    router.refresh();
  }

  return (
    <div className="space-y-6">
      {/* Category segmented filter & search */}
      <div className="flex flex-col gap-3 border border-[#DDD9CF] bg-[#FFFFFF] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter announcements by category">
          {CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;
            const label = cat === 'all' ? 'All Updates' : ANNOUNCEMENT_CATEGORY_LABELS[cat];
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[38px] whitespace-nowrap px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#200C78] text-[#F7F6F2]'
                    : 'bg-[#F7F6F2] text-[#0E0B1F] hover:bg-[#DDD9CF]/50'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C586E]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search announcements..."
            aria-label="Search announcements"
            className="min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] pl-9 pr-3 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <h2 className="text-base font-bold text-[#0E0B1F]">No Published Announcements</h2>
          <p className="mt-1 text-sm text-[#5C586E]">
            {announcements.length === 0
              ? 'Official company, safety, and Terminal 170 & Terminal 176 operational updates will appear here once published by administration.'
              : 'No announcements matched your selected category or search filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {filtered.map((item) => (
            <article key={item.id} className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
              <ProtectedContent>
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#DDD9CF] pb-3">
                  <div>
                    <p className="font-mono text-xs uppercase text-[#5C586E] tabular-nums">
                      {ANNOUNCEMENT_CATEGORY_LABELS[item.category]}
                      {item.priority === 'critical' ? ' · CRITICAL' : item.priority === 'high' ? ' · HIGH PRIORITY' : ''}
                      {item.source_date ? ` · ${item.source_date}` : ''}
                      {` · v${item.version}`}
                    </p>
                    <h2 className="mt-1 text-lg font-bold text-[#0E0B1F]">{item.title}</h2>
                  </div>
                  {item.deadline_at && (
                    <span className="font-mono text-xs font-semibold text-[#B45309] tabular-nums">
                      Due {new Date(item.deadline_at).toLocaleDateString()}
                    </span>
                  )}
                </div>

                {item.summary && (
                  <p className="mt-3 text-sm font-medium text-[#0E0B1F]">{item.summary}</p>
                )}

                {item.content_markdown && (
                  <div className="mt-3">
                    <SafeProse markdown={item.content_markdown} />
                  </div>
                )}

                <p className="mt-3 font-mono text-xs text-[#5C586E]">
                  Source: {item.source_attribution}
                </p>

                {item.attachment_path && (
                  <div className="mt-4">
                    <a
                      href={`/api/portal/announcements/${item.id}/attachment`}
                      className="inline-flex min-h-[40px] items-center gap-2 border border-[#DDD9CF] bg-[#F7F6F2] px-4 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Download Attachment</span>
                    </a>
                  </div>
                )}
              </ProtectedContent>

              {item.requires_acknowledgement && (
                <div className="mt-5">
                  {item.acknowledgedAt ? (
                    <div className="border border-[#15803D]/30 bg-[#F0FDF4] p-4 text-sm text-[#15803D]">
                      <p className="flex items-center gap-2 font-bold">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>Acknowledged</span>
                      </p>
                      <p className="mt-1 font-mono text-xs text-[#5C586E] tabular-nums">
                        Signed {new Date(item.acknowledgedAt).toLocaleString()}
                      </p>
                    </div>
                  ) : !isDriverAccount ? (
                    <p className="border-t border-[#DDD9CF] pt-4 text-xs text-[#5C586E]">
                      Staff Preview Mode: Driver accounts record announcement signatures here.
                    </p>
                  ) : (
                    <SignaturePadField
                      statement={
                        item.acknowledgement_statement?.trim() ||
                        `I acknowledge receipt and review of: ${item.title} (v${item.version}).`
                      }
                      defaultName={defaultSignerName}
                      submitLabel="Acknowledge Announcement"
                      onSubmit={(sig) => handleAcknowledge(item.id, sig)}
                    />
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
