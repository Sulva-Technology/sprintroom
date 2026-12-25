'use client'

import { useMemo, useState } from 'react'
import { DndContext, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { buildMonthGrid, formatDueKey, formatMonth, isOverdue, monthKeyOf, shiftMonth, taskDueKey } from '@/lib/tasks/views'
import { STATUS_DOT, type ViewProps } from './shared'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MAX_CHIPS = 3

type CalendarViewProps = ViewProps & { onReschedule: (task: any, dayKey: string) => void }

function TaskChip({ task, todayKey, canEdit, onOpen }: { task: any; todayKey: string; canEdit: boolean; onOpen: (id: string) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id, disabled: !canEdit })
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...listeners}
      {...attributes}
      onClick={() => onOpen(task.id)}
      title={task.title}
      className={cn(
        'flex w-full items-center gap-1.5 truncate rounded-md border px-1.5 py-1 text-left text-xs font-medium',
        isOverdue(task, todayKey) ? 'border-red-200 bg-red-50 text-red-700' : 'border-border/60 bg-slate-50 text-slate-700',
        task.status === 'done' && 'text-slate-400 line-through',
        isDragging && 'opacity-40'
      )}
    >
      <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', STATUS_DOT[task.status] ?? 'bg-slate-400')} />
      <span className="truncate">{task.title}</span>
    </button>
  )
}

function DayCell({ dayKey, inMonth, isToday, children }: { dayKey: string; inMonth: boolean; isToday: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: dayKey })
  return (
    <div
      ref={setNodeRef}
      className={cn(
        'min-h-[92px] space-y-1 border-b border-r border-border/50 p-1.5',
        !inMonth && 'bg-slate-50/70',
        isOver && 'bg-primary/5 ring-1 ring-inset ring-primary/40'
      )}
    >
      <div className={cn('text-right text-xs font-semibold', inMonth ? 'text-slate-600' : 'text-slate-300')}>
        <span className={cn(isToday && 'rounded-full bg-primary px-1.5 py-0.5 text-primary-foreground')}>{Number(dayKey.slice(8))}</span>
      </div>
      {children}
    </div>
  )
}

/** Month calendar by due date. Drag a task to another day to reschedule it. */
export function CalendarView({ tasks, canEdit, todayKey, onOpen, onReschedule }: CalendarViewProps) {
  const [month, setMonth] = useState(monthKeyOf(todayKey))
  const grid = useMemo(() => buildMonthGrid(month, tasks), [month, tasks])
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor))
  const [expanded, setExpanded] = useState<string | null>(null)
  const unscheduled = grid.unscheduled.filter((t) => t.status !== 'done')

  function onDragEnd(e: DragEndEvent) {
    if (!e.over) return
    const task = tasks.find((t) => t.id === e.active.id)
    const target = String(e.over.id)
    if (task && taskDueKey(task) !== target) onReschedule(task, target)
  }

  // A date picked on the phone calendar; a date in another month falls away on its own.
  const [picked, setPicked] = useState(todayKey)
  const days = grid.weeks.flat()
  const chosen = days.find((d) => d.key === picked && d.inMonth) ?? days.find((d) => d.inMonth && d.tasks.length > 0) ?? days.find((d) => d.inMonth)!

  return (
    <div className="space-y-3 pb-6">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => setMonth((m) => shiftMonth(m, -1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="icon" aria-label="Next month" onClick={() => setMonth((m) => shiftMonth(m, 1))}>
          <ChevronRight className="h-4 w-4" />
        </Button>
        <h2 className="text-base font-bold text-slate-800" aria-live="polite">{formatMonth(month)}</h2>
        <Button variant="ghost" size="sm" onClick={() => { setMonth(monthKeyOf(todayKey)); setPicked(todayKey) }} className="ml-1 text-xs font-semibold">
          Today
        </Button>
      </div>

      <div className="md:hidden">
        <div className="rounded-xl border border-border/60 bg-white p-2">
          <div className="grid grid-cols-7 text-center text-xs font-semibold text-slate-500" aria-hidden="true">
            {WEEKDAYS.map((d) => <div key={d} className="py-1">{d}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {days.map((day) => (
              <button
                key={day.key}
                type="button"
                disabled={!day.inMonth}
                aria-pressed={day.key === chosen.key}
                aria-label={`${formatDueKey(day.key)}, ${day.tasks.length} task${day.tasks.length === 1 ? '' : 's'}`}
                onClick={() => setPicked(day.key)}
                className={cn(
                  'flex h-12 flex-col items-center justify-center gap-1 rounded-lg text-base font-medium',
                  !day.inMonth && 'text-slate-300',
                  day.key === todayKey && 'font-bold text-primary underline underline-offset-4',
                  day.key === chosen.key && 'bg-primary text-primary-foreground'
                )}
              >
                {Number(day.key.slice(8))}
                <span className="flex h-1.5 gap-0.5">
                  {day.inMonth && day.tasks.slice(0, 3).map((t) => (
                    <span key={t.id} className={cn('h-1.5 w-1.5 rounded-full', isOverdue(t, todayKey) ? 'bg-red-500' : STATUS_DOT[t.status] ?? 'bg-slate-400')} />
                  ))}
                </span>
              </button>
            ))}
          </div>
        </div>
        <h3 className="mb-2 mt-4 text-sm font-bold text-slate-700">{formatDueKey(chosen.key)}</h3>
        {chosen.tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing due this day.</p>
        ) : (
          <ul className="divide-y divide-border/60 rounded-xl border border-border/60 bg-white">
            {chosen.tasks.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => onOpen(t.id)} className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left text-base font-medium">
                  <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', STATUS_DOT[t.status] ?? 'bg-slate-400')} />
                  <span className={cn(t.status === 'done' && 'text-slate-400 line-through', isOverdue(t, todayKey) && 'text-red-700')}>{t.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <DndContext id="calendar-reschedule" sensors={sensors} onDragEnd={onDragEnd}>
        <div className="hidden overflow-x-auto md:block">
          <div className="min-w-[720px] overflow-hidden rounded-xl border border-border/60 bg-white" role="grid" aria-label={`Tasks by due date, ${formatMonth(month)}`}>
            <div className="grid grid-cols-7 border-b border-border/60 bg-slate-50 text-center text-xs font-bold uppercase tracking-wide text-slate-500" role="row">
              {WEEKDAYS.map((d) => (
                <div key={d} className="py-1.5" role="columnheader">{d}</div>
              ))}
            </div>
            {grid.weeks.map((week) => (
              <div key={week[0].key} className="grid grid-cols-7" role="row">
                {week.map((day) => {
                  const showAll = expanded === day.key
                  const shown = showAll ? day.tasks : day.tasks.slice(0, MAX_CHIPS)
                  const hidden = day.tasks.length - shown.length
                  return (
                    <DayCell key={day.key} dayKey={day.key} inMonth={day.inMonth} isToday={day.key === todayKey}>
                      {shown.map((t) => (
                        <TaskChip key={t.id} task={t} todayKey={todayKey} canEdit={canEdit} onOpen={onOpen} />
                      ))}
                      {hidden > 0 && (
                        <button type="button" onClick={() => setExpanded(day.key)} className="px-1 text-xs font-semibold text-primary">
                          +{hidden} more
                        </button>
                      )}
                      {showAll && day.tasks.length > MAX_CHIPS && (
                        <button type="button" onClick={() => setExpanded(null)} className="px-1 text-xs font-semibold text-slate-400">
                          show less
                        </button>
                      )}
                    </DayCell>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </DndContext>

      {unscheduled.length > 0 && (
        <div className="rounded-xl border border-dashed border-border bg-white p-3">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">No due date · {unscheduled.length}</h3>
          <ul className="flex flex-wrap gap-1.5">
            {unscheduled.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => onOpen(t.id)} className="flex max-w-full min-h-11 items-center gap-1.5 truncate rounded-lg border border-border/60 bg-slate-50 px-3 text-sm md:min-h-8 md:max-w-[240px] font-medium text-slate-700 hover:bg-slate-100">
                  <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', STATUS_DOT[t.status] ?? 'bg-slate-400')} />
                  <span className="truncate">{t.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
