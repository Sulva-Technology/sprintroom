'use client'

import { Trash2, X } from 'lucide-react'
import { TASK_PRIORITIES } from '@/lib/tasks/updatable-fields'
import { STATUS_LABEL } from './shared'

const BULK_STATUSES = ['backlog', 'today', 'doing', 'review', 'done'] as const
const SELECT = 'h-9 rounded-md border border-border bg-white px-2 text-xs font-medium'

/** Appears while tasks are selected. `blocked` is not offered: it needs a reason per task. */
export function BulkBar({
  count,
  members,
  busy,
  onStatus,
  onPriority,
  onAssign,
  onDelete,
  onClear,
}: {
  count: number
  members: { id: string; name: string }[]
  busy: boolean
  onStatus: (status: string) => void
  onPriority: (priority: string) => void
  onAssign: (ownerId: string | null) => void
  onDelete: () => void
  onClear: () => void
}) {
  return (
    <div
      role="toolbar"
      aria-label="Bulk actions"
      className="fixed inset-x-2 bottom-20 z-20 mx-auto flex w-fit md:sticky md:inset-x-auto md:bottom-2 md:mt-2 md:max-w-full flex-wrap items-center gap-2 rounded-xl border border-border bg-white px-3 py-2 shadow-lg"
    >
      <span className="text-sm font-bold">{count} selected</span>

      <select aria-label="Set status" value="" disabled={busy} onChange={(e) => e.target.value && onStatus(e.target.value)} className={SELECT}>
        <option value="">Status…</option>
        {BULK_STATUSES.map((s) => (
          <option key={s} value={s}>{STATUS_LABEL[s]}</option>
        ))}
      </select>

      <select aria-label="Set priority" value="" disabled={busy} onChange={(e) => e.target.value && onPriority(e.target.value)} className={SELECT}>
        <option value="">Priority…</option>
        {TASK_PRIORITIES.map((p) => (
          <option key={p} value={p}>{p}</option>
        ))}
      </select>

      <select
        aria-label="Set assignee"
        value=""
        disabled={busy}
        onChange={(e) => {
          if (e.target.value === '') return
          onAssign(e.target.value === '__none__' ? null : e.target.value)
        }}
        className={SELECT}
      >
        <option value="">Assign…</option>
        <option value="__none__">Unassigned</option>
        {members.map((m) => (
          <option key={m.id} value={m.id}>{m.name}</option>
        ))}
      </select>

      <button type="button" disabled={busy} onClick={onDelete} className="inline-flex h-11 items-center gap-1 rounded-lg border border-red-200 px-3 text-sm md:h-9 font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50">
        <Trash2 className="h-3.5 w-3.5" /> Delete
      </button>
      <button type="button" onClick={onClear} aria-label="Clear selection" className="inline-flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
