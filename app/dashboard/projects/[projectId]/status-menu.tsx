'use client'

import { useState } from 'react'
import { MoreHorizontal, Loader2 } from 'lucide-react'
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuTrigger,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import { updateTaskStatus, deleteTask } from '@/app/actions/tasks'
import { duplicateTask } from '@/app/actions/duplicate-task'
import { toast } from 'sonner'
import { runMutation } from '@/lib/tasks/mutation'
import { MarkBlockedDialog } from './mark-blocked-dialog'

const STATUSES = ['backlog', 'today', 'doing', 'review', 'done']

export function StatusMenu({ task, projectId, onMove }: { task: any, projectId: string, onMove?: (status: string) => void }) {
  const [isUpdating, setIsUpdating] = useState(false)
  const [showBlockedDialog, setShowBlockedDialog] = useState(false)

  const handleStatusUpdate = async (status: string) => {
    // The board passes onMove so the menu shares its optimistic path (and its
    // Mark Blocked reason dialog). Without it, keep the standalone behaviour.
    if (onMove) {
      onMove(status)
      return
    }
    if (status === 'blocked') {
      setShowBlockedDialog(true)
      return
    }
    setIsUpdating(true)
    
    if (!navigator.onLine) {
       const { addToSyncQueue } = await import('@/lib/offline/sync-queue');
       await addToSyncQueue('update_task_status', 'task', task.id, { status }, task.workspace_id, projectId);
    } else {
       const failure = await runMutation(() => updateTaskStatus(task.id, status, { projectId }), 'Could not move the task')
       if (failure) toast.error(failure)
    }
    
    setIsUpdating(false)
  }

  const handleDuplicate = async () => {
    setIsUpdating(true)
    const failure = await runMutation(async () => {
      const res = await duplicateTask(task.id, projectId)
      if (res.success && res.warning) toast.warning(res.warning)
      else if (res.success) toast.success('Task duplicated')
      return res
    }, 'Could not duplicate the task')
    if (failure) toast.error(failure)
    setIsUpdating(false)
  }

  const handleDelete = async () => {
    if (confirm('Delete this task?')) {
      setIsUpdating(true)
      const failure = await runMutation(() => deleteTask(task.id, projectId), 'Could not delete the task')
      if (failure) toast.error(failure)
      setIsUpdating(false)
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<button className="text-slate-400 hover:text-slate-700 transition-colors tap p-1.5 rounded-md hover:bg-slate-100" aria-label={`Actions for ${task.title}`} disabled={isUpdating} />}>
            {isUpdating ? <Loader2 className="w-4 h-4 animate-spin" /> : <MoreHorizontal className="w-5 h-5" />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48 rounded-xl">
          {STATUSES.map(s => (
            <DropdownMenuItem 
              key={s} 
              disabled={s === task.status}
              onClick={() => handleStatusUpdate(s)}
              className="capitalize text-sm font-medium"
            >
              Move to {s}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem 
            disabled={task.status === 'blocked'}
            onClick={() => handleStatusUpdate('blocked')}
            className="text-red-600 focus:text-red-700 font-medium text-sm"
          >
            Mark Blocked
          </DropdownMenuItem>
          <DropdownMenuItem 
            onClick={handleDuplicate}
            className="text-sm font-medium"
          >
            Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem 
            onClick={handleDelete}
            className="text-red-600 focus:text-red-700 font-medium text-sm"
          >
            Delete Task
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <MarkBlockedDialog 
        taskId={task.id} 
        projectId={projectId} 
        open={showBlockedDialog} 
        onOpenChange={setShowBlockedDialog} 
      />
    </>
  )
}
