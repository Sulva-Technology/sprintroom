'use client'

import { useMemo, useState } from 'react'
import { DndContext, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { buildMonthGrid, formatMonth, isOverdue, monthKeyOf, shiftMonth, taskDueKey } from '@/lib/tasks/views'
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
        'flex w-full items-center gap-1.5 truncate rounded-md border px-1.5 py-0.5 text-left text-[11px] font-medium',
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
      <div className={cn('text-right text-[11px] font-semibold', inMonth ? 'text-slate-600' : 'text-slate-300')}>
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

  return (
    <div className="space-y-3 pb-6">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => setMonth((m) => shiftMonth(m, -1))} className="h-8 w-8">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="icon" aria-label="Next month" onClick={() => setMonth((m) => shiftMonth(m, 1))} className="h-8 w-8">
          <ChevronRight className="h-4 w-4" />
        </Button>
        <h2 className="text-base font-bold text-slate-800" aria-live="polite">{formatMonth(month)}</h2>
        <Button variant="ghost" size="sm" onClick={() => setMonth(monthKeyOf(todayKey))} className="ml-1 h-8 text-xs font-semibold">
          Today
        </Button>
      </div>

      <DndContext id="calendar-reschedule" sensors={sensors} onDragEnd={onDragEnd}>
        <div className="overflow-x-auto">
          <div className="min-w-[720px] overflow-hidden rounded-xl border border-border/60 bg-white" role="grid" aria-label={`Tasks by due date, ${formatMonth(month)}`}>
            <div className="grid grid-cols-7 border-b border-border/60 bg-slate-50 text-center text-[11px] font-bold uppercase tracking-wide text-slate-500" role="row">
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
                        <button type="button" onClick={() => setExpanded(day.key)} className="px-1 text-[11px] font-semibold text-primary">
                          +{hidden} more
                        </button>
                      )}
                      {showAll && day.tasks.length > MAX_CHIPS && (
                        <button type="button" onClick={() => setExpanded(null)} className="px-1 text-[11px] font-semibold text-slate-400">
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
                <button type="button" onClick={() => onOpen(t.id)} className="flex max-w-[240px] items-center gap-1.5 truncate rounded-md border border-border/60 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">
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
