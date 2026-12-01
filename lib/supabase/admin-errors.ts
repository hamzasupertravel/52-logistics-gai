export const MISSING_SUPABASE_SECRET_ERROR =
  'SUPABASE_SECRET_KEY is not configured on this server. Admin and recruiting database records cannot be loaded until SUPABASE_SECRET_KEY is added to the environment and the server is restarted.';

export function firstQueryErrorMessage(
  errors: Array<{ message?: string } | null | undefined>,
  contextLabel = 'Database query failed'
): string | null {
  for (const err of errors) {
    if (err && typeof err.message === 'string' && err.message.trim().length > 0) {
      return `${contextLabel}: ${err.message}`;
    }
  }
  return null;
}
