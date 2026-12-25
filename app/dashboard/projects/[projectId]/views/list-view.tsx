'use client'

import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { PriorityBadge, type TaskPriority } from '@/components/common/priority-badge'
import { cn } from '@/lib/utils'
import { formatDueKey, groupByStatus, isOverdue, taskDueKey } from '@/lib/tasks/views'
import { groupState } from '@/lib/tasks/selection'
import { LabelChips, OwnerAvatar, STATUS_DOT, STATUS_LABEL, SelectBox, StatusSelect, TaskBadges, type ViewProps } from './shared'

/** ClickUp-style list: tasks grouped under collapsible status headers. */
export function ListView({ tasks, canEdit, todayKey, labelsById, onMove, onOpen, selection }: ViewProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const groups = groupByStatus(tasks).filter((g) => g.tasks.length > 0)

  if (groups.length === 0) {
    return <p className="py-12 text-center text-sm font-medium text-slate-400">No tasks match these filters.</p>
  }

  const toggle = (status: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(status)) next.delete(status)
      else next.add(status)
      return next
    })

  return (
    <div className="space-y-5 pb-6">
      {groups.map(({ status, tasks: rows }) => {
        const isCollapsed = collapsed.has(status)
        return (
          <section key={status} aria-label={`${STATUS_LABEL[status] ?? status} tasks`}>
            <div className="mb-1 flex items-center gap-3 pl-3">
              {selection && (
                <SelectBox
                  label={`Select all ${STATUS_LABEL[status] ?? status} tasks`}
                  checked={groupState(selection.selected, rows.map((r) => r.id)) === 'all'}
                  indeterminate={groupState(selection.selected, rows.map((r) => r.id)) === 'some'}
                  onChange={(checked) => selection.onToggleMany(rows.map((r) => r.id), checked)}
                />
              )}
              <button
                type="button"
                onClick={() => toggle(status)}
                aria-expanded={!isCollapsed}
                className="flex min-h-11 flex-1 items-center gap-2 text-base font-bold text-slate-700 md:min-h-9"
              >
                {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                <span className={cn('h-2.5 w-2.5 rounded-full', STATUS_DOT[status] ?? 'bg-slate-400')} />
                {STATUS_LABEL[status] ?? status}
                <span className="font-medium text-slate-400">{rows.length}</span>
              </button>
            </div>

            {!isCollapsed && (
              <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60 bg-white">
                {rows.map((task) => {
                  const due = taskDueKey(task)
                  const overdue = isOverdue(task, todayKey)
                  return (
                    <li
                      key={task.id}
                      className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 hover:bg-slate-50"
                      onClick={() => onOpen(task.id)}
                    >
                      {selection && (
                        <SelectBox label={`Select ${task.title}`} checked={selection.selected.has(task.id)} onChange={() => selection.onToggle(task.id)} />
                      )}
                      <StatusSelect task={task} canEdit={canEdit} onMove={onMove} />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpen(task.id)
                        }}
                        // min-w keeps the title readable on a phone: below it, the badges and date wrap to a second line instead of squeezing it.
                        className={cn('min-h-11 min-w-[9rem] flex-1 py-1.5 text-left md:min-h-0 text-base font-medium md:truncate md:text-sm', task.status === 'done' && 'text-slate-400 line-through')}
                      >
                        {task.title}
                      </button>
                      <TaskBadges task={task} />
                      <LabelChips task={task} labelsById={labelsById} />
                      <PriorityBadge priority={(task.priority ?? 'medium') as TaskPriority} />
                      <span className={cn('w-14 text-right text-xs font-semibold', overdue ? 'text-red-600' : 'text-slate-500')}>
                        {due ? formatDueKey(due) : '—'}
                      </span>
                      <OwnerAvatar task={task} />
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
