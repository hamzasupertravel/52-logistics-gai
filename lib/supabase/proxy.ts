import { NextRequest, NextResponse } from 'next/server';
import {
  getSupabasePublishableKey,
  getSupabaseUrl,
  hasSupabaseConfig,
  isStaging,
} from '@/lib/env';
import {
  shouldUseCrossSiteIframeCookies,
  STAGING_IFRAME_COOKIE_OPTIONS,
} from '@/lib/supabase/cookie-options';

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

const AUTH_SESSION_PREFIXES = [
  '/portal',
  '/recruiter',
  '/admin',
  '/api/portal',
  '/api/recruiter',
  '/api/admin',
];

const BASE64_PREFIX = 'base64-';
const MAX_CHUNK_SIZE = 3180;
// Must exceed GoTrueClient's 90s EXPIRY_MARGIN_MS so Server Components never try to rotate tokens silently
const REFRESH_LEEWAY_SECONDS = 120;
const COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
const AUTH_COOKIE_REGEX = /^(sb-[^-]+-auth-token)(?:\.(0|[1-9][0-9]*))?$/;
const RECENT_REFRESH_TTL_MS = 5000;
const MAX_RECENT_REFRESH_ENTRIES = 200;

interface StoredSessionPayload {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
  expires_in?: number;
  [key: string]: unknown;
}

type RefreshOutcome =
  | { kind: 'ok'; session: StoredSessionPayload }
  | { kind: 'invalid_token' }
  | { kind: 'transient_error' };

const inFlightRefreshes = new Map<string, Promise<RefreshOutcome>>();
const recentRefreshCache = new Map<
  string,
  { session: StoredSessionPayload; cachedUntil: number }
>();

function getCachedRefresh(cacheKey: string): StoredSessionPayload | null {
  const hit = recentRefreshCache.get(cacheKey);
  if (!hit) return null;
  if (Date.now() >= hit.cachedUntil) {
    recentRefreshCache.delete(cacheKey);
    return null;
  }
  return hit.session;
}

function setCachedRefresh(cacheKey: string, session: StoredSessionPayload) {
  const now = Date.now();
  if (recentRefreshCache.size >= MAX_RECENT_REFRESH_ENTRIES) {
    for (const [key, entry] of recentRefreshCache.entries()) {
      if (now >= entry.cachedUntil || recentRefreshCache.size >= MAX_RECENT_REFRESH_ENTRIES) {
        recentRefreshCache.delete(key);
      }
    }
  }
  recentRefreshCache.set(cacheKey, {
    session,
    cachedUntil: now + RECENT_REFRESH_TTL_MS,
  });
}

async function performSingleFlightRefresh(
  supabaseUrl: string,
  supabaseKey: string,
  refreshToken: string
): Promise<RefreshOutcome> {
  const cacheKey = `${supabaseUrl}::${refreshToken}`;
  const cachedSession = getCachedRefresh(cacheKey);
  if (cachedSession) {
    return { kind: 'ok', session: cachedSession };
  }

  const existing = inFlightRefreshes.get(cacheKey);
  if (existing) {
    return existing;
  }

  const promise = (async (): Promise<RefreshOutcome> => {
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
        body: JSON.stringify({ refresh_token: refreshToken }),
        signal: controller.signal,
      });
    } catch (err) {
      console.error('Session proxy error:', err);
      return { kind: 'transient_error' };
    } finally {
      clearTimeout(timeoutId);
    }

    if (refreshResponse.status === 400 || refreshResponse.status === 401) {
      return { kind: 'invalid_token' };
    }

    if (refreshResponse.status === 403) {
      return { kind: 'invalid_token' };
    }

    if (!refreshResponse.ok) {
      return { kind: 'transient_error' };
    }

    const refreshed = (await refreshResponse.json()) as StoredSessionPayload;
    if (!refreshed || typeof refreshed.access_token !== 'string') {
      return { kind: 'transient_error' };
    }

    if (typeof refreshed.expires_at !== 'number') {
      const expiresIn =
        typeof refreshed.expires_in === 'number' && Number.isFinite(refreshed.expires_in)
          ? refreshed.expires_in
          : 3600;
      refreshed.expires_at = Math.floor(Date.now() / 1000) + expiresIn;
    }

    const compactSession: StoredSessionPayload = {
      access_token: refreshed.access_token,
      refresh_token: refreshed.refresh_token,
      token_type: refreshed.token_type,
      expires_in: refreshed.expires_in,
      expires_at: refreshed.expires_at,
    };
    if (refreshed.user && typeof refreshed.user === 'object') {
      const u = refreshed.user as Record<string, unknown>;
      compactSession.user = {
        id: u.id,
        aud: u.aud,
        role: u.role,
        email: u.email,
        app_metadata: u.app_metadata,
        user_metadata: u.user_metadata,
      };
    }

    setCachedRefresh(cacheKey, compactSession);
    return { kind: 'ok', session: compactSession };
  })().finally(() => {
    inFlightRefreshes.delete(cacheKey);
  });

  inFlightRefreshes.set(cacheKey, promise);
  return promise;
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

function createCookieChunks(key: string, value: string): Array<{ name: string; value: string }> {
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
  cookies: Array<{ name: string; value: string }>,
  preferredKey: string | null
): { key: string; rawValue: string; existingNames: string[] } | null {
  const groups = new Map<string, { exact?: string; chunks: Array<{ index: number; name: string; value: string }>; names: string[] }>();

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

  const [key, entry] = groups.entries().next().value as [
    string,
    { exact?: string; chunks: Array<{ index: number; name: string; value: string }>; names: string[] },
  ];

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

export async function updateSession(rawRequest: NextRequest | Request) {
  const request =
    'nextUrl' in rawRequest &&
    'cookies' in rawRequest &&
    typeof rawRequest.cookies?.getAll === 'function'
      ? rawRequest
      : new NextRequest(rawRequest);

  let response = NextResponse.next();

  const pathname = request.nextUrl.pathname;
  const requiresNoStore = NO_STORE_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  const applySecurityHeaders = (res: NextResponse) => {
    if (requiresNoStore) {
      res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.headers.set('Pragma', 'no-cache');
      res.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    } else if (isStaging()) {
      res.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    }
  };

  applySecurityHeaders(response);

  // Only refresh auth cookies on routes that read the authenticated session
  const requiresSessionRefresh =
    pathname === '/auth' ||
    pathname.startsWith('/auth/mfa') ||
    AUTH_SESSION_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  const skipAuthRefresh =
    !hasSupabaseConfig() ||
    !requiresSessionRefresh ||
    pathname.startsWith('/api/auth/') ||
    pathname.startsWith('/auth/setup') ||
    pathname.startsWith('/auth/forgot-password') ||
    pathname.startsWith('/auth/reset-password');

  if (skipAuthRefresh) {
    return response;
  }

  try {
    const supabaseUrl = getSupabaseUrl();
    const supabaseKey = getSupabasePublishableKey();
    const allCookies = request.cookies.getAll();
    const preferredKey = getPreferredStorageKey(supabaseUrl);
    const cookieGroup =
      findAuthCookieGroup(allCookies, preferredKey) ?? findAuthCookieGroup(allCookies, null);

    // Public/anonymous requests with no sb-*-auth-token cookies require no auth refresh
    if (!cookieGroup) {
      return response;
    }

    const session = parseSessionCookieValue(cookieGroup.rawValue);
    if (!session || !session.refresh_token || typeof session.refresh_token !== 'string') {
      return response;
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    const expiresAt =
      typeof session.expires_at === 'number' && Number.isFinite(session.expires_at)
        ? session.expires_at
        : extractJwtExpiry(session.access_token);

    // Session token is still fresh — Node.js Server Components verify via getUser()
    if (expiresAt !== null && expiresAt > nowSeconds + REFRESH_LEEWAY_SECONDS) {
      return response;
    }

    const outcome = await performSingleFlightRefresh(
      supabaseUrl,
      supabaseKey,
      session.refresh_token
    );

    const useCrossSiteIframeCookies =
      shouldUseCrossSiteIframeCookies(request.headers) ||
      (isStaging() && request.nextUrl.protocol === 'https:');

    const cookieBaseOptions = {
      path: '/',
      sameSite: 'lax' as const,
      httpOnly: false,
      ...(useCrossSiteIframeCookies ? STAGING_IFRAME_COOKIE_OPTIONS : {}),
    };

    if (outcome.kind === 'invalid_token') {
      for (const name of cookieGroup.existingNames) {
        request.cookies.delete(name);
      }
      response = NextResponse.next({
        request: {
          headers: new Headers(request.headers),
        },
      });
      applySecurityHeaders(response);
      for (const name of cookieGroup.existingNames) {
        response.cookies.set(name, '', { ...cookieBaseOptions, maxAge: 0 });
      }
      return response;
    }

    if (outcome.kind !== 'ok') {
      return response;
    }

    const encodedPayload = BASE64_PREFIX + encodeBase64Url(JSON.stringify(outcome.session));
    const nextChunks = createCookieChunks(cookieGroup.key, encodedPayload);
    const nextNames = new Set(nextChunks.map((c) => c.name));
    const staleNames = cookieGroup.existingNames.filter((name) => !nextNames.has(name));

    for (const stale of staleNames) {
      request.cookies.delete(stale);
    }
    for (const chunk of nextChunks) {
      request.cookies.set(chunk.name, chunk.value);
    }

    response = NextResponse.next({
      request: {
        headers: new Headers(request.headers),
      },
    });
    applySecurityHeaders(response);

    for (const stale of staleNames) {
      response.cookies.set(stale, '', { ...cookieBaseOptions, maxAge: 0 });
    }
    for (const chunk of nextChunks) {
      response.cookies.set(chunk.name, chunk.value, {
        ...cookieBaseOptions,
        maxAge: COOKIE_MAX_AGE_SECONDS,
      });
    }
  } catch (err) {
    console.error('Session proxy error:', err);
  }

  return response;
}
