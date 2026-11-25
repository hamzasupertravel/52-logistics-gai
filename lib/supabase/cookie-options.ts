import { isStaging } from '@/lib/env';

interface HeaderLike {
  get(name: string): string | null;
}

export function shouldUseCrossSiteIframeCookies(headerSource: HeaderLike): boolean {
  if (!isStaging()) {
    return false;
  }

  const forwardedProto = headerSource.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const origin = headerSource.get('origin') || '';
  const referer = headerSource.get('referer') || '';
  const host = headerSource.get('x-forwarded-host') || headerSource.get('host') || '';
  const fetchSite = headerSource.get('sec-fetch-site') || '';

  return (
    forwardedProto === 'https' ||
    origin.startsWith('https://') ||
    referer.startsWith('https://') ||
    host.endsWith('.run.app') ||
    fetchSite === 'cross-site'
  );
}

export const STAGING_IFRAME_COOKIE_OPTIONS = {
  sameSite: 'none' as const,
  secure: true,
  partitioned: true,
};
