'use client'

import { useState } from 'react'
import { useDraggable } from '@dnd-kit/core'
import { isPast } from 'date-fns'
import { Timer, AlertCircle, Loader2 } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { labelStyle } from '@/lib/labels'
import { StatusMenu } from './status-menu'
import { TaskBadges } from './views/shared'
import { TaskDetailDrawer } from '@/components/tasks/task-detail-drawer'
import { startFocusSession } from '@/app/actions/focus'

function initialsOf(name?: string | null) {
  if (!name) return 'U'
  return name.split(' ').map((n) => n[0]).join('').substring(0, 2).toUpperCase()
}

export function TaskCard({
  task,
  projectId,
  canEdit = true,
  labels = [],
  onMove,
}: {
  task: any
  projectId: string
  canEdit?: boolean
  labels?: { id: string; name: string; color: string }[]
  onMove?: (status: string) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id, disabled: !canEdit })
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [focusing, setFocusing] = useState(false)
  const isOverdue = task.deadline && isPast(new Date(task.deadline)) && task.status !== 'done'

  const owner = task.owner
  const ownerInitials = owner?.full_name ? initialsOf(owner.full_name) : 'U'

  const completedPomodoros = task.completed_pomodoros || 0

  const handleFocus = async (e: React.MouseEvent) => {
    e.stopPropagation()
    setFocusing(true)
    const res = await startFocusSession(task.id, projectId)
    // On success the action redirects to the focus screen; only reset on error.
    if (res?.error) {
      alert(res.error)
      setFocusing(false)
    }
  }

  return (
    <>
      <div 
        ref={setNodeRef}
        {...listeners}
        {...attributes}
        onClick={() => setDrawerOpen(true)}
        className={cn(
          "bg-white rounded-2xl p-4 shadow-sm border transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 group cursor-pointer",
          task.status === 'blocked' ? "border-l-4 border-l-red-500 border-y-border border-r-border" : "border-border/60",
          task.status === 'done' && "opacity-60 hover:opacity-100 bg-slate-50 border-transparent shadow-none",
          isDragging && "opacity-40"
        )}
      >
        
        {/* Top Labels */}
        <div className="flex items-start justify-between mb-2">
          <div className="flex gap-1.5 flex-wrap">
            {task.priority === 'high' && <span className="text-xs font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md">High</span>}
            {isOverdue && <span className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-red-700 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded-md"><AlertCircle className="w-3 h-3"/> Overdue</span>}
            {task.carry_over_count > 0 && <span className="text-xs font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md">Carried ×{task.carry_over_count}</span>}
            {labels.map((l) => (
              <span key={l.id} className={cn('text-xs font-semibold px-1.5 py-0.5 rounded-md border', labelStyle(l.color))}>{l.name}</span>
            ))}
          </div>
          {canEdit && (
            <div onClick={e => e.stopPropagation()}>
              <StatusMenu task={task} projectId={projectId} onMove={onMove} />
            </div>
          )}
        </div>

        {/* Content */}
        <h4 className={cn("font-medium text-base md:text-sm text-foreground mb-1 leading-snug", task.status === 'done' && "line-through text-slate-500")}>
          {task.title}
        </h4>
        
        <TaskBadges task={task} />

        {task.status === 'blocked' && task.blocked_reason && (
          <div className="mt-2 text-xs font-medium text-red-700 bg-red-50 border border-red-100 p-2 rounded-lg line-clamp-2 leading-relaxed">
            {task.blocked_reason}
          </div>
        )}

        {/* Progress Footer */}
        <div className="flex items-center justify-between mt-4">
          <div className="flex items-center gap-3">
            <Avatar
              title={owner?.full_name || 'Unassigned'}
              className="w-7 h-7 border bg-slate-100 text-slate-600 font-bold outline-1 outline-offset-1 outline-transparent group-hover:outline-slate-200 transition-all"
            >
              {task.owner_id ? (
                <>
                  <AvatarImage src={owner?.avatar_url || undefined} alt={owner?.full_name || ''} />
                  <AvatarFallback className="text-xs">{ownerInitials}</AvatarFallback>
                </>
              ) : (
                <AvatarFallback className="text-xs bg-dashed border border-slate-300 bg-slate-50 text-slate-400">?</AvatarFallback>
              )}
            </Avatar>
            
            {task.estimate_pomodoros > 0 && (
              <div className="flex items-center gap-1 text-xs font-semibold text-slate-500">
                <span className={cn("w-1.5 h-1.5 rounded-full", completedPomodoros >= task.estimate_pomodoros ? "bg-emerald-500" : "bg-slate-300")} />
                {completedPomodoros} / {task.estimate_pomodoros}
              </div>
            )}
          </div>

          {canEdit && task.status !== 'done' && task.status !== 'blocked' && (
             <Button
              size="sm"
              variant="ghost"
              onClick={handleFocus}
              disabled={focusing}
              className="px-2 text-xs font-semibold text-primary hover:bg-primary/5 hover:text-primary [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
             >
              {focusing ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Timer className="w-3.5 h-3.5 mr-1" />} Focus
             </Button>
          )}
        </div>

      </div>

      <TaskDetailDrawer 
        taskId={task.id} 
        projectId={projectId} 
        open={drawerOpen} 
        onOpenChange={setDrawerOpen} 
      />
    </>
  )
}

