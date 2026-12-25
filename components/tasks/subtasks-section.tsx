'use client'

import { useState } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { createSubtask } from '@/app/actions/hierarchy'
import { deleteTask, updateTaskStatus } from '@/app/actions/tasks'
import { runMutation } from '@/lib/tasks/mutation'
import { cn } from '@/lib/utils'

export type SubtaskRow = { id: string; title: string; status: string }

export function SubtasksSection({
  taskId,
  projectId,
  parent,
  subtasks,
  onChanged,
}: {
  taskId: string
  projectId: string
  parent: { id: string; title: string } | null
  subtasks: SubtaskRow[]
  onChanged: () => void
}) {
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const done = subtasks.filter((s) => s.status === 'done').length

  async function add() {
    const trimmed = title.trim()
    if (!trimmed || busy) return
    setBusy('add')
    const failure = await runMutation(() => createSubtask(taskId, trimmed, projectId), 'Could not add the subtask')
    setBusy(null)
    if (failure) return void toast.error(failure)
    setTitle('')
    onChanged()
  }

  async function toggle(row: SubtaskRow) {
    setBusy(row.id)
    const next = row.status === 'done' ? 'backlog' : 'done'
    const failure = await runMutation(() => updateTaskStatus(row.id, next, { projectId }), 'Could not update the subtask')
    setBusy(null)
    if (failure) return void toast.error(failure)
    onChanged()
  }

  async function remove(row: SubtaskRow) {
    setBusy(row.id)
    const failure = await runMutation(() => deleteTask(row.id, projectId), 'Could not delete the subtask')
    setBusy(null)
    if (failure) return void toast.error(failure)
    onChanged()
  }

  // Subtasks are one level deep (enforced in the database); a subtask just shows where it belongs.
  if (parent) {
    return (
      <div className="mb-6 rounded-2xl border border-slate-100 bg-slate-50/50 px-4 py-3 text-sm text-slate-600">
        Subtask of <span className="font-semibold text-slate-800">{parent.title}</span>
      </div>
    )
  }

  return (
    <section aria-label="Subtasks" className="mb-6 rounded-3xl border border-slate-100 bg-slate-50/50 p-6">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-semibold text-slate-800">Subtasks</h3>
        {subtasks.length > 0 && (
          <span className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Progress value={Math.round((done / subtasks.length) * 100)} className="h-1.5 w-20" />
            {done}/{subtasks.length}
          </span>
        )}
      </div>

      {subtasks.length > 0 && (
        <ul className="mb-3 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-100 bg-white">
          {subtasks.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-3 py-2">
              {busy === s.id ? (
                <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
              ) : (
                <Checkbox checked={s.status === 'done'} onCheckedChange={() => toggle(s)} aria-label={`Mark "${s.title}" ${s.status === 'done' ? 'not done' : 'done'}`} />
              )}
              <span className={cn('flex-1 truncate text-sm', s.status === 'done' && 'text-slate-400 line-through')}>{s.title}</span>
              <button type="button" onClick={() => remove(s)} aria-label={`Delete subtask "${s.title}"`} className="tap p-1 text-slate-400 hover:text-red-500">
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
        className="flex gap-2"
      >
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a subtask…" maxLength={200} aria-label="New subtask title" className="bg-white" />
        <button
          type="submit"
          disabled={!title.trim() || busy === 'add'}
          className="inline-flex h-10 items-center gap-1 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          {busy === 'add' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Add
        </button>
      </form>
    </section>
  )
}
