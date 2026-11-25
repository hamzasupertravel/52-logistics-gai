import crypto from 'node:crypto';

export function generateSecureToken(bytes = 32): string {
  if (bytes < 32) {
    throw new Error('Token entropy must be at least 32 bytes.');
  }
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function verifyTokenHash(rawToken: string, expectedHash: string): boolean {
  const actualHash = hashToken(rawToken);
  const a = Buffer.from(actualHash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString('hex');

function getConfirmationSecret(): string {
  return process.env.SUPABASE_SECRET_KEY || process.env.CRON_SECRET || EPHEMERAL_FALLBACK_KEY;
}

export function signConfirmationRef(referenceNumber: string): string {
  return crypto
    .createHmac('sha256', getConfirmationSecret())
    .update(`confirm:${referenceNumber}`)
    .digest('base64url');
}

export function verifyConfirmationRef(referenceNumber: string, signature: string): boolean {
  if (!referenceNumber || !signature) return false;
  const expected = signConfirmationRef(referenceNumber);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

