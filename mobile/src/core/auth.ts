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
