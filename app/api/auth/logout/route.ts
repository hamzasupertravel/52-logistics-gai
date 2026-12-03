import { NextRequest, NextResponse } from 'next/server';
import { createSupabasePublicClient } from '@/lib/supabase/server';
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
import { recordAuditEvent } from '@/lib/audit';

const AUTH_COOKIE_REGEX = /^(sb-[^-]+-auth-token)(?:\.(0|[1-9][0-9]*))?$/;
const AUTH_CODE_VERIFIER_REGEX = /^sb-[^-]+-auth-token-code-verifier$/;
const BASE64_PREFIX = 'base64-';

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

function extractAccessTokenFromCookies(
  allCookies: Array<{ name: string; value: string }>
): string | null {
  const groups = new Map<
    string,
    { exact?: string; chunks: Array<{ index: number; value: string }> }
  >();

  for (const cookie of allCookies) {
    const match = cookie.name.match(AUTH_COOKIE_REGEX);
    if (!match) continue;
    const baseKey = match[1];
    let entry = groups.get(baseKey);
    if (!entry) {
      entry = { chunks: [] };
      groups.set(baseKey, entry);
    }
    if (match[2] === undefined) {
      entry.exact = cookie.value;
    } else {
      entry.chunks.push({
        index: Number.parseInt(match[2], 10),
        value: cookie.value,
      });
    }
  }

  for (const entry of groups.values()) {
    let rawValue = '';
    if (typeof entry.exact === 'string' && entry.exact.length > 0) {
      rawValue = entry.exact;
    } else if (entry.chunks.length > 0) {
      entry.chunks.sort((a, b) => a.index - b.index);
      rawValue = entry.chunks.map((c) => c.value).join('');
    }
    if (!rawValue) continue;
    try {
      const jsonText = rawValue.startsWith(BASE64_PREFIX)
        ? decodeBase64Url(rawValue.slice(BASE64_PREFIX.length))
        : rawValue;
      const parsed = JSON.parse(jsonText) as { access_token?: unknown };
      if (typeof parsed?.access_token === 'string' && parsed.access_token.length > 0) {
        return parsed.access_token;
      }
    } catch {
      // Ignore malformed cookies on sign-out
    }
  }

  return null;
}

export async function POST(request: NextRequest) {
  const allCookies = request.cookies.getAll();
  const accessToken = extractAccessTokenFromCookies(allCookies);

  if (accessToken && hasSupabaseConfig()) {
    try {
      const publicClient = createSupabasePublicClient();
      if (publicClient) {
        const {
          data: { user },
        } = await publicClient.auth.getUser(accessToken);

        if (user) {
          await recordAuditEvent({
            actorId: user.id,
            actorEmail: user.email ?? null,
            action: 'auth_logout',
            entityType: 'auth',
            entityId: user.id,
            ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
          });
        }
      }
    } catch {
      // Ignore expired/invalid tokens while logging out
    }

    try {
      await fetch(`${getSupabaseUrl()}/auth/v1/logout?scope=global`, {
        method: 'POST',
        headers: {
          apikey: getSupabasePublishableKey(),
          Authorization: `Bearer ${accessToken}`,
        },
      });
    } catch {
      // Best-effort server-side session revocation
    }
  }

  const response = NextResponse.json({ ok: true, redirectTo: '/auth' });
  const useCrossSiteIframeCookies =
    shouldUseCrossSiteIframeCookies(request.headers) ||
    (isStaging() && request.nextUrl.protocol === 'https:');
  const cookieBaseOptions = {
    path: '/',
    sameSite: 'lax' as const,
    httpOnly: false,
    ...(useCrossSiteIframeCookies ? STAGING_IFRAME_COOKIE_OPTIONS : {}),
    maxAge: 0,
  };

  for (const cookie of allCookies) {
    if (AUTH_COOKIE_REGEX.test(cookie.name) || AUTH_CODE_VERIFIER_REGEX.test(cookie.name)) {
      response.cookies.set(cookie.name, '', cookieBaseOptions);
    }
  }

  return response;
}
