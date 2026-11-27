function cleanEnvValue(value: string | undefined): string {
  if (!value) return '';
  let trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeHttpUrl(raw: string, defaultProtocol: 'https' | 'http' = 'https'): string {
  const cleaned = cleanEnvValue(raw);
  if (!cleaned) return '';
  const withScheme = /^https?:\/\//i.test(cleaned)
    ? cleaned
    : `${defaultProtocol}://${cleaned.replace(/^\/+/, '')}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

export function getSupabaseUrl(): string {
  // Keep literal process.env access for Next.js client bundle inlining
  return normalizeHttpUrl(process.env.NEXT_PUBLIC_SUPABASE_URL || '', 'https');
}

export function getSupabasePublishableKey(): string {
  // Keep literal process.env access for Next.js client bundle inlining
  return cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}

export function getSupabaseSecretKey(): string {
  return cleanEnvValue(process.env.SUPABASE_SECRET_KEY);
}

export function hasSupabaseConfig(): boolean {
  const url = getSupabaseUrl();
  const key = getSupabasePublishableKey();
  return Boolean(url && key.length > 10);
}

export function hasSupabaseAdminConfig(): boolean {
  return hasSupabaseConfig() && getSupabaseSecretKey().length > 10;
}

export function hasSmtpConfig(): boolean {
  return Boolean(
    cleanEnvValue(process.env.SMTP_HOST) &&
      cleanEnvValue(process.env.SMTP_PORT) &&
      cleanEnvValue(process.env.SMTP_USER) &&
      cleanEnvValue(process.env.SMTP_PASS) &&
      cleanEnvValue(process.env.SMTP_FROM)
  );
}

export function isStaging(): boolean {
  return cleanEnvValue(process.env.APP_ENV).toLowerCase() !== 'production';
}

export function getSiteUrl(): string {
  const explicitSite = normalizeHttpUrl(process.env.NEXT_PUBLIC_SITE_URL || '', 'https');
  if (explicitSite) return explicitSite;

  const appUrl = normalizeHttpUrl(process.env.APP_URL || '', 'https');
  if (appUrl) return appUrl;

  const vercelProd = normalizeHttpUrl(
    process.env.VERCEL_PROJECT_PRODUCTION_URL || '',
    'https'
  );
  if (vercelProd) return vercelProd;

  const vercelPreview = normalizeHttpUrl(process.env.VERCEL_URL || '', 'https');
  if (vercelPreview) return vercelPreview;

  return 'http://localhost:3000';
}

export function getRequestSiteUrl(request: Pick<Request, 'headers' | 'url'>): string {
  const explicitSite = normalizeHttpUrl(process.env.NEXT_PUBLIC_SITE_URL || '', 'https');
  if (!isStaging() && explicitSite) {
    return explicitSite;
  }

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const hostHeader = forwardedHost || request.headers.get('host')?.split(',')[0]?.trim() || '';
  if (hostHeader) {
    const forwardedProto = request.headers
      .get('x-forwarded-proto')
      ?.split(',')[0]
      ?.trim()
      .toLowerCase();
    const isLocal =
      hostHeader.startsWith('localhost') ||
      hostHeader.startsWith('127.0.0.1') ||
      hostHeader.startsWith('[::1]');
    const proto = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : isLocal ? 'http' : 'https';
    const resolved = normalizeHttpUrl(`${proto}://${hostHeader}`, proto);
    if (resolved) return resolved;
  }

  try {
    const urlOrigin = new URL(request.url).origin;
    const normalized = normalizeHttpUrl(urlOrigin, 'https');
    if (normalized) return normalized;
  } catch {
    // Fall back to configured site URL
  }

  return getSiteUrl();
}
