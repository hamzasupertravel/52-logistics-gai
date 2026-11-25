import type { MetadataRoute } from 'next';
import { getSiteUrl, isStaging } from '@/lib/env';

export default function sitemap(): MetadataRoute.Sitemap {
  if (isStaging()) {
    return [];
  }

  const baseUrl = getSiteUrl();
  const publicRoutes = [
    '',
    '/about',
    '/careers',
    '/driver-resources',
    '/contact',
    '/faq',
    '/privacy',
    '/applicant-notice',
    '/terms',
    '/accessibility',
  ];

  return publicRoutes.map((route) => ({
    url: `${baseUrl}${route}`,
    changeFrequency: route === '/careers' ? 'daily' : 'weekly',
    priority: route === '' || route === '/careers' ? 1 : 0.7,
  }));
}
