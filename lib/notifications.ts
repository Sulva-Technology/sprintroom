export function describeNotification(n: {
  type: string
  actorName: string | null
  taskTitle: string | null
  body: string | null
}): string {
  const who = n.actorName ?? 'Someone'
  const task = n.taskTitle ? `"${n.taskTitle}"` : 'a task'
  switch (n.type) {
    case 'assigned':
      return `${who} assigned you ${task}`
    case 'comment':
      return `${who} commented on ${task}${n.body ? `: ${n.body}` : ''}`
    case 'blocked':
      return `${who} marked ${task} blocked${n.body ? `: ${n.body}` : ''}`
    case 'cheer':
      return `${who} cheered you on${n.body ? `: ${n.body}` : ''}`
    case 'nudge':
      return `${who} nudged you${n.body ? `: ${n.body}` : ''}`
    case 'friend_joined':
      return `${who} is now your accountability friend`
    default:
      return `${who} updated ${task}`
  }
}

/** Where opening a notification leads. */
export function notificationHref(type: string, projectId: string | null | undefined): string {
  if (['cheer', 'nudge', 'friend_joined'].includes(type)) return '/dashboard/friends'
  return projectId ? `/dashboard/projects/${projectId}` : '/dashboard'
}
