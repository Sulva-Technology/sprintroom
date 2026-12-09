'use client'

import { useState } from 'react'
import { Clock, Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { deleteTimeEntry, logTime } from '@/app/actions/time-entries'
import { runMutation } from '@/lib/tasks/mutation'
import { canRemoveEntry, formatDuration, minutesByUser, parseDuration, timeTotals, type FocusSessionLite } from '@/lib/tasks/time'
import { cn } from '@/lib/utils'

export type TimeEntryRow = {
  id: string
  user_id: string
  minutes: number
  entry_date: string
  note: string | null
  created_at: string
  author?: { full_name?: string | null; email?: string | null } | null
}

const nameOf = (e: { author?: TimeEntryRow['author'] }) => e.author?.full_name || e.author?.email || 'Member'

export function TimeSection({
  taskId,
  projectId,
  entries,
  focusSessions,
  estimatePomodoros,
  currentUserId,
  myRole,
  todayKey,
  onChanged,
}: {
  taskId: string
  projectId: string
  entries: TimeEntryRow[]
  focusSessions: FocusSessionLite[]
  estimatePomodoros: number | null | undefined
  currentUserId: string | null
  myRole: string | null
  /** Local calendar date (YYYY-MM-DD) used as the date picker default; injected so tests are not clock-dependent. */
  todayKey?: string
  onChanged: () => void
}) {
  const [duration, setDuration] = useState('')
  const [date, setDate] = useState(todayKey ?? '')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const canLog = myRole === 'owner' || myRole === 'admin' || myRole === 'member'
  const totals = timeTotals(entries, focusSessions, estimatePomodoros)
  const perPerson = minutesByUser(entries)
  const nameByUser = new Map(entries.map((e) => [e.user_id, nameOf(e)]))

  async function add() {
    if (busy) return
    const minutes = parseDuration(duration)
    if (minutes === null) {
      setError('Enter a duration like 45m, 1h30m, 1:30 or 1.5h (up to 24h)')
      return
    }
    setError(null)
    setBusy('add')
    const failure = await runMutation(() => logTime(taskId, projectId, minutes, { entryDate: date || undefined, note: note.trim() || undefined }), 'Could not log time')
    setBusy(null)
    if (failure) return void toast.error(failure)
    setDuration('')
    setNote('')
    toast.success(`Logged ${formatDuration(minutes)}`)
    onChanged()
  }

  async function remove(entry: TimeEntryRow) {
    setBusy(entry.id)
    const failure = await runMutation(() => deleteTimeEntry(entry.id, projectId), 'Could not remove the entry')
    setBusy(null)
    if (failure) return void toast.error(failure)
    onChanged()
  }

  return (
    <section aria-label="Time tracking" className="mb-6 rounded-3xl border border-slate-100 bg-slate-50/50 p-6">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-2 font-semibold text-slate-800">
          <Clock className="h-4 w-4 text-slate-400" /> Time tracked
        </h3>
        <span className="text-sm font-bold text-slate-800" data-testid="time-total">{formatDuration(totals.totalMinutes)}</span>
      </div>

      {totals.state !== 'none' && (
        <div className="mb-3" data-testid="time-estimate">
          <Progress value={totals.percent ?? 0} className={cn('h-1.5', totals.state === 'over' && '[&>div]:bg-red-500')} />
          <p className={cn('mt-1 text-xs font-semibold', totals.state === 'over' ? 'text-red-600' : 'text-slate-500')}>
            {totals.state === 'over'
              ? `${formatDuration(totals.overMinutes)} over the ${formatDuration(totals.estimateMinutes)} estimate`
              : `${formatDuration(totals.remainingMinutes)} left of the ${formatDuration(totals.estimateMinutes)} estimate`}
          </p>
        </div>
      )}

      <p className="mb-3 text-xs text-slate-500">
        {formatDuration(totals.focusMinutes)} from completed focus sessions · {formatDuration(totals.manualMinutes)} logged manually
      </p>

      {perPerson.length > 1 && (
        <ul aria-label="Time by person" className="mb-3 flex flex-wrap gap-2 text-xs">
          {perPerson.map((p) => (
            <li key={p.userId} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600">
              {nameByUser.get(p.userId) ?? 'Member'} · {formatDuration(p.minutes)}
            </li>
          ))}
        </ul>
      )}

      {entries.length > 0 && (
        <ul className="mb-3 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-100 bg-white">
          {entries.map((e) => (
            <li key={e.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="w-16 shrink-0 font-semibold text-slate-800">{formatDuration(e.minutes)}</span>
              <span className="min-w-0 flex-1 truncate text-slate-600">
                {e.note || <span className="text-slate-400">No note</span>}
                <span className="ml-2 text-xs text-slate-400">{nameOf(e)} · {e.entry_date}</span>
              </span>
              {canRemoveEntry(e, currentUserId, myRole) &&
                (busy === e.id ? (
                  <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                ) : (
                  <button type="button" onClick={() => remove(e)} aria-label={`Remove ${formatDuration(e.minutes)} entry`} className="text-slate-300 hover:text-red-500">
                    <Trash2 className="h-4 w-4" />
                  </button>
                ))}
            </li>
          ))}
        </ul>
      )}

      {canLog && (
        <form
          onSubmit={(ev) => {
            ev.preventDefault()
            void add()
          }}
          className="space-y-2"
        >
          <div className="flex flex-wrap gap-2">
            <Input value={duration} onChange={(ev) => { setDuration(ev.target.value); setError(null) }} placeholder="1h 30m" aria-label="Time spent" aria-invalid={error ? true : undefined} className="h-9 w-28 bg-white" />
            <Input type="date" value={date} onChange={(ev) => setDate(ev.target.value)} aria-label="Date" className="h-9 w-40 bg-white" />
            <Input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="What did you work on? (optional)" maxLength={500} aria-label="Note" className="h-9 min-w-40 flex-1 bg-white" />
            <button type="submit" disabled={!duration.trim() || busy === 'add'} className="inline-flex h-9 items-center gap-1 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">
              {busy === 'add' && <Loader2 className="h-4 w-4 animate-spin" />}
              Log time
            </button>
          </div>
          {error && <p role="alert" className="text-xs font-medium text-red-600">{error}</p>}
        </form>
      )}
    </section>
  )
}
