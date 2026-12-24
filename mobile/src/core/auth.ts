/** Sign-up, confirmation and password-reset rules. */

/** Supabase email codes are 6 digits by default and can be configured up to 10. */
export function normalizeCode(input: string): string {
  return input.replace(/\D/g, '').slice(0, 10);
}

export function isCompleteCode(code: string): boolean {
  return /^\d{6,10}$/.test(code);
}

export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

export function isEmail(input: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.trim());
}

/** Why a password can't be used, or null if it is fine. */
export function passwordProblem(password: string): string | null {
  return password.length < 6 ? 'Use at least 6 characters for your password.' : null;
}

export type StoredUser = { id: string; email: string | null };

/** The user in a session the auth library saved on this phone, or null if it holds none. */
export function readStoredUser(saved: string | null): StoredUser | null {
  try {
    const session = JSON.parse(saved ?? 'null') as { refresh_token?: string; user?: { id?: string; email?: string } } | null;
    return session?.refresh_token && session.user?.id ? { id: session.user.id, email: session.user.email ?? null } : null;
  } catch {
    return null;
  }
}

/**
 * Whether an auth event really means signed out. With no signal an expired login
 * can't be refreshed, and the library then reports "no session" while keeping it
 * on disk. That is a phone in a tunnel, not someone leaving.
 */
export function isSignedOut(event: string, hasSession: boolean, stored: StoredUser | null): boolean {
  return !hasSession && (event === 'SIGNED_OUT' || stored === null);
}
