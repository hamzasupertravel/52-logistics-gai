const NO_STORE_PREFIXES = [
  '/auth',
  '/portal',
  '/recruiter',
  '/admin',
  '/apply/resume',
  '/apply/missing',
  '/apply/confirmation',
  '/api',
  '/forbidden',
];

const BASE64_PREFIX = 'base64-';
const MAX_CHUNK_SIZE = 3180;
const REFRESH_LEEWAY_SECONDS = 60;
const COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
const AUTH_COOKIE_REGEX = /^(sb-[^-]+-auth-token)(?:\.(0|[1-9][0-9]*))?$/;

interface StoredSessionPayload {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
  expires_in?: number;
  [key: string]: unknown;
}

interface CookieEntry {
  name: string;
  value: string;
}

interface CookieOptions {
  path: string;
  sameSite: 'lax' | 'none';
  httpOnly: boolean;
  secure?: boolean;
  partitioned?: boolean;
  maxAge?: number;
}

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

function normalizeHttpUrl(raw: string): string {
  const cleaned = cleanEnvValue(raw);
  if (!cleaned) return '';
  const withScheme = /^https?:\/\//i.test(cleaned)
    ? cleaned
    : `https://${cleaned.replace(/^\/+/, '')}`;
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

function isStaging(): boolean {
  return cleanEnvValue(process.env.APP_ENV).toLowerCase() !== 'production';
}

function getSupabaseUrl(): string {
  return normalizeHttpUrl(process.env.NEXT_PUBLIC_SUPABASE_URL || '');
}

function getSupabasePublishableKey(): string {
  return cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}

function hasSupabaseConfig(): boolean {
  const url = getSupabaseUrl();
  const key = getSupabasePublishableKey();
  return Boolean(url && key.length > 10);
}

function shouldUseCrossSiteIframeCookies(headers: Headers): boolean {
  if (!isStaging()) {
    return false;
  }

  const forwardedProto = headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const origin = headers.get('origin') || '';
  const referer = headers.get('referer') || '';
  const host = headers.get('x-forwarded-host') || headers.get('host') || '';
  const fetchSite = headers.get('sec-fetch-site') || '';

  return (
    forwardedProto === 'https' ||
    origin.startsWith('https://') ||
    referer.startsWith('https://') ||
    host.endsWith('.run.app') ||
    fetchSite === 'cross-site'
  );
}

function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/').replace(/[\s=]/g, '');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function createCookieChunks(key: string, value: string): CookieEntry[] {
  let encodedValue = encodeURIComponent(value);
  if (encodedValue.length <= MAX_CHUNK_SIZE) {
    return [{ name: key, value }];
  }

  const chunks: string[] = [];
  while (encodedValue.length > 0) {
    let head = encodedValue.slice(0, MAX_CHUNK_SIZE);
    const lastEscape = head.lastIndexOf('%');
    if (lastEscape > MAX_CHUNK_SIZE - 3) {
      head = head.slice(0, lastEscape);
    }

    let decodedHead = '';
    while (head.length > 0) {
      try {
        decodedHead = decodeURIComponent(head);
        break;
      } catch (err) {
        if (err instanceof URIError && head.at(-3) === '%' && head.length > 3) {
          head = head.slice(0, head.length - 3);
        } else {
          throw err;
        }
      }
    }

    chunks.push(decodedHead);
    encodedValue = encodedValue.slice(head.length);
  }

  return chunks.map((chunkValue, index) => ({
    name: `${key}.${index}`,
    value: chunkValue,
  }));
}

function parseCookieHeader(headerValue: string | null): CookieEntry[] {
  if (!headerValue) return [];
  const entries: CookieEntry[] = [];
  for (const part of headerValue.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = trimmed.slice(0, eqIndex).trim();
    const rawVal = trimmed.slice(eqIndex + 1).trim();
    let value = rawVal;
    try {
      value = decodeURIComponent(rawVal);
    } catch {
      value = rawVal;
    }
    entries.push({ name, value });
  }
  return entries;
}

function serializeSetCookie(name: string, value: string, options: CookieOptions): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${options.path}`];
  if (typeof options.maxAge === 'number') {
    parts.push(`Max-Age=${options.maxAge}`);
  }
  parts.push(`SameSite=${options.sameSite === 'none' ? 'None' : 'Lax'}`);
  if (options.secure) {
    parts.push('Secure');
  }
  if (options.partitioned) {
    parts.push('Partitioned');
  }
  if (options.httpOnly) {
    parts.push('HttpOnly');
  }
  return parts.join('; ');
}

function extractJwtExpiry(accessToken: string | undefined): number | null {
  if (!accessToken || typeof accessToken !== 'string') return null;
  const parts = accessToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(decodeBase64Url(parts[1])) as { exp?: unknown };
    return typeof claims.exp === 'number' && Number.isFinite(claims.exp) ? claims.exp : null;
  } catch {
    return null;
  }
}

function parseSessionCookieValue(rawValue: string): StoredSessionPayload | null {
  try {
    const jsonText = rawValue.startsWith(BASE64_PREFIX)
      ? decodeBase64Url(rawValue.slice(BASE64_PREFIX.length))
      : rawValue;
    const parsed = JSON.parse(jsonText) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as StoredSessionPayload;
  } catch {
    return null;
  }
}

function findAuthCookieGroup(
  cookies: CookieEntry[],
  preferredKey: string | null
): { key: string; rawValue: string; existingNames: string[] } | null {
  const groups = new Map<
    string,
    { exact?: string; chunks: Array<{ index: number; name: string; value: string }>; names: string[] }
  >();

  for (const cookie of cookies) {
    const match = cookie.name.match(AUTH_COOKIE_REGEX);
    if (!match) continue;
    const baseKey = match[1];
    if (preferredKey && baseKey !== preferredKey) continue;

    let entry = groups.get(baseKey);
    if (!entry) {
      entry = { chunks: [], names: [] };
      groups.set(baseKey, entry);
    }
    entry.names.push(cookie.name);
    if (match[2] === undefined) {
      entry.exact = cookie.value;
    } else {
      entry.chunks.push({
        index: Number.parseInt(match[2], 10),
        name: cookie.name,
        value: cookie.value,
      });
    }
  }

  if (groups.size === 0) {
    return null;
  }

  const first = groups.entries().next().value;
  if (!first) {
    return null;
  }
  const [key, entry] = first;

  let rawValue = '';
  if (typeof entry.exact === 'string' && entry.exact.length > 0) {
    rawValue = entry.exact;
  } else if (entry.chunks.length > 0) {
    entry.chunks.sort((a, b) => a.index - b.index);
    rawValue = entry.chunks.map((c) => c.value).join('');
  }

  if (!rawValue) {
    return null;
  }

  return {
    key,
    rawValue,
    existingNames: entry.names,
  };
}

function getPreferredStorageKey(supabaseUrl: string): string | null {
  try {
    const host = new URL(supabaseUrl).hostname;
    const ref = host.split('.')[0];
    return ref ? `sb-${ref}-auth-token` : null;
  } catch {
    return null;
  }
}

function buildNextResponseHeaders(requiresNoStore: boolean): Headers {
  const headers = new Headers();
  headers.set('x-middleware-next', '1');
  if (requiresNoStore) {
    headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    headers.set('Pragma', 'no-cache');
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  } else if (isStaging()) {
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }
  return headers;
}

function applyForwardedRequestCookies(
  responseHeaders: Headers,
  requestHeaders: Headers,
  updatedCookies: CookieEntry[]
): void {
  const merged = new Headers(requestHeaders);
  if (updatedCookies.length > 0) {
    merged.set(
      'cookie',
      updatedCookies.map((c) => `${c.name}=${encodeURIComponent(c.value)}`).join('; ')
    );
  } else {
    merged.delete('cookie');
  }

  const keys: string[] = [];
  merged.forEach((value, key) => {
    responseHeaders.set(`x-middleware-request-${key}`, value);
    keys.push(key);
  });
  responseHeaders.set('x-middleware-override-headers', keys.join(','));
}

export async function middleware(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const requiresNoStore = NO_STORE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
    const responseHeaders = buildNextResponseHeaders(requiresNoStore);

    if (!hasSupabaseConfig() || pathname.startsWith('/api/auth/')) {
      return new Response(null, { status: 200, headers: responseHeaders });
    }

    try {
      const supabaseUrl = getSupabaseUrl();
      const supabaseKey = getSupabasePublishableKey();
      const allCookies = parseCookieHeader(request.headers.get('cookie'));
      const preferredKey = getPreferredStorageKey(supabaseUrl);
      const cookieGroup =
        findAuthCookieGroup(allCookies, preferredKey) ?? findAuthCookieGroup(allCookies, null);

      if (!cookieGroup) {
        return new Response(null, { status: 200, headers: responseHeaders });
      }

      const session = parseSessionCookieValue(cookieGroup.rawValue);
      if (!session || !session.refresh_token || typeof session.refresh_token !== 'string') {
        return new Response(null, { status: 200, headers: responseHeaders });
      }

      const nowSeconds = Math.floor(Date.now() / 1000);
      const expiresAt =
        typeof session.expires_at === 'number' && Number.isFinite(session.expires_at)
          ? session.expires_at
          : extractJwtExpiry(session.access_token);

      if (expiresAt !== null && expiresAt > nowSeconds + REFRESH_LEEWAY_SECONDS) {
        return new Response(null, { status: 200, headers: responseHeaders });
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);

      let refreshResponse: Response;
      try {
        refreshResponse = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: supabaseKey,
            Authorization: `Bearer ${supabaseKey}`,
          },
          body: JSON.stringify({ refresh_token: session.refresh_token }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const useCrossSiteIframeCookies =
        shouldUseCrossSiteIframeCookies(request.headers) ||
        (isStaging() && url.protocol === 'https:');

      const cookieBaseOptions: CookieOptions = useCrossSiteIframeCookies
        ? {
            path: '/',
            sameSite: 'none',
            httpOnly: false,
            secure: true,
            partitioned: true,
          }
        : {
            path: '/',
            sameSite: 'lax',
            httpOnly: false,
          };

      if (refreshResponse.status === 400 || refreshResponse.status === 401) {
        const staleSet = new Set(cookieGroup.existingNames);
        const remainingCookies = allCookies.filter((c) => !staleSet.has(c.name));
        applyForwardedRequestCookies(responseHeaders, request.headers, remainingCookies);

        for (const name of cookieGroup.existingNames) {
          responseHeaders.append(
            'set-cookie',
            serializeSetCookie(name, '', { ...cookieBaseOptions, maxAge: 0 })
          );
        }
        return new Response(null, { status: 200, headers: responseHeaders });
      }

      if (!refreshResponse.ok) {
        return new Response(null, { status: 200, headers: responseHeaders });
      }

      const refreshed = (await refreshResponse.json()) as StoredSessionPayload;
      if (!refreshed || typeof refreshed.access_token !== 'string') {
        return new Response(null, { status: 200, headers: responseHeaders });
      }

      if (typeof refreshed.expires_at !== 'number') {
        const expiresIn =
          typeof refreshed.expires_in === 'number' && Number.isFinite(refreshed.expires_in)
            ? refreshed.expires_in
            : 3600;
        refreshed.expires_at = Math.floor(Date.now() / 1000) + expiresIn;
      }

      const encodedPayload = BASE64_PREFIX + encodeBase64Url(JSON.stringify(refreshed));
      const nextChunks = createCookieChunks(cookieGroup.key, encodedPayload);
      const nextNames = new Set(nextChunks.map((c) => c.name));
      const staleNames = cookieGroup.existingNames.filter((name) => !nextNames.has(name));
      const replaceNames = new Set([...cookieGroup.existingNames, ...nextNames]);

      const updatedCookies = [
        ...allCookies.filter((c) => !replaceNames.has(c.name)),
        ...nextChunks,
      ];
      applyForwardedRequestCookies(responseHeaders, request.headers, updatedCookies);

      for (const stale of staleNames) {
        responseHeaders.append(
          'set-cookie',
          serializeSetCookie(stale, '', { ...cookieBaseOptions, maxAge: 0 })
        );
      }
      for (const chunk of nextChunks) {
        responseHeaders.append(
          'set-cookie',
          serializeSetCookie(chunk.name, chunk.value, {
            ...cookieBaseOptions,
            maxAge: COOKIE_MAX_AGE_SECONDS,
          })
        );
      }
    } catch (err) {
      console.error('Session proxy error:', err);
    }

    return new Response(null, { status: 200, headers: responseHeaders });
  } catch (err) {
    console.error('Middleware fallback triggered:', err);
    return new Response(null, {
      status: 200,
      headers: { 'x-middleware-next': '1' },
    });
  }
}

export default middleware;

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|brand/|assets/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico)$).*)',
  ],
};
