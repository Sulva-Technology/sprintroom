import { createClient } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import { Activity, Plus, Timer, ShieldAlert, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import Link from 'next/link'
import { BoardClient } from './board-client'
import { ErrorBoundary } from '@/components/error-boundary'
import { RecurringTaskDialog } from './recurring-task-dialog'
import { CacheWriter } from '@/components/offline/cache-writer'
import { canEditWorkspace, getWorkspaceRole } from '@/app/actions/roles'
import { canEditProject, canDeleteProject } from '@/lib/projects/permissions'
import { ProjectSettingsDialog } from './project-settings-dialog'
import { dateKeyInTimeZone } from '@/lib/tasks/my-day'
import { parseView } from '@/lib/tasks/views'

export default async function ProjectBoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>
  searchParams: Promise<{ view?: string | string[] }>
}) {
  const supabase = await createClient()
  const initialView = parseView((await searchParams).view)

  let user = null;
  try {
    const { data: { user: fetchedUser }, error: userError } = await supabase.auth.getUser();
    if (userError) {
      console.error('Error fetching user:', userError);
    } else {
      user = fetchedUser;
    }
  } catch (e: any) {
    console.error('Exception fetching user:', e);
  }

  if (!user) return null

  const resolvedParams = await params

  let project = null;
  try {
    // Fetch project details
    const { data: fetchedProject, error: projectError } = await supabase
      .from('projects')
      .select('*, tasks(id, title, description, status, owner_id, priority, deadline, blocked_reason, workspace_id, cycle_id, carry_over_count, parent_id, estimate_pomodoros, task_labels(label_id))') // Optimized tasks selection
      .eq('id', resolvedParams.projectId)
      .single();

    if (projectError) {
      console.error('Error fetching project:', projectError);
      return notFound(); // Or a more specific error page
    } else {
      project = fetchedProject;
    }
  } catch (e: any) {
    console.error('Exception fetching project:', e);
    return notFound(); // Or a more specific error page
  }

  if (!project) return notFound()

  let workspaceMembers: any[] = [];
  try {
    // In a real app we fetch workspace_members. We'll simulate team members here for assignment.
    const { data: fetchedMembers, error: membersError } = await supabase
      .from('workspace_members')
      .select('user_id, role')
      .eq('workspace_id', project.workspace_id);

    if (membersError) {
      console.error('Error fetching workspace members:', membersError);
    } else if (fetchedMembers) {
      workspaceMembers = fetchedMembers;
    }
  } catch (e: any) {
    console.error('Exception fetching workspace members:', e);
  }

  const rawTasks = project.tasks || []

  // Names for the bulk "Assign…" picker.
  const memberIds = workspaceMembers.map((m: any) => m.user_id)
  const { data: memberProfiles } = memberIds.length > 0
    ? await supabase.from('profiles').select('id, full_name, email').in('id', memberIds)
    : { data: [] }
  const memberProfileById = new Map((memberProfiles ?? []).map((p: any) => [p.id, p]))
  const members = memberIds.map((id: string) => {
    const p: any = memberProfileById.get(id)
    return { id, name: (p?.full_name || p?.email || 'Unknown member') as string }
  })

  // Attach real owner profiles so the board can show who owns each task
  // (previously every assignee rendered as a generic "U" avatar).
  const ownerIds = Array.from(new Set(rawTasks.map((t: any) => t.owner_id).filter(Boolean)))
  const { data: ownerProfiles } = ownerIds.length > 0
    ? await supabase.from('profiles').select('id, full_name, avatar_url').in('id', ownerIds)
    : { data: [] }
  const ownerById = new Map((ownerProfiles || []).map((p: any) => [p.id, p]))

  // Dependency edges for this project's tasks, plus the status of any prerequisite that lives
  // in another project (so "waiting on N" is right even for cross-project links).
  const projectTaskIds = rawTasks.map((t: any) => t.id)
  const { data: edgeRows } = projectTaskIds.length > 0
    ? await supabase.from('task_dependencies').select('task_id, depends_on_id').in('task_id', projectTaskIds)
    : { data: [] }
  const dependencies = (edgeRows ?? []) as { task_id: string; depends_on_id: string }[]
  const inProject = new Set(projectTaskIds)
  const externalIds = Array.from(new Set(dependencies.map((e) => e.depends_on_id).filter((id) => !inProject.has(id))))
  const { data: externalRows } = externalIds.length > 0
    ? await supabase.from('tasks').select('id, status').in('id', externalIds)
    : { data: [] }
  const externalStatus = Object.fromEntries((externalRows ?? []).map((r: any) => [r.id, r.status as string]))

  const tasks = rawTasks.map((t: any) => ({
    ...t,
    owner: t.owner_id ? ownerById.get(t.owner_id) || null : null,
    label_ids: (t.task_labels ?? []).map((x: any) => x.label_id),
  }))

  // Viewers get a read-only board (RLS enforces it; this hides the controls).
  const canEdit = await canEditWorkspace(project.workspace_id)
  const role = await getWorkspaceRole(project.workspace_id)
  const canManageProject = canEditProject(role, project.created_by ?? null, user.id)
  const { data: viewerProfile } = await supabase.from('profiles').select('timezone').eq('id', user.id).single()
  const todayKey = dateKeyInTimeZone(new Date(), viewerProfile?.timezone)
  const { data: openCycles } = await supabase
    .from('cycles')
    .select('id, name')
    .eq('workspace_id', project.workspace_id)
    .is('completed_at', null)
    .order('starts_on', { ascending: true })
  const { data: workspaceLabels } = await supabase
    .from('labels')
    .select('id, name, color')
    .eq('workspace_id', project.workspace_id)
    .order('name')

  // RLS returns my own views plus the ones teammates shared.
  const { data: savedViews } = await supabase
    .from('saved_views')
    .select('id, name, shared, created_by, config')
    .eq('project_id', project.id)
    .order('name')

  const totalTasks = tasks.length
  const doneTasks = tasks.filter((t: any) => t.status === 'done').length
  const blockedTasks = tasks.filter((t: any) => t.status === 'blocked').length

  const progress = totalTasks === 0 ? 0 : Math.round((doneTasks / totalTasks) * 100)

  // Real count of completed focus sessions for this project.
  const { count: completedSessions } = await supabase
    .from('focus_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('project_id', project.id)
    .eq('status', 'completed')

  return (
    <div className="h-full flex flex-col animate-in fade-in slide-in-from-bottom-4 duration-500 w-full overflow-hidden">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 mb-6 shrink-0 pr-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
             <Link href="/dashboard/projects" className="text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors">
               Projects
             </Link>
             <span className="text-muted-foreground">/</span>
             <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">{project.name}</h1>
          </div>
          <p className="text-muted-foreground font-medium text-sm md:text-base max-w-2xl">
            {project.description || 'No description provided.'}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row justify-end items-start md:items-center gap-6 md:gap-8 w-full md:w-auto">
           {/* Mini Stats */}
           <div className="flex gap-6">
              <div className="flex items-center gap-2">
                 <Progress value={progress} className="w-16 h-2" />
                 <span className="text-sm font-bold text-foreground">{progress}%</span>
              </div>
              <div className="flex items-center gap-1.5 text-sm">
                 <Timer className="w-4 h-4 text-primary" />
                 <span className="font-bold text-foreground">{completedSessions ?? 0} <span className="text-muted-foreground font-medium">sessions</span></span>
              </div>
              {blockedTasks > 0 && (
                <div className="flex items-center gap-1.5 text-sm">
                   <ShieldAlert className="w-4 h-4 text-red-500" />
                   <span className="font-bold text-red-600">{blockedTasks} <span className="text-red-500/80 font-medium">blocked</span></span>
                </div>
              )}
           </div>

           {/* Actions */}
           <div className="flex items-center gap-3">
             {canEdit && <RecurringTaskDialog projectId={project.id} />}
             {canManageProject && (
               <ProjectSettingsDialog
                 project={{ id: project.id, name: project.name, description: project.description ?? null }}
                 canDelete={canDeleteProject(role)}
               />
             )}
             <Button variant="outline" size="sm" render={<Link href="/dashboard/team" />} className="rounded-full shadow-sm bg-white hover:bg-slate-50 border-border h-9">
                 <Activity className="w-4 h-4 mr-2" />
                 View Pulse
             </Button>
             {/* Note: New Task button is implemented inside BoardClient because it uses the dialog state */}
           </div>
        </div>
      </div>

      {/* Board */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden pb-4 snap-x">
         <ErrorBoundary>
            <BoardClient project={project} initialTasks={tasks} canEdit={canEdit} currentUserId={user.id} todayKey={todayKey} cycles={openCycles ?? []} labels={workspaceLabels ?? []} initialView={initialView} dependencies={dependencies} externalStatus={externalStatus} members={members} savedViews={savedViews ?? []} />
         </ErrorBoundary>
      </div>

      <CacheWriter projects={[{ id: project.id, name: project.name, description: project.description, workspace_id: project.workspace_id }]} tasks={tasks} />
    </div>
  )
}