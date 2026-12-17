import { DEFAULT_OFFLINE_GRACE_DAYS, type AuthSession } from '@mecraft/core-bridge';

const authOrigin = 'https://xljpiwxamqzsqlvdwbvy.supabase.co';
// Public anon key published by meApps Web for this Supabase project.
const anonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhsanBpd3hhbXF6c3FsdmR3YnZ5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU0NDEzMDcsImV4cCI6MjExMTAxNzMwN30.KU32Ma4AB3GvL_apkcgsRbkeyzfOV1KUwhanY_yjZFA';

export class MeAppsSignInError extends Error {
  constructor(readonly code: 'invalid_credentials' | 'email_not_confirmed' | 'unavailable') {
    super(code);
  }
}

export async function signInToMeApps(email: string, password: string, signal: AbortSignal): Promise<AuthSession> {
  const response = await fetch(`${authOrigin}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    redirect: 'error',
    signal,
  }).catch(() => {
    signal.throwIfAborted();
    throw new MeAppsSignInError('unavailable');
  });
  if (response.status === 400 || response.status === 422) {
    const payload = await response.json().catch(() => null);
    signal.throwIfAborted();
    const code: unknown = payload?.error_code;
    if (code === 'email_not_confirmed' || code === 'invalid_credentials') {
      throw new MeAppsSignInError(code);
    }
    const messages = [payload?.msg, payload?.error_description].map(value =>
      typeof value === 'string' ? value.trim().toLowerCase() : '');
    if (messages.includes('email not confirmed')) throw new MeAppsSignInError('email_not_confirmed');
    if (messages.includes('invalid login credentials')) throw new MeAppsSignInError('invalid_credentials');
  }
  if (response.status === 408 || response.status >= 500) throw new MeAppsSignInError('unavailable');
  if (!response.ok) throw new Error('meApps sign-in request failed.');

  const { access_token, expires_in, user } = await response.json();
  if (typeof access_token !== 'string' || !access_token ||
      typeof expires_in !== 'number' || !Number.isFinite(expires_in) || expires_in <= 0 ||
      typeof user?.id !== 'string' || typeof user.email !== 'string' || typeof user.created_at !== 'string') {
    throw new Error('meApps returned an invalid session.');
  }
  const issuedAt = Date.now();
  return {
    user: { id: user.id, email: user.email, createdAt: user.created_at, tier: 'free_member' },
    accessToken: access_token,
    issuedAt,
    expiresAt: issuedAt + expires_in * 1000,
    offlineGracePeriodDays: DEFAULT_OFFLINE_GRACE_DAYS,
  };
}
