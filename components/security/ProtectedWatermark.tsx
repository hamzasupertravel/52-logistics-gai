'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { usePathname } from 'next/navigation';
import { buildWatermarkText } from '@/lib/security/watermark-text';

interface ProtectedSurfaceContextValue {
  registerProtectedContent: () => () => void;
}

const ProtectedSurfaceContext = createContext<ProtectedSurfaceContextValue | null>(null);

export function useProtectedSurface(): ProtectedSurfaceContextValue | null {
  return useContext(ProtectedSurfaceContext);
}

const PROTECTED_PORTAL_PREFIXES = [
  '/portal/handbook',
  '/portal/safety',
  '/portal/announcements',
  '/portal/acknowledgements',
  '/portal/meetings',
  '/portal/academy/',
];

export function isProtectedPortalPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return PROTECTED_PORTAL_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`) || (prefix.endsWith('/') && pathname.startsWith(prefix))
  );
}

export interface ProtectedWatermarkProps {
  name?: string | null;
  email?: string | null;
  userId?: string | null;
  issuedAtIso?: string;
}

const TILE_ROWS = [0, 1, 2, 3, 4, 5];
const TILE_COLS = [0, 1, 2, 3];

export function ProtectedWatermark({
  name,
  email,
  userId,
  issuedAtIso,
}: ProtectedWatermarkProps) {
  const watermarkLine = useMemo(
    () =>
      buildWatermarkText({
        fullName: name,
        email,
        userId,
        now: issuedAtIso ? new Date(issuedAtIso) : new Date(),
      }),
    [name, email, userId, issuedAtIso]
  );

  return (
    <div
      aria-hidden="true"
      data-protected-watermark="true"
      className="pointer-events-none fixed inset-0 z-40 select-none overflow-hidden"
    >
      <div className="flex h-full w-full flex-col justify-between py-6">
        {TILE_ROWS.map((row) => (
          <div
            key={row}
            className="flex items-center justify-around gap-12 whitespace-nowrap"
            style={{ transform: row % 2 === 1 ? 'translateX(-6%)' : undefined }}
          >
            {TILE_COLS.map((col) => (
              <span
                key={`${row}-${col}`}
                className="inline-block -rotate-[30deg] font-mono text-[11px] font-medium tracking-wide text-[#0E0B1F] opacity-[0.075]"
              >
                {watermarkLine}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

interface PortalProtectedSurfaceProps extends ProtectedWatermarkProps {
  children: React.ReactNode;
}

export function PortalProtectedSurface({
  name,
  email,
  userId,
  issuedAtIso,
  children,
}: PortalProtectedSurfaceProps) {
  const pathname = usePathname();
  const [mountedProtectedCount, setMountedProtectedCount] = useState(0);

  const registerProtectedContent = useCallback(() => {
    setMountedProtectedCount((count) => count + 1);
    return () => {
      setMountedProtectedCount((count) => Math.max(0, count - 1));
    };
  }, []);

  const isProtected = isProtectedPortalPath(pathname) || mountedProtectedCount > 0;

  useEffect(() => {
    if (isProtected) {
      document.body.setAttribute('data-protected-page', 'true');
    } else {
      document.body.removeAttribute('data-protected-page');
    }
    return () => {
      document.body.removeAttribute('data-protected-page');
    };
  }, [isProtected]);

  const contextValue = useMemo(
    () => ({ registerProtectedContent }),
    [registerProtectedContent]
  );

  return (
    <ProtectedSurfaceContext.Provider value={contextValue}>
      <div data-protected-surface={isProtected ? 'true' : 'false'}>
        {isProtected && (
          <ProtectedWatermark
            name={name}
            email={email}
            userId={userId}
            issuedAtIso={issuedAtIso}
          />
        )}
        <div className="protected-surface-children">{children}</div>
        {isProtected && (
          <div className="protected-print-notice" role="status">
            Printing is disabled for protected materials. Use the approved download.
          </div>
        )}
      </div>
    </ProtectedSurfaceContext.Provider>
  );
}
