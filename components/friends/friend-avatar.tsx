import { cn } from '@/lib/utils'

const WASH = ['from-violet-200 to-teal-200', 'from-orange-200 to-rose-200', 'from-teal-200 to-lime-200', 'from-sky-200 to-violet-200']

/** The first letter of a name on a soft colour that stays theirs. */
export function FriendAvatar({ name, small }: { name: string; small?: boolean }) {
  const seed = Array.from(name).reduce((n, ch) => n + ch.charCodeAt(0), 0)
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full border border-white bg-gradient-to-br font-semibold text-slate-900',
        WASH[seed % WASH.length],
        small ? 'h-8 w-8 text-sm' : 'h-12 w-12 text-lg',
      )}
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  )
}
