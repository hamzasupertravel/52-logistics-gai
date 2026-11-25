'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { Home, Menu, X } from 'lucide-react';

const PUBLIC_NAV_ITEMS = [
  { href: '/', label: 'Home', index: '00' },
  { href: '/about', label: 'About', index: '01' },
  { href: '/careers', label: 'Careers', index: '02' },
  { href: '/driver-resources', label: 'Resources', index: '03' },
  { href: '/contact', label: 'Contact', index: '04' },
  { href: '/faq', label: 'FAQ', index: '05' },
];

export function SiteHeader({ isStaging = false }: { isStaging?: boolean }) {
  const pathname = usePathname();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const menuOpen = openPath === pathname;

  const toggleMenu = () => setOpenPath((prev) => (prev === pathname ? null : pathname));
  const closeMenu = () => setOpenPath(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPath(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[#2C2747] bg-[#0E0B1F] text-[#F7F6F2]">
      {isStaging && (
        <div className="border-b border-[#F4640C]/40 bg-[#17132E] px-4 py-1 text-center text-xs text-[#F7F6F2]">
          Staging environment · Non-indexed preview
        </div>
      )}

      <div className="mx-auto flex h-16 max-w-[1440px] items-stretch justify-between pr-4 sm:pr-6 lg:pr-8">
        {/* Angled architectural logo bay */}
        <Link
          href="/"
          aria-label="52 Logistics, Inc. Home"
          className="cut-bay-right flex shrink-0 items-center bg-[#F7F6F2] pl-4 pr-9 transition-opacity hover:opacity-95 sm:pl-6 sm:pr-11"
        >
          <Image
            src="/brand/logo-header.png"
            alt="52 Logistics, Inc."
            width={118}
            height={92}
            priority
            className="h-11 w-auto object-contain sm:h-12"
          />
        </Link>

        {/* Desktop navigation */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-6 lg:flex"
        >
          {PUBLIC_NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 text-sm font-medium transition-colors ${
                  active
                    ? 'text-[#F4640C] underline decoration-2 underline-offset-8'
                    : 'text-[#F7F6F2]/90 hover:text-[#F4640C]'
                }`}
              >
                {item.href === '/' && <Home className="h-4 w-4 shrink-0" aria-hidden="true" />}
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Desktop actions + Mobile menu toggle */}
        <div className="flex items-center gap-3 shrink-0">
          <Link
            href="/auth"
            className="hidden min-h-[40px] items-center whitespace-nowrap shrink-0 border border-[#F7F6F2]/30 px-3.5 py-2 text-xs font-semibold tracking-wide text-[#F7F6F2] transition-colors hover:border-[#F4640C] hover:text-[#F4640C] sm:inline-flex"
          >
            Driver Portal
          </Link>

          <Link
            href="/apply"
            className="cut-corner-br inline-flex min-h-[40px] items-center whitespace-nowrap shrink-0 bg-[#F4640C] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F] transition-colors hover:bg-[#FF7824]"
          >
            Apply Now
          </Link>

          <button
            type="button"
            onClick={toggleMenu}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center border border-[#F7F6F2]/25 text-[#F7F6F2] transition-colors hover:border-[#F4640C] hover:text-[#F4640C] lg:hidden"
          >
            {menuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* Full-screen indexed mobile navigation */}
      {menuOpen && (
        <div
          id="mobile-nav-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
          className="fixed inset-0 top-16 z-50 flex flex-col justify-between overflow-y-auto bg-[#0E0B1F] px-5 py-6 text-[#F7F6F2] lg:hidden"
        >
          <nav aria-label="Mobile links" className="flex flex-col divide-y divide-[#2C2747]">
            {PUBLIC_NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={closeMenu}
                  className={`flex min-h-[52px] items-center justify-between py-3 text-lg font-semibold ${
                    active ? 'text-[#F4640C]' : 'text-[#F7F6F2]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <span className="font-mono text-xs text-[#A9A5BA] tabular-nums">
                      {item.index}
                    </span>
                    <span>{item.label}</span>
                  </span>
                  {item.href === '/' && <Home className="h-5 w-5 text-[#F4640C]" aria-hidden="true" />}
                </Link>
              );
            })}
          </nav>

          <div className="mt-8 flex flex-col gap-3 border-t border-[#2C2747] pt-6">
            <Link
              href="/apply"
              onClick={closeMenu}
              className="cut-corner-br flex min-h-[48px] items-center justify-center bg-[#F4640C] px-5 py-3 text-sm font-bold uppercase tracking-wider text-[#0E0B1F]"
            >
              Apply Now
            </Link>
            <Link
              href="/auth"
              onClick={closeMenu}
              className="flex min-h-[48px] items-center justify-center border border-[#F7F6F2]/30 px-5 py-3 text-sm font-semibold text-[#F7F6F2]"
            >
              Driver & Staff Sign In
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
