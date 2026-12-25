'use client'

import { useEffect, useRef } from 'react'
import { ListTree, Lock } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import { labelStyle } from '@/lib/labels'
import { TASK_STATUSES } from '@/lib/tasks/updatable-fields'

export type ViewLabel = { id: string; name: string; color: string }

/** What every view receives. Tasks arrive already filtered; status changes go through the board's single optimistic path. */
export type Selection = {
  selected: ReadonlySet<string>
  onToggle: (id: string) => void
  onToggleMany: (ids: string[], checked: boolean) => void
}

export type ViewProps = {
  /** Present only when the viewer may edit: the views then render selection checkboxes. */
  selection?: Selection
  tasks: any[]
  canEdit: boolean
  todayKey: string
  labelsById: Map<string, ViewLabel>
  onMove: (task: any, status: string) => void
  onOpen: (taskId: string) => void
}

export const STATUS_LABEL: Record<string, string> = {
  backlog: 'Backlog',
  today: 'Today',
  doing: 'Doing',
  blocked: 'Blocked',
  review: 'Review',
  done: 'Done',
}

export const STATUS_DOT: Record<string, string> = {
  backlog: 'bg-slate-400',
  today: 'bg-indigo-500',
  doing: 'bg-amber-500',
  blocked: 'bg-red-500',
  review: 'bg-purple-500',
  done: 'bg-emerald-500',
}

export function initialsOf(name?: string | null) {
  if (!name) return '?'
  return name.split(' ').map((n) => n[0]).join('').substring(0, 2).toUpperCase()
}

export function OwnerAvatar({ task }: { task: any }) {
  const owner = task.owner
  return (
    <Avatar title={owner?.full_name || 'Unassigned'} className="h-7 w-7 border bg-slate-100">
      {task.owner_id ? (
        <>
          <AvatarImage src={owner?.avatar_url || undefined} alt={owner?.full_name || ''} />
          <AvatarFallback className="text-xs font-bold">{initialsOf(owner?.full_name)}</AvatarFallback>
        </>
      ) : (
        <AvatarFallback className="border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-400">?</AvatarFallback>
      )}
    </Avatar>
  )
}

export function LabelChips({ task, labelsById }: { task: any; labelsById: Map<string, ViewLabel> }) {
  const labels = ((task.label_ids ?? []) as string[]).map((id) => labelsById.get(id)).filter(Boolean) as ViewLabel[]
  if (labels.length === 0) return null
  return (
    <span className="flex flex-wrap gap-1">
      {labels.map((l) => (
        <span key={l.id} className={cn('rounded-md border px-1.5 py-0.5 text-xs font-semibold', labelStyle(l.color))}>
          {l.name}
        </span>
      ))}
    </span>
  )
}

/** Inline status picker. Read-only viewers get plain text. Blocked is offered too: the board routes it through the reason dialog. */
export function StatusSelect({ task, canEdit, onMove }: { task: any; canEdit: boolean; onMove: (task: any, status: string) => void }) {
  if (!canEdit) {
    return <span className="text-xs font-semibold text-slate-600">{STATUS_LABEL[task.status] ?? task.status}</span>
  }
  return (
    <select
      aria-label={`Status of ${task.title}`}
      value={task.status}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onMove(task, e.target.value)}
      className="h-9 rounded-md border border-border bg-white px-2 text-sm font-semibold text-slate-700"
    >
      {TASK_STATUSES.map((s) => (
        <option key={s} value={s}>{STATUS_LABEL[s]}</option>
      ))}
    </select>
  )
}

/** Subtask progress and "waiting on" chips. Both come from fields BoardClient derives live from the task list. */
export function TaskBadges({ task }: { task: any }) {
  const total = task.subtask_total ?? 0
  const waiting = task.status !== 'done' ? (task.open_prereqs ?? 0) : 0
  if (total === 0 && waiting === 0) return null
  return (
    <span className="inline-flex items-center gap-1.5">
      {total > 0 && (
        <span
          title={`${task.subtask_done} of ${total} subtasks done`}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs font-bold text-slate-600"
        >
          <ListTree className="h-3 w-3" />
          {task.subtask_done}/{total}
        </span>
      )}
      {waiting > 0 && (
        <span
          title={`Waiting on ${waiting} unfinished prerequisite${waiting === 1 ? '' : 's'}`}
          className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-bold text-amber-700"
        >
          <Lock className="h-3 w-3" />
          Waiting on {waiting}
        </span>
      )}
    </span>
  )
}

/** Native checkbox so "some selected" can be shown as indeterminate. Clicks never open the row. */
export function SelectBox({ checked, indeterminate = false, onChange, label }: { checked: boolean; indeterminate?: boolean; onChange: (checked: boolean) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked
  }, [indeterminate, checked])
  return (
    // The label gives a small box a full-size tap.
    <label onClick={(e) => e.stopPropagation()} className="-m-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
      <input
        ref={ref}
        type="checkbox"
        aria-label={label}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 cursor-pointer accent-primary"
      />
    </label>
  )
}
