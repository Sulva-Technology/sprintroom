import { Quote } from '@/components/common/quote'
import type { PersonWeek } from '@/lib/habits'
import { cn } from '@/lib/utils'

/** Who finished a focus session on which of the last seven days. No ranking, and habits stay private. */
export function TeamWeek({ week, names, todayKey }: { week: PersonWeek[]; names: Map<string, string>; todayKey: string }) {
  const showedUp = week.filter((p) => p.count > 0).length
  return (
    <section className="rounded-2xl border border-border bg-white p-6 shadow-sm">
      <h3 className="text-xl font-bold text-foreground">Showing up</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        {showedUp} of {week.length} {week.length === 1 ? 'person' : 'people'} finished a focus session in the last 7 days. Even two minutes counts.
      </p>
      <ul className="mt-4 space-y-3">
        {week.map((p) => (
          <li key={p.id} className="flex items-center gap-4">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{names.get(p.id) ?? 'Teammate'}</span>
            <span className="flex gap-1" role="img" aria-label={`${p.count} of the last 7 days`}>
              {p.days.map((d) => (
                <span
                  key={d.date}
                  title={d.date}
                  className={cn('h-4 w-4 rounded-[5px]', d.showedUp ? 'bg-primary' : 'border border-slate-300')}
                />
              ))}
            </span>
            <span className="w-14 text-right text-sm tabular-nums text-muted-foreground">{p.count} of 7</span>
          </li>
        ))}
      </ul>
      <Quote moment="team" dateKey={todayKey} className="mt-5 border-t border-border/50 pt-4" />
    </section>
  )
}
