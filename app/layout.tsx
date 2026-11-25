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
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-ibm-plex-sans',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-ibm-plex-mono',
  display: 'swap',
});

const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: '52 Logistics, Inc. | Harrisburg Linehaul Careers & Driver Operations',
    template: '%s | 52 Logistics, Inc.',
  },
  description:
    '52 Logistics, Inc. is an independent contracted service provider supporting FedEx linehaul operations from Harrisburg Terminal 170.',
  robots: isStaging()
    ? { index: false, follow: false }
    : { index: true, follow: true },
  openGraph: {
    title: '52 Logistics, Inc. | Harrisburg Linehaul Careers & Driver Operations',
    description:
      'Join a professional Harrisburg-based linehaul team built around safety, accountability, reliable equipment, and respect for the people behind every mile.',
    type: 'website',
    siteName: '52 Logistics, Inc.',
  },
  twitter: {
    card: 'summary_large_image',
    title: '52 Logistics, Inc. | Harrisburg Linehaul Careers & Driver Operations',
    description:
      'Harrisburg Terminal 170 linehaul careers and driver operations platform.',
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
