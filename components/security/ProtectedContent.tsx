'use client';

import { useEffect, type ClipboardEvent, type MouseEvent } from 'react';
import { useProtectedSurface } from '@/components/security/ProtectedWatermark';

interface ProtectedContentProps {
  children: React.ReactNode;
  enabled?: boolean;
  className?: string;
}

const INTERACTIVE_EXEMPT_SELECTOR =
  'input, textarea, select, option, canvas, [contenteditable="true"], [data-protected-exempt="true"]';

function isExemptEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest(INTERACTIVE_EXEMPT_SELECTOR));
}

export function ProtectedContent({
  children,
  enabled = true,
  className = '',
}: ProtectedContentProps) {
  const surface = useProtectedSurface();

  useEffect(() => {
    if (!enabled || !surface) return;
    return surface.registerProtectedContent();
  }, [enabled, surface]);

  if (!enabled) {
    return <div className={className}>{children}</div>;
  }

  function handleBlockClipboard(event: ClipboardEvent<HTMLDivElement>) {
    if (isExemptEventTarget(event.target)) return;
    event.preventDefault();
  }

  function handleBlockContextMenu(event: MouseEvent<HTMLDivElement>) {
    if (isExemptEventTarget(event.target)) return;
    event.preventDefault();
  }

  return (
    <div
      data-protected-content="true"
      onCopy={handleBlockClipboard}
      onCut={handleBlockClipboard}
      onContextMenu={handleBlockContextMenu}
      className={`protected-content-root select-none ${className}`.trim()}
    >
      {children}
    </div>
  );
}
