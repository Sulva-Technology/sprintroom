'use client'

import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { PriorityBadge, type TaskPriority } from '@/components/common/priority-badge'
import { cn } from '@/lib/utils'
import { formatDueKey, isOverdue, nextSort, sortTasks, taskDueKey, type SortKey, type SortState } from '@/lib/tasks/views'
import { groupState } from '@/lib/tasks/selection'
import { LabelChips, OwnerAvatar, SelectBox, StatusSelect, TaskBadges, type ViewProps } from './shared'

const COLUMNS: { key: SortKey | null; label: string; className?: string }[] = [
  { key: 'title', label: 'Task', className: 'min-w-[180px] md:min-w-[220px]' },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
  { key: 'deadline', label: 'Due' },
  { key: 'owner', label: 'Assignee' },
  { key: null, label: 'Labels' },
]

/** Sortable spreadsheet-style table. */
export function TableView({ tasks, canEdit, todayKey, labelsById, onMove, onOpen, selection }: ViewProps) {
  const [sort, setSort] = useState<SortState | null>(null)
  const rows = useMemo(() => (sort ? sortTasks(tasks, sort) : tasks), [tasks, sort])

  if (tasks.length === 0) {
    return <p className="py-12 text-center text-sm font-medium text-slate-400">No tasks match these filters.</p>
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-border/60 bg-white">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border/60 bg-slate-50 text-left">
            {selection && (
              <th scope="col" className="w-8 px-3 py-2">
                <SelectBox
                  label="Select all tasks"
                  checked={groupState(selection.selected, rows.map((r) => r.id)) === 'all'}
                  indeterminate={groupState(selection.selected, rows.map((r) => r.id)) === 'some'}
                  onChange={(checked) => selection.onToggleMany(rows.map((r) => r.id), checked)}
                />
              </th>
            )}
            {COLUMNS.map((col) => {
              const active = col.key !== null && sort?.key === col.key
              const ariaSort = active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : col.key ? 'none' : undefined
              return (
                <th key={col.label} scope="col" aria-sort={ariaSort} className={cn('px-3 py-2 text-xs font-bold uppercase tracking-wide text-slate-500', col.className)}>
                  {col.key ? (
                    <button type="button" onClick={() => setSort((s) => nextSort(s, col.key!))} className="tap inline-flex items-center gap-1 hover:text-slate-800">
                      {col.label}
                      {active ? (
                        sort!.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-40" />
                      )}
                    </button>
                  ) : (
                    col.label
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {rows.map((task) => {
            const due = taskDueKey(task)
            const overdue = isOverdue(task, todayKey)
            return (
              <tr key={task.id} className="cursor-pointer hover:bg-slate-50" onClick={() => onOpen(task.id)}>
                {selection && (
                  <td className="w-8 px-3 py-2">
                    <SelectBox label={`Select ${task.title}`} checked={selection.selected.has(task.id)} onChange={() => selection.onToggle(task.id)} />
                  </td>
                )}
                <td className={cn('px-3 py-2 font-medium', task.status === 'done' && 'text-slate-400 line-through')}>
                  <button type="button" className="tap py-1.5 text-left" onClick={(e) => { e.stopPropagation(); onOpen(task.id) }}>
                    {task.title}
                  </button>
                  <span className="ml-2 align-middle"><TaskBadges task={task} /></span>
                </td>
                <td className="px-3 py-2"><StatusSelect task={task} canEdit={canEdit} onMove={onMove} /></td>
                <td className="px-3 py-2"><PriorityBadge priority={(task.priority ?? 'medium') as TaskPriority} /></td>
                <td className={cn('whitespace-nowrap px-3 py-2 text-sm font-semibold', overdue ? 'text-red-600' : 'text-slate-500')}>{due ? formatDueKey(due) : '—'}</td>
                <td className="px-3 py-2">
                  <span className="inline-flex items-center gap-2">
                    <OwnerAvatar task={task} />
                    <span className="text-sm text-slate-600 whitespace-nowrap">{task.owner?.full_name ?? 'Unassigned'}</span>
                  </span>
                </td>
                <td className="px-3 py-2"><LabelChips task={task} labelsById={labelsById} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
