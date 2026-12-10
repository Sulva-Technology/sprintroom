import { stripMentions } from '@/lib/tasks/mentions'

export function describeNotification(n: {
  type: string
  actorName: string | null
  taskTitle: string | null
  body: string | null
}): string {
  const who = n.actorName ?? 'Someone'
  // Bodies are already stored as plain text, but never show raw markup if an older or hand-written row has a token.
  const body = n.body ? stripMentions(n.body) : null
  const task = n.taskTitle ? `"${n.taskTitle}"` : 'a task'
  switch (n.type) {
    case 'assigned':
      return `${who} assigned you ${task}`
    case 'comment':
      return `${who} commented on ${task}${body ? `: ${body}` : ''}`
    case 'mention':
      return `${who} mentioned you on ${task}${body ? `: ${body}` : ''}`
    case 'blocked':
      return `${who} marked ${task} blocked${body ? `: ${body}` : ''}`
    default:
      return `${who} updated ${task}`
  }
}
