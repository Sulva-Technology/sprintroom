/** Turn a Postgres/PostgREST error from the subtask + dependency triggers into something a person can act on. */
export function friendlyHierarchyError(error: { code?: string | null; message?: string | null } | null | undefined): string {
  if (!error) return 'Something went wrong'
  const message = error.message ?? ''

  // Messages raised by our own triggers are written for users — pass them through.
  const ours = [
    'A task cannot be its own parent',
    'Parent task not found',
    'A subtask must be in the same project as its parent',
    'Subtasks cannot have their own subtasks',
    'A task that has subtasks cannot become a subtask',
    'A task cannot depend on itself',
    'This dependency would create a loop',
    'Tasks must be in the same workspace',
    'Prerequisite task not found',
    'Task not found',
  ]
  const hit = ours.find((m) => message.includes(m))
  if (hit) return hit

  if (error.code === '23505') return 'That dependency already exists'
  if (error.code === '42501' || /row-level security/i.test(message)) return 'You do not have permission to change this'
  return 'Something went wrong. Please try again.'
}
