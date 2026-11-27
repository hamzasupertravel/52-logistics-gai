import { NextRequest, NextResponse } from 'next/server.js';
import { updateSession } from './lib/supabase/proxy';

export async function middleware(request: NextRequest | Request) {
  try {
    return await updateSession(request);
  } catch (err) {
    console.error('Middleware fallback triggered:', err);
    return NextResponse.next();
  }
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|brand/|assets/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico)$).*)',
  ],
};
