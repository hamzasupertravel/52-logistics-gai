import Image from 'next/image';
import { Camera } from 'lucide-react';
import type { PublicApprovedMedia } from '@/lib/public/content';

interface AuthenticMediaSlotProps {
  media?: PublicApprovedMedia[];
  pageUseKeywords?: string[];
  preferredOrientation?: 'landscape' | 'portrait';
  slotTitle: string;
  slotDescription: string;
  aspectClass?: string;
  priority?: boolean;
  darkSurface?: boolean;
  className?: string;
}

function pickApprovedAsset(
  media: PublicApprovedMedia[],
  keywords: string[],
  preferredOrientation?: 'landscape' | 'portrait'
): { item: PublicApprovedMedia; src: string } | null {
  const lowerKeywords = keywords.map((k) => k.toLowerCase());
  const candidates = media.filter((item) => {
    const hay = `${item.page_use} ${item.asset_set}`.toLowerCase();
    const matchesKeyword =
      lowerKeywords.length === 0 || lowerKeywords.some((kw) => hay.includes(kw));
    const hasSrc = Boolean(
      item.derivatives?.hero_1920 ||
        item.derivatives?.supporting_1200 ||
        item.derivatives?.thumb_640 ||
        item.derivatives?.default ||
        Object.values(item.derivatives ?? {})[0]
    );
    return matchesKeyword && hasSrc;
  });

  if (candidates.length === 0) return null;

  const oriented = preferredOrientation
    ? candidates.find((c) => c.orientation === preferredOrientation) ?? candidates[0]
    : candidates[0];

  const src =
    oriented.derivatives?.hero_1920 ||
    oriented.derivatives?.supporting_1200 ||
    oriented.derivatives?.thumb_640 ||
    oriented.derivatives?.default ||
    Object.values(oriented.derivatives ?? {})[0];

  if (!src) return null;
  return { item: oriented, src };
}

export function AuthenticMediaSlot({
  media = [],
  pageUseKeywords = [],
  preferredOrientation,
  slotTitle,
  slotDescription,
  aspectClass = 'aspect-[16/9]',
  priority = false,
  darkSurface = false,
  className = '',
}: AuthenticMediaSlotProps) {
  const match = pickApprovedAsset(media, pageUseKeywords, preferredOrientation);

  if (match) {
    return (
      <div
        className={`relative overflow-hidden border ${
          darkSurface ? 'border-[#2C2747] bg-[#17132E]' : 'border-[#DDD9CF] bg-[#0E0B1F]'
        } ${aspectClass} ${className}`}
      >
        <Image
          src={match.src}
          alt={match.item.alt_text || slotTitle}
          fill
          priority={priority}
          sizes="(max-width: 768px) 100vw, (max-width: 1200px) 80vw, 1280px"
          referrerPolicy="no-referrer"
          className="object-cover"
          style={{ objectPosition: match.item.desktop_focal_point || 'center' }}
        />
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label={`${slotTitle} staging media placeholder`}
      className={`relative flex flex-col justify-between overflow-hidden border p-6 sm:p-8 ${
        darkSurface
          ? 'border-[#2C2747] bg-[#17132E] text-[#F7F6F2]'
          : 'border-[#DDD9CF] bg-[#0E0B1F] text-[#F7F6F2]'
      } ${aspectClass} ${className}`}
    >
      {/* Subtle geometric orbit framing lines */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full border-[14px] border-[#200C78]/45"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-12 right-12 h-40 w-40 rounded-full border-2 border-[#F4640C]/35"
      />

      <div className="relative flex items-center gap-2.5 text-xs text-[#A9A5BA]">
        <Camera className="h-4 w-4 shrink-0 text-[#F4640C]" aria-hidden="true" />
        <span className="font-semibold text-[#F4640C]">Staging Media Slot</span>
        <span aria-hidden="true">·</span>
        <span>Pending Owner Supply &amp; Approval</span>
      </div>

      <div className="relative my-auto py-4">
        <p className="font-display-italic text-2xl uppercase tracking-tight text-[#F7F6F2] sm:text-3xl">
          {slotTitle}
        </p>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#A9A5BA]">{slotDescription}</p>
      </div>

      <div className="relative flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#2C2747] pt-3 text-xs text-[#A9A5BA]">
        <span>Authentic Company Photography Only</span>
        <span aria-hidden="true">·</span>
        <span>No Stock or Synthetic Imagery</span>
      </div>
    </div>
  );
}
