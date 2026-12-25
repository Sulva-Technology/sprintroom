'use client'

import { CalendarDays, KanbanSquare, List, Table2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { TASK_VIEWS, type TaskView } from '@/lib/tasks/views'

const META: Record<TaskView, { label: string; Icon: typeof List }> = {
  board: { label: 'Board', Icon: KanbanSquare },
  list: { label: 'List', Icon: List },
  table: { label: 'Table', Icon: Table2 },
  calendar: { label: 'Calendar', Icon: CalendarDays },
}

export function ViewSwitcher({ view, onChange }: { view: TaskView; onChange: (v: TaskView) => void }) {
  return (
    <div role="tablist" aria-label="Project view" className="flex w-full rounded-lg border sm:inline-flex sm:w-auto border-border bg-slate-50 p-0.5">
      {TASK_VIEWS.map((v) => {
        const { label, Icon } = META[v]
        const active = v === view
        return (
          <button
            key={v}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(v)}
            className={cn(
              'inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-sm md:min-h-8 md:px-3 font-semibold transition-colors',
              active ? 'bg-white text-foreground shadow-sm' : 'text-slate-500 hover:text-slate-800'
            )}
          >
            <Icon className="hidden h-4 w-4 min-[360px]:block" />
            {label}
          </button>
        )
      })}
    </div>
  )
}
