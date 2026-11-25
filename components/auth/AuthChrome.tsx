import Link from 'next/link';
import Image from 'next/image';
import { Home } from 'lucide-react';

export function AuthChrome({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-[#0E0B1F] text-[#F7F6F2]">
      {/* Top Bar with Persistent Home Control */}
      <header className="border-b border-[#2C2747] bg-[#0E0B1F]">
        <div className="mx-auto flex h-16 max-w-[1440px] items-stretch justify-between pr-4 sm:pr-6">
          <Link
            href="/"
            aria-label="52 Logistics, Inc. Home"
            className="cut-bay-right flex items-center bg-[#F7F6F2] pl-4 pr-9 sm:pl-6 sm:pr-11"
          >
            <Image
              src="/brand/logo-header.png"
              alt="52 Logistics, Inc."
              width={118}
              height={92}
              priority
              className="h-11 w-auto object-contain"
            />
          </Link>

          <div className="flex items-center">
            <Link
              href="/"
              className="inline-flex min-h-[40px] items-center gap-2 border border-[#F7F6F2]/25 px-3.5 py-2 text-xs font-semibold text-[#F7F6F2] transition-colors hover:border-[#F4640C] hover:text-[#F4640C]"
            >
              <Home className="h-4 w-4 text-[#F4640C]" aria-hidden="true" />
              <span>Home</span>
            </Link>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12"
      >
        <div className="border border-[#2C2747] bg-[#F7F6F2] p-6 text-[#0E0B1F] sm:p-8">
          <h1 className="font-display-italic text-3xl uppercase leading-none text-[#200C78]">
            {title}
          </h1>
          <p className="mt-2 text-sm text-[#5C586E]">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  );
}
