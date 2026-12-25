import Link from 'next/link'
import { Bell } from 'lucide-react'

export function InboxBell({ count }: { count: number }) {
  return (
    <Link
      href="/dashboard/inbox"
      aria-label={count > 0 ? `Inbox, ${count} unread` : 'Inbox'}
      className="relative flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-full border border-border/60 bg-white hover:bg-slate-50"
    >
      <Bell className="h-5 w-5 md:h-4 md:w-4 text-slate-600" />
      {count > 0 && (
        <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-primary px-1 text-center text-xs font-bold leading-5 text-primary-foreground">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  )
}
