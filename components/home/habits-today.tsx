'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { Check, Flame } from 'lucide-react'
import { toast } from 'sonner'
import { setRhythmDone } from '@/app/actions/rhythm'
import { comebackLine, streakLabel, type Habit } from '@/lib/habits'
import { cn } from '@/lib/utils'

/** Today's habits, ticked where the day is planned instead of on a page of their own. */
export function HabitsToday({ habits, todayKey }: { habits: Habit[]; todayKey: string }) {
  // What was just tapped, until the server's answer replaces it.
  const [tapped, setTapped] = useState<Record<string, boolean>>({})
  const [, startTransition] = useTransition()

  const rows = habits
    .filter((h) => h.todayId)
    .map((h) => {
      const done = tapped[h.key] ?? h.doneToday
      return { ...h, doneToday: done, streak: h.streak + Number(done) - Number(h.doneToday) }
    })
  if (rows.length === 0) return null
  const doneCount = rows.filter((h) => h.doneToday).length

  function tick(habit: Habit) {
    const next = !habit.doneToday
    setTapped((t) => ({ ...t, [habit.key]: next }))
    startTransition(async () => {
      const res = await setRhythmDone(habit.todayId!, todayKey, next).catch(() => ({ success: false }))
      if (!res.success) toast.error('Could not save that. Check your connection and try again.')
      setTapped(({ [habit.key]: _, ...rest }) => rest)
    })
  }

  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Habits <span className="font-normal">({doneCount} of {rows.length})</span>
        </h2>
        <Link href="/dashboard/rhythms" className="tap text-sm font-medium text-primary hover:underline">See streaks</Link>
      </div>
      <ul className="divide-y divide-border/40 rounded-xl border border-border/60 bg-white">
        {rows.map((h) => {
          const comeback = comebackLine(h)
          const streak = streakLabel(h.streak)
          return (
            <li key={h.key}>
              <button
                type="button"
                role="checkbox"
                aria-checked={h.doneToday}
                onClick={() => tick(h)}
                className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
              >
                <span
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 transition-colors',
                    h.doneToday ? 'border-primary bg-primary text-white' : 'border-slate-300 text-transparent',
                  )}
                >
                  <Check className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn('block font-medium', h.doneToday && 'text-muted-foreground line-through')}>{h.title}</span>
                  {comeback && <span className="block text-sm text-amber-700">{comeback}</span>}
                </span>
                {streak && (
                  <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-foreground">
                    <Flame className={cn('h-4 w-4', h.doneToday ? 'text-orange-500' : 'text-slate-400')} aria-hidden="true" />
                    {streak}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
