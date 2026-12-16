import type { Metadata } from 'next';
import { IBM_Plex_Mono, IBM_Plex_Sans, Saira_Condensed } from 'next/font/google';
import { Toaster } from 'sonner';
import { getSiteUrl, isStaging } from '@/lib/env';
import './globals.css';

const sairaCondensed = Saira_Condensed({
  subsets: ['latin'],
  weight: ['700', '800'],
  style: ['normal'],
  variable: '--font-saira-condensed',
  display: 'swap',
  preload: false,
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-ibm-plex-sans',
  display: 'swap',
  preload: false,
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-ibm-plex-mono',
  display: 'swap',
  preload: false,
});

const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: '52 Logistics, Inc. | Driving Careers & Driver Operations',
    template: '%s | 52 Logistics, Inc.',
  },
  description:
    '52 Logistics, Inc. is an independent contracted service provider supporting FedEx operations across Terminal 170 — Harrisburg (Lewisberry, PA) and Terminal 176 — East Harrisburg (Middletown, PA).',
  robots: isStaging()
    ? { index: false, follow: false }
    : { index: true, follow: true },
  openGraph: {
    title: '52 Logistics, Inc. | Driving Careers & Driver Operations',
    description:
      'Join a professional Harrisburg-area transportation team supporting Linehaul URR, Hybrid and P&D URR, and Flex operations across Terminal 170 — Harrisburg and Terminal 176 — East Harrisburg.',
    type: 'website',
    siteName: '52 Logistics, Inc.',
  },
  twitter: {
    card: 'summary_large_image',
    title: '52 Logistics, Inc. | Driving Careers & Driver Operations',
    description:
      'Terminal 170 — Harrisburg (Lewisberry) and Terminal 176 — East Harrisburg (Middletown) driving careers and driver operations platform.',
  },
  icons: {
    icon: '/brand/favicon-32.png',
    apple: '/brand/apple-touch-icon.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${sairaCondensed.variable} ${ibmPlexSans.variable} ${ibmPlexMono.variable}`}
    >
      <body className="min-h-screen bg-[#F7F6F2] text-[#0E0B1F] antialiased" suppressHydrationWarning>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        {children}
        <Toaster position="top-right" richColors />
      </body>
    </html>
  );
}
