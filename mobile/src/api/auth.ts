/**
 * Account flows that finish inside the app. Email confirmation and password
 * reset use the code from the email instead of a link, so nothing opens a
 * browser. The Supabase email templates must contain {{ .Token }}; see
 * docs/DEPLOY.md, "Mobile sign-up and password reset".
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { normalizeEmail } from '@/core/auth';
import { db, supabase, supabaseKey, supabaseUrl } from '@/lib/supabase';
import { local } from '@/offline';

import { done, fail, failOnline, type Result } from './result';

export async function signIn(email: string, password: string): Promise<Result<{ needsCode: boolean }>> {
  const { error } = await supabase.auth.signInWithPassword({ email: normalizeEmail(email), password });
  if (error?.code === 'email_not_confirmed') return { ok: true, data: { needsCode: true } };
  return error ? failOnline(error.message) : { ok: true, data: { needsCode: false } };
}

/** `needsCode` is false only when the project has email confirmation turned off. */
export async function signUp(fullName: string, email: string, password: string): Promise<Result<{ needsCode: boolean }>> {
  const { data, error } = await supabase.auth.signUp({
    email: normalizeEmail(email),
    password,
    // Same metadata as the web, so the profile and personal-workspace triggers behave identically.
    options: { data: { full_name: fullName.trim() } },
  });
  if (error) return failOnline(error.message);
  return { ok: true, data: { needsCode: !data.session } };
}

/** Confirms the address and signs in; the auth listener then opens the app. */
export async function confirmSignUp(email: string, code: string): Promise<Result> {
  const { error } = await supabase.auth.verifyOtp({ email: normalizeEmail(email), token: code, type: 'email' });
  return error ? failOnline(error.message) : done;
}

export async function resendSignUpCode(email: string): Promise<Result> {
  const { error } = await supabase.auth.resend({ type: 'signup', email: normalizeEmail(email) });
  return error ? failOnline(error.message) : done;
}

/**
 * Reports success whether or not the address has an account, like the web, so
 * the form can't be used to find out who is registered. Rate limits and network
 * failures say nothing about the account and are shown.
 */
export async function requestPasswordReset(email: string): Promise<Result> {
  const { error } = await supabase.auth.resetPasswordForEmail(normalizeEmail(email));
  if (error && (error.status === 429 || error.status === 0 || error.status === undefined)) return failOnline(error.message);
  return done;
}

/**
 * Verifies a reset code on a separate, in-memory client. Verifying signs that
 * client in; doing it on the main client would open the app before the new
 * password had been saved. The code works once, so the verified client is kept
 * for a retry if the new password is refused.
 */
export function createPasswordReset(email: string) {
  let verified: SupabaseClient | null = null;
  return async (code: string, password: string): Promise<Result> => {
    if (!verified) {
      const client = createClient(supabaseUrl, supabaseKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sprintroom.recovery' },
      });
      const { error } = await client.auth.verifyOtp({ email: normalizeEmail(email), token: code, type: 'recovery' });
      if (error) return failOnline(error.message);
      verified = client;
    }
    const { error } = await verified.auth.updateUser({ password });
    if (error) return failOnline(error.message);
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: normalizeEmail(email), password });
    return signInError ? failOnline(signInError.message) : done;
  };
}

export async function changePassword(password: string): Promise<Result> {
  const { error } = await supabase.auth.updateUser({ password });
  return error ? failOnline(error.message) : done;
}

export async function updateFullName(userId: string, fullName: string): Promise<Result> {
  const updated = local().update('profiles', userId, { full_name: fullName.trim() }, 'Your name');
  return updated ? done : fail('Could not update your profile');
}

/** Permanently deletes the signed-in user. Rules live in delete_my_account(). */
export async function deleteMyAccount(avatarUrl: string | null): Promise<Result> {
  const { error } = await db.rpc('delete_my_account');
  if (error) return failOnline(error.message);
  // Best effort: the account is gone either way. The access token still owns the file until it expires.
  const file = avatarUrl?.split('/avatars/')[1]?.split('?')[0];
  if (file) await supabase.storage.from('avatars').remove([decodeURIComponent(file)]).catch(() => undefined);
  return done;
}
