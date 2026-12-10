'use client'

import { useMemo, useOptimistic, useState, useTransition } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { Download, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { CreateTaskDialog } from './create-task-dialog'
import { BoardColumn } from './board-column'
import { TaskCard } from './task-card'
import { MarkBlockedDialog } from './mark-blocked-dialog'
import { BoardFilterBar } from './board-filters'
import { SavedViewsMenu } from './saved-views-menu'
import type { SavedViewRow } from '@/app/actions/saved-views'
import { describeDropped, resolveViewConfig, type ViewConfig } from '@/lib/tasks/saved-views'
import { ViewSwitcher } from './views/view-switcher'
import { ListView } from './views/list-view'
import { TableView } from './views/table-view'
import { CalendarView } from './views/calendar-view'
import { TaskDetailDrawer } from '@/components/tasks/task-detail-drawer'
import { useOfflineBoardTasks } from '@/lib/offline/offline-tasks'
import { updateTaskStatus } from '@/app/actions/tasks'
import { updateTask } from '@/app/actions/task-details'
import { toDeadlineIso } from '@/lib/tasks/deadline'
import { tasksToCsv, type TaskView } from '@/lib/tasks/views'
import { runMutation } from '@/lib/tasks/mutation'
import { actionableIds, setGroupSelected, summarizeBulk, toggleSelected } from '@/lib/tasks/selection'
import { bulkAssignOwner, bulkDeleteTasks, bulkUpdateTasks } from '@/app/actions/bulk'
import { BulkBar } from './views/bulk-bar'
import { openPrerequisiteCounts, subtaskProgress, topLevelTasks, type DependencyEdge } from '@/lib/tasks/hierarchy'
import { DEFAULT_BOARD_FILTERS, filterBoardTasks, planStatusMove, type BoardFilters } from '@/lib/tasks/board'

const STATUSES = ['backlog', 'today', 'doing', 'blocked', 'review', 'done']

const STATUS_CONFIG: Record<string, { label: string, color: string, emptyMsg: string }> = {
  backlog: { label: 'Backlog', color: 'bg-slate-200 text-slate-700', emptyMsg: 'No pending tasks.' },
  today: { label: 'Today', color: 'bg-indigo-100 text-indigo-700 border border-indigo-200', emptyMsg: 'Nothing scheduled for today.' },
  doing: { label: 'Doing', color: 'bg-amber-100 text-amber-700 border border-amber-200', emptyMsg: 'No active focus.' },
  blocked: { label: 'Blocked', color: 'bg-red-100 text-red-700 border border-red-200', emptyMsg: 'Clear runway.' },
  review: { label: 'Review', color: 'bg-purple-100 text-purple-700 border border-purple-200', emptyMsg: 'Nothing strictly pending review.' },
  done: { label: 'Done', color: 'bg-emerald-100 text-emerald-700 border border-emerald-200', emptyMsg: 'No completed tasks yet.' },
}

type Label = { id: string; name: string; color: string }

export function BoardClient({
  project,
  initialTasks,
  canEdit = true,
  currentUserId,
  todayKey,
  cycles = [],
  labels = [],
  initialView = 'board',
  dependencies = [],
  externalStatus = {},
  members = [],
  savedViews = [],
}: {
  project: any
  initialTasks: any[]
  canEdit?: boolean
  currentUserId: string
  todayKey: string
  cycles?: { id: string; name: string }[]
  labels?: Label[]
  initialView?: TaskView
  dependencies?: DependencyEdge[]
  externalStatus?: Record<string, string>
  members?: { id: string; name: string }[]
  savedViews?: SavedViewRow[]
}) {
  const tasks = useOfflineBoardTasks(project.id, initialTasks)
  const [optimisticTasks, applyPatch] = useOptimistic(tasks, (state: any[], change: { id: string; patch: Record<string, unknown> }) =>
    state.map((t) => (t.id === change.id ? { ...t, ...change.patch } : t))
  )
  const [view, setView] = useState<TaskView>(initialView)
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const [, startTransition] = useTransition()
  const [filters, setFilters] = useState<BoardFilters>(DEFAULT_BOARD_FILTERS)
  const [blockingTaskId, setBlockingTaskId] = useState<string | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  )

  const owners = useMemo(() => {
    const byId = new Map<string, string>()
    for (const t of tasks) if (t.owner_id && t.owner?.full_name) byId.set(t.owner_id, t.owner.full_name)
    return Array.from(byId, ([id, name]) => ({ id, name }))
  }, [tasks])
  const labelsById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels])
  const [showSubtasks, setShowSubtasks] = useState(false)
  const [activeViewId, setActiveViewId] = useState<string | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  // Subtask progress and "waiting on" counts are derived from the live (optimistic) list, so
  // finishing a prerequisite updates the badge instantly instead of after a refetch.
  const decorated = useMemo(() => {
    const progress = subtaskProgress(optimisticTasks)
    const waiting = openPrerequisiteCounts(optimisticTasks, dependencies, externalStatus)
    return optimisticTasks.map((t) => ({
      ...t,
      subtask_done: progress.get(t.id)?.done ?? 0,
      subtask_total: progress.get(t.id)?.total ?? 0,
      open_prereqs: waiting.get(t.id) ?? 0,
    }))
  }, [optimisticTasks, dependencies, externalStatus])
  const subtaskCount = decorated.filter((t) => t.parent_id).length
  const scoped = showSubtasks ? decorated : topLevelTasks(decorated)
  const visible = filterBoardTasks(scoped, filters, { userId: currentUserId, todayKey })
  const dragging = draggingId ? optimisticTasks.find((t) => t.id === draggingId) : null
  const viewProps = {
    tasks: visible,
    canEdit,
    todayKey,
    labelsById,
    onMove: moveTask,
    onOpen: setOpenTaskId,
    // Selection only exists for people who can edit, and only in the views that list rows.
    selection: canEdit
      ? {
          selected,
          onToggle: (id: string) => setSelected((s) => toggleSelected(s, id)),
          onToggleMany: (ids: string[], checked: boolean) => setSelected((s) => setGroupSelected(s, ids, checked)),
        }
      : undefined,
  }

  /** The one status-change path for drag and the card menu: optimistic, offline-aware. */
  function moveTask(task: any, target: string) {
    const plan = planStatusMove(task.status, target)
    if (plan.kind === 'noop') return
    if (plan.kind === 'needs-reason') {
      setBlockingTaskId(task.id)
      return
    }
    // Soft warning only: dependencies inform, they do not lock a task (people know their own context).
    const waiting = decorated.find((t) => t.id === task.id)?.open_prereqs ?? 0
    if (waiting > 0 && ['doing', 'review', 'done'].includes(plan.status)) {
      toast.warning(`Still waiting on ${waiting} prerequisite${waiting === 1 ? '' : 's'} — moved anyway.`)
    }
    startTransition(async () => {
      applyPatch({ id: task.id, patch: { status: plan.status } })
      if (!navigator.onLine) {
        const { addToSyncQueue } = await import('@/lib/offline/sync-queue')
        await addToSyncQueue('update_task_status', 'task', task.id, { status: plan.status }, task.workspace_id, project.id)
        return
      }
      const failure = await runMutation(() => updateTaskStatus(task.id, plan.status, { projectId: project.id }), 'Could not move the task')
      if (failure) toast.error(failure)
    })
  }

  const selectedIds = actionableIds(visible, selected)

  /**
   * One path for every bulk action: optimistic, never rejects, and reports what RLS actually allowed
   * (a forbidden row is skipped silently by the database, so the count comes from the server).
   */
  function runBulk(verb: string, patch: Record<string, unknown> | null, call: () => Promise<{ success: boolean; changed?: number; error?: { message: string } }>) {
    const ids = selectedIds
    if (ids.length === 0) return
    if (!navigator.onLine) {
      toast.error('Bulk changes need a connection')
      return
    }
    setBulkBusy(true)
    startTransition(async () => {
      if (patch) for (const id of ids) applyPatch({ id, patch })
      let res: Awaited<ReturnType<typeof call>> | null = null
      try {
        res = await call()
      } catch {
        res = null
      }
      setBulkBusy(false)
      if (!res || !res.success) {
        toast.error(res && !res.success ? res.error?.message ?? 'Bulk update failed' : 'Bulk update failed. Nothing was saved.')
        return
      }
      const summary = summarizeBulk(verb, ids.length, res.changed ?? 0)
      if (summary.ok) toast.success(summary.message)
      else toast.error(summary.message)
      setSelected(new Set())
    })
  }

  function bulkDelete() {
    const n = selectedIds.length
    if (n === 0) return
    if (!window.confirm(`Delete ${n} task${n === 1 ? '' : 's'}? Their subtasks are deleted too. This cannot be undone.`)) return
    runBulk('Deleted', null, () => bulkDeleteTasks(project.id, selectedIds))
  }

  /** Calendar drag-to-reschedule: same optimistic + offline-aware shape as moveTask. */
  function rescheduleTask(task: any, dayKey: string) {
    const deadline = toDeadlineIso(dayKey)
    if (!deadline) return
    startTransition(async () => {
      applyPatch({ id: task.id, patch: { deadline } })
      if (!navigator.onLine) {
        const { addToSyncQueue } = await import('@/lib/offline/sync-queue')
        await addToSyncQueue('update_task', 'task', task.id, { deadline }, task.workspace_id, project.id)
        return
      }
      const failure = await runMutation(() => updateTask(task.id, { deadline }, project.id), 'Could not reschedule the task')
      if (failure) toast.error(failure)
    })
  }

  /** Switching views keeps the URL shareable without a navigation (no server refetch). */
  function changeView(next: TaskView) {
    setView(next)
    const url = new URL(window.location.href)
    if (next === 'board') url.searchParams.delete('view')
    else url.searchParams.set('view', next)
    window.history.replaceState(null, '', url)
  }

  /** Apply a stored view. Filters naming a person/cycle/label that no longer exists are reset, and the person is told. */
  function applyView(row: SavedViewRow) {
    const known = new Set([...owners.map((o) => o.id), ...members.map((m) => m.id)])
    const { config, dropped } = resolveViewConfig(row.config, {
      owners: Array.from(known, (id) => ({ id })),
      cycles,
      labels,
    })
    changeView(config.view)
    setFilters(config.filters)
    setShowSubtasks(config.showSubtasks)
    setSelected(new Set())
    const note = describeDropped(dropped)
    if (note) toast.warning(note)
  }

  function exportCsv() {
    const csv = tasksToCsv(visible, new Map(labels.map((l) => [l.id, l.name])))
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' })
    const href = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const slug = String(project.name ?? 'project').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'project'
    a.href = href
    a.download = `${slug}-tasks-${todayKey}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(href)
  }

  function onDragStart(e: DragStartEvent) {
    setDraggingId(String(e.active.id))
  }

  function onDragEnd(e: DragEndEvent) {
    setDraggingId(null)
    if (!e.over) return
    const task = optimisticTasks.find((t) => t.id === e.active.id)
    if (task) moveTask(task, String(e.over.id))
  }

  if (tasks.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 bg-white border border-border/50 rounded-3xl shadow-sm">
        <h2 className="text-xl font-bold tracking-tight mb-2">No tasks yet.</h2>
        <p className="text-muted-foreground text-sm mb-6 text-center max-w-sm">
          {canEdit
            ? 'Break this project down into manageable chunks. Create the first task and start moving.'
            : 'This project has no tasks yet.'}
        </p>
        {canEdit && (
          <CreateTaskDialog projectId={project.id} trigger={<Button className="rounded-xl shadow-sm px-6 h-11"><Plus className="w-4 h-4 mr-2"/> Create first task</Button>} />
        )}
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-3">
          <ViewSwitcher view={view} onChange={changeView} />
          <SavedViewsMenu
            projectId={project.id}
            views={savedViews}
            currentUserId={currentUserId}
            canEdit={canEdit}
            current={{ view, filters, showSubtasks } satisfies ViewConfig}
            activeId={activeViewId}
            onActiveChange={setActiveViewId}
            onApply={applyView}
          />
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={visible.length === 0} className="h-9 rounded-full">
            <Download className="mr-1.5 h-4 w-4" />Export CSV
          </Button>
          {canEdit && (
            <CreateTaskDialog projectId={project.id} trigger={<Button size="sm" className="rounded-full h-9 px-4 shadow-sm bg-primary text-primary-foreground focus-visible:ring-offset-2"><Plus className="w-4 h-4 mr-1.5" />New Task</Button>} />
          )}
        </div>
      </div>

      <BoardFilterBar
        filters={filters}
        onChange={setFilters}
        owners={owners}
        cycles={cycles}
        labels={labels}
        shown={visible.length}
        total={scoped.length}
        subtaskCount={subtaskCount}
        showSubtasks={showSubtasks}
        onShowSubtasks={setShowSubtasks}
      />

      {view !== 'board' && (
        <div className="min-h-0 flex-1 overflow-y-auto px-1">
          {view === 'list' && <ListView {...viewProps} />}
          {view === 'table' && <TableView {...viewProps} />}
          {view === 'calendar' && <CalendarView {...viewProps} onReschedule={rescheduleTask} />}
          {canEdit && (view === 'list' || view === 'table') && selectedIds.length > 0 && (
            <BulkBar
              count={selectedIds.length}
              members={members}
              busy={bulkBusy}
              onStatus={(status) => runBulk('Updated', { status }, () => bulkUpdateTasks(project.id, selectedIds, { status }))}
              onPriority={(priority) => runBulk('Updated', { priority }, () => bulkUpdateTasks(project.id, selectedIds, { priority }))}
              onAssign={(ownerId) => runBulk('Updated', { owner_id: ownerId }, () => bulkAssignOwner(project.id, selectedIds, ownerId))}
              onDelete={bulkDelete}
              onClear={() => setSelected(new Set())}
            />
          )}
        </div>
      )}

      {view === 'board' && (
      <DndContext id={`board-${project.id}`} sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDraggingId(null)}>
        <div className="flex-1 flex gap-4 md:gap-6 px-1">

          {STATUSES.map((status) => {
            const colTasks = visible.filter((t) => t.status === status)
            const config = STATUS_CONFIG[status]
            return (
              <BoardColumn key={status} status={status} config={config} count={colTasks.length}>
                {colTasks.length === 0 ? (
                  <div className="text-xs font-medium text-slate-400 text-center py-6 px-4 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                    {config.emptyMsg}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {colTasks.map((task) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        projectId={project.id}
                        canEdit={canEdit}
                        labels={(task.label_ids ?? []).map((id: string) => labelsById.get(id)).filter(Boolean) as Label[]}
                        onMove={(s) => moveTask(task, s)}
                      />
                    ))}
                  </div>
                )}
              </BoardColumn>
            )
          })}
        </div>

        <DragOverlay>
          {dragging ? (
            <div className="w-[280px] rounded-2xl border border-border bg-white p-4 text-sm font-medium shadow-lg">{dragging.title}</div>
          ) : null}
        </DragOverlay>
      </DndContext>
      )}

      {view !== 'board' && openTaskId && (
        <TaskDetailDrawer
          taskId={openTaskId}
          projectId={project.id}
          open
          onOpenChange={(open) => {
            if (!open) setOpenTaskId(null)
          }}
        />
      )}

      {blockingTaskId && (
        <MarkBlockedDialog
          taskId={blockingTaskId}
          projectId={project.id}
          open
          onOpenChange={(open) => {
            if (!open) setBlockingTaskId(null)
          }}
        />
      )}
    </div>
  )
}
