'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  approvalNote?: string;
}

export function FaqAccordion({ items }: { items: FaqItem[] }) {
  const [openId, setOpenId] = useState<string | null>(items[0]?.id ?? null);

  return (
    <div className="divide-y divide-[#DDD9CF] border-y border-[#DDD9CF] bg-[#FFFFFF]">
      {items.map((item, idx) => {
        const isOpen = openId === item.id;
        const panelId = `faq-panel-${item.id}`;
        const buttonId = `faq-btn-${item.id}`;

        return (
          <div key={item.id}>
            <h2 className="m-0">
              <button
                id={buttonId}
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenId(isOpen ? null : item.id)}
                className="flex min-h-[56px] w-full items-center justify-between gap-4 px-5 py-5 text-left transition-colors hover:bg-[#F7F6F2]/70 sm:px-6"
              >
                <span className="flex items-baseline gap-3">
                  <span className="font-mono text-xs font-semibold text-[#B34100] tabular-nums">
                    0{idx + 1}.
                  </span>
                  <span className="text-base font-bold text-[#0E0B1F] sm:text-lg">
                    {item.question}
                  </span>
                </span>
                <ChevronDown
                  className={`h-5 w-5 shrink-0 text-[#200C78] transition-transform duration-200 ${
                    isOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
            </h2>

            <div
              id={panelId}
              role="region"
              aria-labelledby={buttonId}
              hidden={!isOpen}
              className="border-t border-[#DDD9CF]/60 bg-[#F7F6F2]/40 px-5 py-5 sm:px-6"
            >
              <p className="max-w-3xl text-sm leading-relaxed text-[#0E0B1F] sm:text-base">
                {item.answer}
              </p>
              {item.approvalNote && (
                <p className="mt-3 text-xs font-medium text-[#B34100]">{item.approvalNote}</p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
