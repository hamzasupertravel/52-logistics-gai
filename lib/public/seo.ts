import type { Metadata } from 'next';
import { getSiteUrl, isStaging } from '@/lib/env';
import type { ApprovedSocialLink } from '@/components/layout/SiteFooter';
import type { PublicJob, PublicSiteSettings, PublicTerminal } from '@/lib/public/content';

export function buildPublicMetadata(params: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  const siteUrl = getSiteUrl();
  const canonicalUrl = `${siteUrl}${params.path === '/' ? '' : params.path}`;

  return {
    title: params.title,
    description: params.description,
    alternates: {
      canonical: canonicalUrl,
    },
    robots: isStaging()
      ? { index: false, follow: false }
      : { index: true, follow: true },
    openGraph: {
      title: `${params.title} | 52 Logistics, Inc.`,
      description: params.description,
      url: canonicalUrl,
      type: 'website',
      siteName: '52 Logistics, Inc.',
    },
    twitter: {
      card: 'summary_large_image',
      title: `${params.title} | 52 Logistics, Inc.`,
      description: params.description,
    },
  };
}

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function buildOrganizationJsonLd(
  settings: PublicSiteSettings,
  socialLinks: ApprovedSocialLink[],
  terminals: PublicTerminal[] = []
) {
  const siteUrl = getSiteUrl();
  const activeTerminals = terminals.filter((t) => t.is_active);
  const terminalLocations =
    activeTerminals.length > 0
      ? activeTerminals.map((t) => ({
          '@type': 'Place',
          name: t.name,
          ...(t.address_verified
            ? {
                address: {
                  '@type': 'PostalAddress',
                  streetAddress: t.street,
                  addressLocality: t.city,
                  addressRegion: t.state,
                  postalCode: t.zip,
                  addressCountry: 'US',
                },
              }
            : {
                address: {
                  '@type': 'PostalAddress',
                  addressLocality: t.city,
                  addressRegion: t.state,
                  addressCountry: 'US',
                },
              }),
        }))
      : [
          {
            '@type': 'Place',
            name: 'Terminal 170 — Harrisburg',
            address: {
              '@type': 'PostalAddress',
              addressLocality: 'Lewisberry',
              addressRegion: 'PA',
              addressCountry: 'US',
            },
          },
          {
            '@type': 'Place',
            name: 'Terminal 176 — East Harrisburg',
            address: {
              '@type': 'PostalAddress',
              addressLocality: 'Middletown',
              addressRegion: 'PA',
              addressCountry: 'US',
            },
          },
        ];

  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: '52 Logistics, Inc.',
    url: siteUrl,
    description:
      '52 Logistics, Inc. is an independent contracted service provider operating Linehaul URR, Hybrid and P&D URR, and Flex driving operations from Terminal 170 — Harrisburg (Lewisberry, PA) and Terminal 176 — East Harrisburg (Middletown, PA).',
    email: settings.contacts.office,
    contactPoint: [
      {
        '@type': 'ContactPoint',
        contactType: 'recruiting',
        email: settings.contacts.recruiting,
        areaServed: 'US-PA',
      },
      {
        '@type': 'ContactPoint',
        contactType: 'customer support',
        email: settings.contacts.office,
        areaServed: 'US-PA',
      },
    ],
    location: terminalLocations,
    areaServed: ['Lewisberry, PA', 'Middletown, PA'],
    ...(socialLinks.length > 0 ? { sameAs: socialLinks.map((s) => s.url) } : {}),
  };
}

export function buildJobPostingsJsonLd(jobs: PublicJob[]) {
  const siteUrl = getSiteUrl();
  return jobs.map((job) => {
    const linkedTerminal = Array.isArray(job.terminals) ? job.terminals[0] : job.terminals;
    let locality = 'Lewisberry';
    let postalCode: string | undefined;
    let streetAddress: string | undefined;

    if (linkedTerminal) {
      locality = linkedTerminal.city;
      if (linkedTerminal.address_verified) {
        streetAddress = linkedTerminal.street;
        postalCode = linkedTerminal.zip;
      }
    } else if (job.terminal_location.toLowerCase().includes('middletown') || job.terminal_location.includes('176')) {
      locality = 'Middletown';
    }

    const isFlex = job.slug === 'flex-driver-program' || job.position_type.toLowerCase().includes('flex');

    return {
      '@context': 'https://schema.org',
      '@type': 'JobPosting',
      title: `${job.title} (${job.days_schedule})`,
      description: `${job.summary} Schedule: ${job.days_schedule}, ${job.hours_schedule}. ${job.standard_copy}`,
      employmentType: isFlex ? 'CONTRACTOR' : 'FULL_TIME',
      hiringOrganization: {
        '@type': 'Organization',
        name: '52 Logistics, Inc.',
        sameAs: siteUrl,
      },
      jobLocation: isFlex
        ? [
            {
              '@type': 'Place',
              address: {
                '@type': 'PostalAddress',
                addressLocality: 'Lewisberry',
                addressRegion: 'PA',
                addressCountry: 'US',
              },
            },
            {
              '@type': 'Place',
              address: {
                '@type': 'PostalAddress',
                addressLocality: 'Middletown',
                addressRegion: 'PA',
                addressCountry: 'US',
              },
            },
          ]
        : {
            '@type': 'Place',
            address: {
              '@type': 'PostalAddress',
              ...(streetAddress ? { streetAddress } : {}),
              addressLocality: locality,
              addressRegion: 'PA',
              ...(postalCode ? { postalCode } : {}),
              addressCountry: 'US',
            },
          },
      workHours: `${job.days_schedule}, ${job.hours_schedule}`,
      directApply: true,
      url: `${siteUrl}/apply?position=${encodeURIComponent(job.slug)}`,
    };
  });
}
