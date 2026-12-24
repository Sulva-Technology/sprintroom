/** Signal words from React Native, browsers and our own timeout. */
const NO_SIGNAL = /network request failed|failed to fetch|fetch failed|load failed|networkerror|abort|timed? ?out|not signed in right now|auth session missing/i;

/** For the few things only the server can do: say plainly when the problem is just signal. */
export function explainOnlineError(message: string): string {
  return NO_SIGNAL.test(message) ? "You're offline. This one needs a connection." : message;
}

const changes = (n: number) => (n === 1 ? '1 change' : `${n} changes`);

/** The one line shown when the phone and the server disagree, or null when all is well. */
export function describeSync(s: { online: boolean; pending: number; issues: unknown[]; error: string | null }): {
  tone: 'quiet' | 'alert';
  text: string;
} | null {
  if (s.issues.length > 0) return { tone: 'alert', text: `${changes(s.issues.length)} couldn't be saved. Tap to review.` };
  const offline = !s.online || Boolean(s.error && NO_SIGNAL.test(s.error));
  if (offline) {
    return { tone: 'quiet', text: s.pending ? `Offline. ${changes(s.pending)} saved on this phone.` : 'Offline. Everything still works.' };
  }
  if (s.error) return { tone: 'quiet', text: 'The server is having trouble. Your work is saved on this phone.' };
  return null;
}
