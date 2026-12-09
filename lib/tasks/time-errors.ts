/** Turn a Postgres/PostgREST error from time_entries into something a person can act on. */
export function friendlyTimeError(error: { code?: string | null; message?: string | null } | null | undefined): string {
  if (!error) return 'Something went wrong'
  const message = error.message ?? ''
  if (error.code === '42501' || /row-level security/i.test(message)) return 'You do not have permission to log time on this task'
  if (/Task not found/.test(message) || error.code === '23503') return 'Task not found'
  if (/minutes_range/.test(message)) return 'Enter a duration between 1 minute and 24 hours'
  if (/note_length/.test(message)) return 'Note is too long (500 characters max)'
  return 'Something went wrong. Please try again.'
}
