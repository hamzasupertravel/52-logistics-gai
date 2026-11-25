'use client';

import Link from 'next/link';
import { Home, RotateCcw } from 'lucide-react';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col items-center justify-center bg-[#0E0B1F] px-4 text-[#F7F6F2]">
        <div className="w-full max-w-md border border-[#2C2747] bg-[#17132E] p-8">
          <h1 className="text-2xl font-bold text-[#F7F6F2]">Application Recovery</h1>
          <p className="mt-2 text-sm text-[#A9A5BA]">
            A critical error occurred. Reload or return Home.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={reset}
              className="inline-flex min-h-[44px] items-center gap-2 bg-[#F4640C] px-4 py-2 text-xs font-bold uppercase text-[#0E0B1F]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Reload</span>
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 border border-[#F7F6F2]/30 px-4 py-2 text-xs font-semibold uppercase text-[#F7F6F2]"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span>Home</span>
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
