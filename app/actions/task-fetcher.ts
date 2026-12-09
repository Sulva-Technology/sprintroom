'use server'

import { createClient } from '@/lib/supabase/server'
import { candidatePrerequisites, type DependencyEdge } from '@/lib/tasks/hierarchy'

export async function getTaskDetails(taskId: string) {
  const supabase = await createClient()

  const { data: task } = await supabase
    .from('tasks')
    .select('*, projects(name, workspace_id)')
    .eq('id', taskId)
    .single()

  if (!task) return { error: 'Task not found' }

  const [
    { data: checklists },
    { data: comments },
    { data: focusSessions },
    { data: activityLogs },
    { data: timeEntries },
    { data: authData },
    { data: fieldRows },
    { data: fieldValueRows },
  ] = await Promise.all([
    supabase.from('task_checklist_items').select('*').eq('task_id', taskId).order('created_at', { ascending: true }),
    supabase.from('task_comments').select('*').eq('task_id', taskId).order('created_at', { ascending: false }),
    supabase.from('focus_sessions').select('*').eq('task_id', taskId).order('created_at', { ascending: false }),
    supabase.from('task_activity').select('*').eq('task_id', taskId).order('created_at', { ascending: false }),
    supabase.from('time_entries').select('id, user_id, minutes, entry_date, note, created_at').eq('task_id', taskId).order('entry_date', { ascending: false }).order('created_at', { ascending: false }),
    supabase.auth.getUser(),
    supabase.from('custom_fields').select('id, name, field_type, options').eq('workspace_id', (task.projects as any)?.workspace_id).order('position', { ascending: true }).order('created_at', { ascending: true }),
    supabase.from('task_custom_values').select('field_id, value').eq('task_id', taskId),
  ])
  const currentUserId = authData?.user?.id ?? null

  const { data: memberRows } = await supabase
    .from('workspace_members')
    .select('user_id, role')
    .eq('workspace_id', (task.projects as any)?.workspace_id)

  const { data: cycleRows } = await supabase
    .from('cycles')
    .select('id, name, starts_on')
    .eq('workspace_id', (task.projects as any)?.workspace_id)
    .is('completed_at', null)
    .order('starts_on', { ascending: true })

  const [{ data: labelRows }, { data: taskLabelRows }] = await Promise.all([
    supabase.from('labels').select('id, name, color').eq('workspace_id', (task.projects as any)?.workspace_id).order('name'),
    supabase.from('task_labels').select('label_id').eq('task_id', taskId),
  ])

  // Subtasks, dependencies and the tasks that could be added as a prerequisite.
  const [
    { data: subtaskRows },
    { data: blockedByRows },
    { data: blockingRows },
    { data: projectTaskRows },
    { data: parentRow },
  ] = await Promise.all([
    supabase.from('tasks').select('id, title, status').eq('parent_id', taskId).order('created_at', { ascending: true }),
    supabase.from('task_dependencies').select('id, depends_on_id').eq('task_id', taskId),
    supabase.from('task_dependencies').select('id, task_id').eq('depends_on_id', taskId),
    supabase.from('tasks').select('id, title, status, parent_id').eq('project_id', task.project_id).neq('id', taskId).order('created_at', { ascending: false }).limit(300),
    task.parent_id
      ? supabase.from('tasks').select('id, title').eq('id', task.parent_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  // Prerequisites / dependents may live in another project, so resolve them by id.
  const relatedIds = Array.from(new Set([
    ...(blockedByRows || []).map((r: any) => r.depends_on_id),
    ...(blockingRows || []).map((r: any) => r.task_id),
  ]))
  const { data: relatedRows } = relatedIds.length > 0
    ? await supabase.from('tasks').select('id, title, status').in('id', relatedIds)
    : { data: [] }
  const relatedById = new Map((relatedRows || []).map((r: any) => [r.id, r]))

  // The loop check needs the edges among the candidates too (the DB re-checks authoritatively).
  const candidatePool = projectTaskRows || []
  const poolIds = [taskId, ...candidatePool.map((r: any) => r.id)]
  const { data: graphRows } = await supabase.from('task_dependencies').select('task_id, depends_on_id').in('task_id', poolIds)
  const dependencyCandidates = candidatePrerequisites(candidatePool, (graphRows || []) as DependencyEdge[], taskId)
    .map((c: any) => ({ id: c.id, title: c.title, status: c.status }))

  // Resolve real names/avatars for everyone referenced (owner, members, comment
  // authors, activity actors) in one query. Previously these were never joined,
  // so the UI showed generic "Assigned"/"Member" placeholders.
  const ids = new Set<string>()
  if (task.owner_id) ids.add(task.owner_id)
  ;(memberRows || []).forEach((m: any) => m.user_id && ids.add(m.user_id))
  ;(comments || []).forEach((c: any) => c.user_id && ids.add(c.user_id))
  ;(activityLogs || []).forEach((a: any) => a.user_id && ids.add(a.user_id))
  ;(timeEntries || []).forEach((t: any) => t.user_id && ids.add(t.user_id))

  const { data: profiles } = ids.size > 0
    ? await supabase.from('profiles').select('id, full_name, avatar_url, email').in('id', Array.from(ids))
    : { data: [] }

  const profileById = new Map((profiles || []).map((p: any) => [p.id, p]))

  return {
    task,
    owner: task.owner_id ? profileById.get(task.owner_id) || null : null,
    checklists: checklists || [],
    comments: (comments || []).map((c: any) => ({ ...c, author: profileById.get(c.user_id) || null })),
    focusSessions: focusSessions || [],
    timeEntries: (timeEntries || []).map((t: any) => ({ ...t, author: profileById.get(t.user_id) || null })),
    currentUserId,
    customFields: (fieldRows || []).map((f: any) => ({ id: f.id, name: f.name, field_type: f.field_type, options: Array.isArray(f.options) ? f.options : [] })),
    customValues: Object.fromEntries((fieldValueRows || []).map((v: any) => [v.field_id, v.value])),
    myRole: (memberRows || []).find((m: any) => m.user_id === currentUserId)?.role ?? null,
    activityLogs: (activityLogs || []).map((a: any) => ({ ...a, actor: profileById.get(a.user_id) || null })),
    cycles: cycleRows || [],
    labels: labelRows || [],
    labelIds: (taskLabelRows || []).map((r: any) => r.label_id),
    parent: parentRow ? { id: (parentRow as any).id, title: (parentRow as any).title } : null,
    subtasks: subtaskRows || [],
    blockedBy: (blockedByRows || [])
      .map((r: any) => ({ edgeId: r.id, task: relatedById.get(r.depends_on_id) }))
      .filter((r: any) => r.task),
    blocking: (blockingRows || [])
      .map((r: any) => ({ edgeId: r.id, task: relatedById.get(r.task_id) }))
      .filter((r: any) => r.task),
    dependencyCandidates,
    members: (memberRows || []).map((m: any) => {
      const p = profileById.get(m.user_id)
      return {
        id: m.user_id,
        role: m.role,
        full_name: p?.full_name || 'Unknown member',
        avatar_url: p?.avatar_url || null,
        email: p?.email || null,
      }
    }),
  }
}
