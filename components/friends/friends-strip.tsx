import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { firstName, friendLine, type FriendCard } from '@/lib/friends'
import { FriendAvatar } from './friend-avatar'

/** How friends are doing today, on the page where the day is planned. */
export function FriendsStrip({ friends }: { friends: FriendCard[] }) {
  if (friends.length === 0) return null
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Friends</h2>
        <Link href="/dashboard/friends" className="tap text-sm font-medium text-primary hover:underline">Cheer or nudge</Link>
      </div>
      <ul className="divide-y divide-border/40 rounded-xl border border-border/60 bg-white">
        {friends.slice(0, 4).map((f) => (
          <li key={f.id}>
            <Link href="/dashboard/friends" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-slate-50">
              <FriendAvatar name={f.name} small />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{friendLine(f.name, f.habits)}</span>
                {f.lastNote && (
                  <span className="block truncate text-sm text-slate-600">
                    {firstName(f.name)} {f.lastNote.kind === 'cheer' ? 'cheered you' : 'nudged you'}: {f.lastNote.body}
                  </span>
                )}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
