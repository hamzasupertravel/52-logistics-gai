'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AppRole } from '@/lib/domain/rules';

export interface WorkspaceNavItem {
  href: string;
  label: string;
  badgeCount?: number;
}

interface WorkspaceShellProps {
  area: 'portal' | 'recruiter' | 'admin';
  homeHref: string;
  homeLabel: string;
  userEmail: string;
  userName: string;
  role: AppRole;
  navItems: WorkspaceNavItem[];
  children: React.ReactNode;
}

export function WorkspaceShell({
  area,
  homeHref,
  homeLabel,
  userEmail,
  userName,
  role,
  navItems,
  children,
}: WorkspaceShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function handleLogout() {
    setSigningOut(true);
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      if (!res.ok) throw new Error('Unable to sign out');
      router.push('/auth');
      router.refresh();
    } catch {
      toast.error('Sign-out failed. Try again.');
      setSigningOut(false);
    }
  }

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    const mql = window.matchMedia('(min-width: 1024px)');
    const onMediaChange = (e: MediaQueryListEvent) => {
      if (e.matches) setMobileOpen(false);
    };

    window.addEventListener('keydown', onKeyDown);
    mql.addEventListener('change', onMediaChange);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      mql.removeEventListener('change', onMediaChange);
    };
  }, [mobileOpen]);

  const areaTitle =
    area === 'portal'
      ? 'Driver Portal'
      : area === 'recruiter'
        ? 'Recruiter Workspace'
        : 'Admin Console';

  const accessibleWorkspaces: Array<{
    key: 'portal' | 'recruiter' | 'admin';
    href: string;
    label: string;
  }> =
    role === 'admin'
      ? [
          { key: 'portal', href: '/portal', label: 'Driver Portal' },
          { key: 'recruiter', href: '/recruiter', label: 'Recruiter' },
          { key: 'admin', href: '/admin', label: 'Admin' },
        ]
      : role === 'content_manager'
        ? [
            { key: 'portal', href: '/portal', label: 'Driver Portal' },
            { key: 'admin', href: '/admin', label: 'Admin' },
          ]
        : [];

  return (
    <div className="min-h-screen bg-[#F7F6F2] text-[#0E0B1F]">
      {/* Calm, task-first top bar */}
      <header
        className={`border-b border-[#DDD9CF] bg-[#0E0B1F] text-[#F7F6F2] ${
          mobileOpen
            ? 'fixed inset-0 z-40 flex flex-col lg:sticky lg:inset-auto lg:top-0 lg:z-30 lg:block'
            : 'sticky top-0 z-30'
        }`}
      >
        <div className="mx-auto flex h-14 w-full max-w-[1440px] shrink-0 items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {/* Persistent Home/Dashboard control first in keyboard focus order */}
            <Link
              href={homeHref}
              onClick={() => setMobileOpen(false)}
              className="inline-flex min-h-[40px] max-w-full items-center gap-1.5 whitespace-nowrap shrink-0 bg-[#F4640C] px-2.5 py-1.5 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#FF7824] sm:gap-2 sm:px-3"
            >
              {area === 'portal' ? (
                <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{homeLabel}</span>
            </Link>

            <div className="hidden items-center gap-2.5 sm:flex min-w-0">
              <Image
                src="/brand/logo-dark.png"
                alt="52 Logistics, Inc."
                width={38}
                height={30}
                className="h-7 w-auto shrink-0 object-contain"
              />
              <span className="truncate text-sm font-semibold text-[#F7F6F2]">
                {areaTitle}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {accessibleWorkspaces.length > 1 ? (
              <nav
                aria-label="Switch workspace"
                className="hidden items-center gap-1 border border-[#2C2747] bg-[#17132E] p-0.5 lg:flex"
              >
                {accessibleWorkspaces.map((ws) => {
                  const isCurrent = area === ws.key;
                  return (
                    <Link
                      key={ws.key}
                      href={ws.href}
                      className={`px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide transition-colors ${
                        isCurrent
                          ? 'bg-[#200C78] text-[#F7F6F2]'
                          : 'text-[#A9A5BA] hover:text-[#F4640C]'
                      }`}
                    >
                      {ws.label}
                    </Link>
                  );
                })}
              </nav>
            ) : null}

            <div className="hidden text-right md:block">
              <p className="text-xs font-medium text-[#F7F6F2]">{userName || userEmail}</p>
              <p className="font-mono text-[11px] uppercase text-[#A9A5BA]">
                {role.replace('_', ' ')}
              </p>
            </div>

            <Link
              href="/"
              className="hidden min-h-[36px] items-center gap-1.5 whitespace-nowrap border border-[#2C2747] px-2.5 py-1 text-xs text-[#A9A5BA] transition-colors hover:border-[#F4640C] hover:text-[#F7F6F2] sm:inline-flex"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Public Site</span>
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              disabled={signingOut}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap border border-[#2C2747] px-2.5 py-1.5 text-xs font-medium text-[#F7F6F2] transition-colors hover:border-[#F4640C] hover:text-[#F4640C] disabled:opacity-60 sm:px-3"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{signingOut ? 'Signing out...' : 'Sign Out'}</span>
              <span className="sr-only sm:hidden">Sign Out</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? 'Close workspace menu' : 'Open workspace menu'}
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center border border-[#2C2747] text-[#F7F6F2] lg:hidden"
            >
              {mobileOpen ? <X className="h-4 w-4" aria-hidden="true" /> : <Menu className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {/* Mobile drawer */}
        {mobileOpen && (
          <div className="flex-1 overflow-y-auto overscroll-contain border-t border-[#2C2747] bg-[#FFFFFF] p-4 text-[#0E0B1F] lg:hidden">
            <nav aria-label={`Mobile ${areaTitle} navigation`} className="space-y-1">
              {accessibleWorkspaces.length > 1 ? (
                <div className="mb-3 border-b border-[#DDD9CF] pb-3">
                  <p className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-[#5C586E]">
                    Switch Workspace
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {accessibleWorkspaces.map((ws) => {
                      const isCurrent = area === ws.key;
                      return (
                        <Link
                          key={ws.key}
                          href={ws.href}
                          onClick={() => setMobileOpen(false)}
                          className={`min-h-[36px] px-3 py-1.5 text-xs font-bold uppercase ${
                            isCurrent
                              ? 'bg-[#200C78] text-[#F7F6F2]'
                              : 'border border-[#DDD9CF] bg-[#F7F6F2] text-[#0E0B1F]'
                          }`}
                        >
                          {ws.label}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <Link
                href={homeHref}
                onClick={() => setMobileOpen(false)}
                className="flex min-h-[44px] items-center gap-2 bg-[#F4640C] px-3 py-2 text-sm font-bold text-[#0E0B1F]"
              >
                <Home className="h-4 w-4" aria-hidden="true" />
                <span>{homeLabel}</span>
              </Link>
              {navItems.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex min-h-[44px] items-center justify-between gap-2 px-3 py-2 text-sm font-medium ${
                      active ? 'bg-[#200C78] text-[#F7F6F2]' : 'text-[#0E0B1F]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                      <span
                        className={`inline-flex min-w-[20px] items-center justify-center px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                          active
                            ? 'bg-[#F4640C] text-[#0E0B1F]'
                            : 'bg-[#F4640C]/20 text-[#92400E]'
                        }`}
                      >
                        {item.badgeCount}
                      </span>
                    )}
                  </Link>
                );
              })}
              {role !== 'temp_developer' && (
                <Link
                  href="/portal/report-incident"
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-[44px] items-center border-t border-[#DDD9CF] px-3 pt-3 text-sm font-semibold text-[#B91C1C]"
                >
                  Report Technology / Data Incident
                </Link>
              )}
              <Link
                href="/"
                onClick={() => setMobileOpen(false)}
                className="flex min-h-[44px] items-center gap-2 border-t border-[#DDD9CF] px-3 pt-3 text-sm text-[#5C586E]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Public Site</span>
              </Link>
            </nav>
          </div>
        )}
      </header>

      <div className="mx-auto flex max-w-[1440px] flex-col lg:flex-row">
        {/* Sidebar navigation (desktop) */}
        <aside className="hidden w-64 shrink-0 border-r border-[#DDD9CF] bg-[#FFFFFF] lg:block">
          <nav aria-label={`${areaTitle} navigation`} className="sticky top-14 space-y-1 p-4">
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex min-h-[40px] items-center justify-between gap-2 px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#200C78] text-[#F7F6F2]'
                      : 'text-[#0E0B1F] hover:bg-[#F7F6F2] hover:text-[#200C78]'
                  }`}
                >
                  <span>{item.label}</span>
                  {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                    <span
                      className={`inline-flex min-w-[20px] items-center justify-center px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                        active
                          ? 'bg-[#F4640C] text-[#0E0B1F]'
                          : 'bg-[#F4640C]/20 text-[#92400E]'
                      }`}
                    >
                      {item.badgeCount}
                    </span>
                  )}
                </Link>
              );
            })}

            <div className="mt-6 border-t border-[#DDD9CF] pt-4 text-xs text-[#5C586E] space-y-2">
              <p className="flex items-center gap-1.5 font-medium text-[#0E0B1F]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                <span>Terminals 170 &amp; 176 (PA)</span>
              </p>
              <p>Server-verified session</p>
              {role !== 'temp_developer' && (
                <div className="pt-2 border-t border-[#DDD9CF]">
                  <Link
                    href="/portal/report-incident"
                    className="inline-block font-semibold text-[#B91C1C] hover:underline"
                  >
                    Report Technology / Data Incident
                  </Link>
                </div>
              )}
            </div>
          </nav>
        </aside>

        {/* Main workspace viewport */}
        <main id="main-content" className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
