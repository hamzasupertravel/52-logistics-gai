import type { MetadataRoute } from 'next';
import { getSiteUrl, isStaging } from '@/lib/env';

export default function robots(): MetadataRoute.Robots {
  if (isStaging()) {
    return {
      rules: [
        {
          userAgent: '*',
          disallow: '/',
        },
      ],
    };
  }

  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/about',
          '/careers',
          '/driver-resources',
          '/contact',
          '/faq',
          '/privacy',
          '/applicant-notice',
          '/terms',
          '/accessibility',
        ],
        disallow: [
          '/auth',
          '/portal',
          '/recruiter',
          '/admin',
          '/apply/resume',
          '/apply/missing',
          '/apply/confirmation',
          '/api',
          '/forbidden',
        ],
      },
    ],
    sitemap: `${getSiteUrl()}/sitemap.xml`,
  };
}
