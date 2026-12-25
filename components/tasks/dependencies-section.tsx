'use client'

import { useState } from 'react'
import { Link2, Lock, X } from 'lucide-react'
import { toast } from 'sonner'
import { addDependency, removeDependency } from '@/app/actions/hierarchy'
import { runMutation } from '@/lib/tasks/mutation'
import { cn } from '@/lib/utils'

type Related = { edgeId: string; task: { id: string; title: string; status: string } }
type Candidate = { id: string; title: string; status: string }

export function DependenciesSection({
  taskId,
  projectId,
  blockedBy,
  blocking,
  candidates,
  onChanged,
}: {
  taskId: string
  projectId: string
  blockedBy: Related[]
  blocking: Related[]
  candidates: Candidate[]
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const waitingOn = blockedBy.filter((b) => b.task.status !== 'done').length

  async function add(dependsOnId: string) {
    if (!dependsOnId) return
    setBusy(true)
    const failure = await runMutation(() => addDependency(taskId, dependsOnId, projectId), 'Could not add the dependency')
    setBusy(false)
    if (failure) return void toast.error(failure)
    onChanged()
  }

  async function remove(edgeId: string) {
    setBusy(true)
    const failure = await runMutation(() => removeDependency(edgeId, projectId), 'Could not remove the dependency')
    setBusy(false)
    if (failure) return void toast.error(failure)
    onChanged()
  }

  return (
    <section aria-label="Dependencies" className="mb-6 rounded-3xl border border-slate-100 bg-slate-50/50 p-6">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-2 font-semibold text-slate-800">
          <Link2 className="h-4 w-4 text-slate-400" /> Dependencies
        </h3>
        {waitingOn > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-700">
            <Lock className="h-3 w-3" /> Waiting on {waitingOn}
          </span>
        )}
      </div>

      <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Blocked by</h4>
      {blockedBy.length === 0 ? (
        <p className="mb-3 text-sm text-slate-400">Nothing is blocking this task.</p>
      ) : (
        <ul className="mb-3 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-100 bg-white">
          {blockedBy.map(({ edgeId, task }) => (
            <li key={edgeId} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className={cn('h-2 w-2 shrink-0 rounded-full', task.status === 'done' ? 'bg-emerald-500' : 'bg-amber-500')} title={task.status} />
              <span className={cn('flex-1 truncate', task.status === 'done' && 'text-slate-400 line-through')}>{task.title}</span>
              <button type="button" disabled={busy} onClick={() => remove(edgeId)} aria-label={`Remove prerequisite "${task.title}"`} className="tap p-1 text-slate-400 hover:text-red-500 disabled:opacity-50">
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <select
        aria-label="Add a prerequisite"
        value=""
        disabled={busy || candidates.length === 0}
        onChange={(e) => void add(e.target.value)}
        className="mb-4 h-9 w-full rounded-lg border border-border bg-white px-2 text-sm disabled:opacity-60"
      >
        <option value="">{candidates.length === 0 ? 'No other tasks can be added' : 'Add a task this is blocked by…'}</option>
        {candidates.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
      </select>

      {blocking.length > 0 && (
        <>
          <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Blocking</h4>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-100 bg-white">
            {blocking.map(({ edgeId, task }) => (
              <li key={edgeId} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', task.status === 'done' ? 'bg-emerald-500' : 'bg-slate-400')} title={task.status} />
                <span className="flex-1 truncate">{task.title}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
