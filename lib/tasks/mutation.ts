/**
 * Server actions in this app report failure two ways: by RETURNING `{ error }` /
 * `{ success: false }`, or (network drop, 500, bad config) by THROWING. A throw
 * escaping a React transition is routed to the nearest error boundary and takes
 * the whole page down, so every client-side mutation funnels through here.
 */

/** The user-facing message for a returned failure, or null when the call succeeded. */
export function mutationError(result: unknown, fallback = 'Something went wrong'): string | null {
  if (!result || typeof result !== 'object') return null
  const r = result as { error?: unknown; success?: boolean }
  if (r.error) {
    if (typeof r.error === 'string') return r.error
    const message = (r.error as { message?: unknown }).message
    return typeof message === 'string' && message ? message : fallback
  }
  if (r.success === false) return fallback
  return null
}

/** Run a server action; resolve to an error message instead of ever rejecting. */
export async function runMutation(
  run: () => Promise<unknown>,
  fallback = 'Something went wrong. Your change was not saved.'
): Promise<string | null> {
  try {
    return mutationError(await run(), fallback)
  } catch {
    return fallback
  }
}
