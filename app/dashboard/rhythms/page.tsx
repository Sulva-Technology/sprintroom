import { createClient } from '@/lib/supabase/server'
import { getHabitLogs, getRhythms, getWeeklyRhythmLogs } from '@/app/actions/rhythm'
import { WeeklyPlannerGrid } from '@/components/dashboard/weekly-planner-grid'
import { RhythmSettingsDialog } from '@/components/dashboard/rhythm-settings-dialog'
import { AiSuggestionsPanel } from '@/components/dashboard/ai-suggestions-panel'
import { CheckCircle2, ListChecks, Repeat2, Sun } from 'lucide-react'
import { startOfWeek, endOfWeek, format, parseISO } from 'date-fns'
import { calculateWeeklyRhythmSummary, habitsFrom } from '@/lib/weekly-rhythm'
import { dateKeyInTimeZone } from '@/lib/tasks/my-day'
import { comebackLine, dayMoment, streakLabel } from '@/lib/habits'
import { HabitChain } from '@/components/common/habit-chain'
import { Quote } from '@/components/common/quote'

export default async function RhythmsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  // Current week range, in the user's own time zone
  const { data: profile } = await supabase.from('profiles').select('timezone').eq('id', user.id).single()
  const todayKey = dateKeyInTimeZone(new Date(), profile?.timezone)
  const today = parseISO(todayKey)
  const weekStart = startOfWeek(today, { weekStartsOn: 1 }) // Mon
  const weekEnd = endOfWeek(today, { weekStartsOn: 1 }) // Sun
  const weekStartStr = format(weekStart, 'yyyy-MM-dd')
  const weekEndStr = format(weekEnd, 'yyyy-MM-dd')

  const [rhythms, logs, history] = await Promise.all([
    getRhythms(),
    getWeeklyRhythmLogs(weekStartStr, weekEndStr),
    getHabitLogs(todayKey),
  ])
  const summary = calculateWeeklyRhythmSummary({
    rhythms,
    logs,
    today: todayKey,
  })
  const habits = habitsFrom(rhythms, history, todayKey, profile?.timezone)

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center">
              <Repeat2 className="w-5 h-5 text-primary" />
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground">Weekly Rhythms</h1>
          </div>
          <p className="text-muted-foreground font-medium text-sm ml-12">
            {format(weekStart, 'MMM d')} – {format(weekEnd, 'MMM d, yyyy')} · One small habit at a time
          </p>
          <Quote moment={habits.length === 0 ? 'start' : dayMoment(habits)} dateKey={todayKey} className="mt-2 md:ml-12" />
        </div>
        <div className="flex items-center gap-3">
          <AiSuggestionsPanel />
          <RhythmSettingsDialog />
        </div>
      </div>

      {rhythms.length > 0 && (
        <div className="grid grid-cols-3 gap-2 md:gap-4">
          <div className="rounded-2xl border border-border/50 bg-white p-3 shadow-sm md:p-5">
            <div className="mb-1 flex items-center gap-2 text-sm md:mb-3 font-semibold text-muted-foreground">
              <CheckCircle2 className="hidden h-4 w-4 md:block text-emerald-600" />
              This week
            </div>
            <div className="text-2xl md:text-3xl font-bold tracking-tight text-foreground">
              {summary.completionRate}%
            </div>
            <p className="mt-1 hidden text-sm md:block text-muted-foreground">
              {summary.totalCompleted} of {summary.totalScheduled} scheduled checks done
            </p>
          </div>

          <div className="rounded-2xl border border-border/50 bg-white p-3 shadow-sm md:p-5">
            <div className="mb-1 flex items-center gap-2 text-sm md:mb-3 font-semibold text-muted-foreground">
              <Sun className="hidden h-4 w-4 md:block text-amber-600" />
              Today
            </div>
            <div className="text-2xl md:text-3xl font-bold tracking-tight text-foreground">
              {summary.completedToday}/{summary.dueToday}
            </div>
            <p className="mt-1 hidden text-sm md:block text-muted-foreground">
              {summary.todayCompletionRate}% of today&apos;s rhythm finished
            </p>
          </div>

          <div className="rounded-2xl border border-border/50 bg-white p-3 shadow-sm md:p-5">
            <div className="mb-1 flex items-center gap-2 text-sm md:mb-3 font-semibold text-muted-foreground">
              <ListChecks className="hidden h-4 w-4 md:block text-primary" />
              Left
            </div>
            <div className="text-2xl md:text-3xl font-bold tracking-tight text-foreground">
              {Math.max(0, summary.totalScheduled - summary.totalCompleted)}
            </div>
            <p className="mt-1 hidden text-sm md:block text-muted-foreground">
              Scheduled rhythm checks still open this week
            </p>
          </div>
        </div>
      )}

      {/* Grid */}
      <WeeklyPlannerGrid
        rhythms={rhythms}
        logs={logs}
        progressByRhythmId={summary.byRhythmId}
        weekStart={weekStartStr}
        todayKey={todayKey}
      />

      {habits.length > 0 && (
        <section>
          <h2 className="mb-1 text-xl font-bold text-foreground">Streaks</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            Each square is a day in the last 4 weeks. Missing one is fine. Just never miss twice.
          </p>
          <ul className="grid gap-4 md:grid-cols-2">
            {habits.map((h) => (
              <li key={h.key} className="rounded-2xl border border-border/50 bg-white p-5 shadow-sm">
                <div className="mb-3 flex items-baseline justify-between gap-3">
                  <h3 className="min-w-0 font-semibold text-foreground">{h.title}</h3>
                  <p className="shrink-0 text-sm font-semibold text-foreground">
                    {streakLabel(h.streak) ?? 'No streak yet'}
                    {h.best > h.streak && <span className="font-normal text-muted-foreground"> · best {h.best}</span>}
                  </p>
                </div>
                <HabitChain chain={h.chain} />
                {comebackLine(h) && <p className="mt-2 text-sm text-amber-700">{comebackLine(h)}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Empty state */}
      {rhythms.length === 0 && (
        <div className="flex flex-col items-center justify-center py-20 text-center bg-white border border-dashed border-border/60 rounded-3xl">
          <div className="w-16 h-16 rounded-2xl bg-primary/5 flex items-center justify-center mb-4">
            <Repeat2 className="w-8 h-8 text-primary/50" />
          </div>
          <h2 className="text-xl font-bold text-foreground mb-2">No rhythms yet</h2>
          <p className="text-muted-foreground text-sm max-w-sm mb-6">
            Pick one habit so small it takes two minutes, like &quot;Open my notes&quot; or &quot;Write one sentence.&quot; You can grow it later.
          </p>
          <div className="flex items-center gap-3">
            <AiSuggestionsPanel showLabel />
            <RhythmSettingsDialog showLabel />
          </div>
        </div>
      )}
    </div>
  )
}
