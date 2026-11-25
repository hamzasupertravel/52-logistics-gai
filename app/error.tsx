'use client';

import Link from 'next/link';
import { Home, RotateCcw } from 'lucide-react';

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0E0B1F] px-4 text-[#F7F6F2]">
      <div className="w-full max-w-md border border-[#2C2747] bg-[#17132E] p-8">
        <p className="font-mono text-xs uppercase tracking-widest text-[#F4640C]">
          Application Error
        </p>
        <h1 className="mt-2 font-display-italic text-3xl uppercase text-[#F7F6F2]">
          Something Went Wrong
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#A9A5BA]">
          An unexpected error interrupted this request. Try again or return to the homepage.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={reset}
            className="inline-flex min-h-[44px] items-center gap-2 bg-[#F4640C] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0E0B1F]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Try Again</span>
          </button>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2 border border-[#F7F6F2]/30 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[#F7F6F2]"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            <span>Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
