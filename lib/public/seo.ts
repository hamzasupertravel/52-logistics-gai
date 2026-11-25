import type { Metadata } from 'next';
import { getSiteUrl, isStaging } from '@/lib/env';
import type { ApprovedSocialLink } from '@/components/layout/SiteFooter';
import type { PublicJob, PublicSiteSettings } from '@/lib/public/content';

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
  socialLinks: ApprovedSocialLink[]
) {
  const siteUrl = getSiteUrl();
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: '52 Logistics, Inc.',
    url: siteUrl,
    description:
      '52 Logistics, Inc. is a Harrisburg-based transportation company and independent contracted service provider supporting FedEx linehaul operations from Terminal 170.',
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
    ...(settings.address.verified
      ? {
          address: {
            '@type': 'PostalAddress',
            streetAddress: settings.address.street,
            addressLocality: settings.address.city,
            addressRegion: settings.address.state,
            postalCode: settings.address.zip,
            addressCountry: 'US',
          },
        }
      : {
          areaServed: {
            '@type': 'City',
            name: 'Harrisburg, PA',
          },
        }),
    ...(socialLinks.length > 0 ? { sameAs: socialLinks.map((s) => s.url) } : {}),
  };
}

export function buildJobPostingsJsonLd(jobs: PublicJob[]) {
  const siteUrl = getSiteUrl();
  return jobs.map((job) => ({
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: `${job.title} (${job.days_schedule})`,
    description: `${job.summary} Schedule: ${job.days_schedule}, ${job.hours_schedule}. ${job.standard_copy}`,
    employmentType: 'FULL_TIME',
    hiringOrganization: {
      '@type': 'Organization',
      name: '52 Logistics, Inc.',
      sameAs: siteUrl,
    },
    jobLocation: {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Harrisburg',
        addressRegion: 'PA',
        addressCountry: 'US',
      },
    },
    workHours: `${job.days_schedule}, ${job.hours_schedule}`,
    directApply: true,
    url: `${siteUrl}/apply?position=${encodeURIComponent(job.slug)}`,
  }));
}
