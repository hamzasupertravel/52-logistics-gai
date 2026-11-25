import type { NextConfig } from 'next';

const isStaging = (process.env.APP_ENV || '').trim().replace(/^(['"])(.*)\1$/, '$2').toLowerCase() !== 'production';

const rawSupabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '')
  .trim()
  .replace(/^(['"])(.*)\1$/, '$2')
  .trim();
const normalizedSupabaseUrl =
  rawSupabaseUrl && !/^https?:\/\//i.test(rawSupabaseUrl)
    ? `https://${rawSupabaseUrl}`
    : rawSupabaseUrl;
let supabaseHostname = '';
try {
  if (normalizedSupabaseUrl) {
    supabaseHostname = new URL(normalizedSupabaseUrl).hostname;
  }
} catch {
  // Invalid or unset URL during initial setup
}

const cspDirectives = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabaseHostname ? `https://${supabaseHostname}` : ''}`.trim(),
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseHostname ? `https://${supabaseHostname} wss://${supabaseHostname}` : ''}`.trim(),
  "media-src 'self' blob:",
  isStaging
    ? "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.run.app"
    : "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    remotePatterns: supabaseHostname
      ? [
          {
            protocol: 'https',
            hostname: supabaseHostname,
            port: '',
            pathname: '/storage/v1/object/**',
          },
        ]
      : [],
  },
  ...(process.env.VERCEL ? {} : { output: 'standalone' as const }),
  async headers() {
    const securityHeaders = [
      { key: 'Content-Security-Policy', value: cspDirectives },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-DNS-Prefetch-Control', value: 'off' },
      {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
      },
      {
        key: 'Strict-Transport-Security',
        value: 'max-age=31536000; includeSubDomains',
      },
    ];

    if (isStaging) {
      securityHeaders.push({
        key: 'X-Robots-Tag',
        value: 'noindex, nofollow, noarchive',
      });
    }

    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ];
  },
  webpack: (config, { dev }) => {
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    if (dev && process.env.DISABLE_HMR === 'true') {
      config.watchOptions = {
        ignored: /.*/,
      };
    }
    return config;
  },
};

export default nextConfig;
