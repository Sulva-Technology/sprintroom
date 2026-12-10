'use server'

import { createClient } from '@/lib/supabase/server'
import { getActiveWorkspaceId } from '@/app/actions/workspaces'
import { pickActiveWorkspaceId, resolveActiveWorkspaceId } from '@/lib/workspace/active-workspace'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { STALE_SESSION_MS, computeActualSeconds, resolveActualSeconds } from '@/lib/focus/actual'

export async function getActiveFocusSession() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  // Only a session left running for a whole day is abandoned. Closing the laptop mid-session (or finishing
  // and walking away) must still be recoverable the next morning, with its note, not silently discarded.
  const staleThreshold = new Date(Date.now() - STALE_SESSION_MS).toISOString()

  const { data: staleSessions } = await supabase
    .from('focus_sessions')
    .select('id')
    .eq('user_id', user.id)
    .eq('status', 'active')
    .lte('started_at', staleThreshold)

  if (staleSessions && staleSessions.length > 0) {
    for (const session of staleSessions) {
      await supabase.from('focus_sessions').update({
        status: 'abandoned',
        ended_at: new Date().toISOString()
      }).eq('id', session.id)
    }
    revalidatePath('/dashboard', 'layout')
  }

  const { data: activeSession, error } = await supabase
    .from('focus_sessions')
    .select('*, tasks(*, projects(*))')
    .eq('user_id', user.id)
    .eq('status', 'active')
    .order('started_at', { ascending: false })
    .limit(1)
    .single()

  if (error || !activeSession) return null

  return {
    ...activeSession,
    // Provide some normalized fields so client can work with it safely
    task_title: (activeSession.tasks as any)?.title || 'Instant Focus',
    project_id: (activeSession.tasks as any)?.project_id || null,
    project_name: (activeSession.tasks as any)?.projects?.name || 'No Project',
    distractions_count: activeSession.distractions_count || 0
  }
}

export async function startFocusSession(taskId: string, projectId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { data: taskData } = await supabase
    .from('tasks')
    .select('workspace_id, project_id')
    .eq('id', taskId)
    .single()

  // Check if already active
  const { data: activeSession } = await supabase
    .from('focus_sessions')
    .select('id')
    .eq('user_id', user.id)
    .eq('status', 'active')
    .single()

  if (activeSession) return { error: 'You already have an active focus session.' }

  const { data, error } = await supabase.from('focus_sessions').insert({
    task_id: taskId,
    user_id: user.id,
    workspace_id: taskData?.workspace_id,
    project_id: taskData?.project_id || projectId,
    status: 'active',
    duration_minutes: 25
  }).select('id').single()

  if (error) return { error: error.message }

  // Record activity log
  await supabase.from('task_activity').insert({
    task_id: taskId,
    user_id: user.id,
    workspace_id: taskData?.workspace_id,
    project_id: projectId,
    type: 'focus_session_started',
    body: 'Started a focus session'
  })

  revalidatePath(`/dashboard/projects/${projectId}`)
  redirect(`/focus/${data.id}`)
}

export async function pauseFocusSession(sessionId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Not authenticated' }

  const { data: session } = await supabase
    .from('focus_sessions')
    .select('status, paused_at, actual_seconds')
    .eq('id', sessionId)
    .eq('user_id', user.id)
    .single()

  if (!session || session.status !== 'active' || session.paused_at || session.actual_seconds !== null) {
    return { success: false, error: 'Session is not running' }
  }

  const { error } = await supabase
    .from('focus_sessions')
    .update({ paused_at: new Date().toISOString() })
    .eq('id', sessionId)

  if (error) return { success: false, error: error.message }
  return { success: true }
}

export async function resumeFocusSession(sessionId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Not authenticated' }

  const { data: session } = await supabase
    .from('focus_sessions')
    .select('status, paused_at, total_paused_seconds')
    .eq('id', sessionId)
    .eq('user_id', user.id)
    .single()

  if (!session || !session.paused_at) {
    return { success: false, error: 'Session is not paused' }
  }

  const pausedMs = Date.now() - new Date(session.paused_at).getTime()
  const addSeconds = Math.max(0, Math.round(pausedMs / 1000))

  const { error } = await supabase
    .from('focus_sessions')
    .update({
      paused_at: null,
      total_paused_seconds: (session.total_paused_seconds || 0) + addSeconds,
    })
    .eq('id', sessionId)

  if (error) return { success: false, error: error.message }
  return { success: true }
}

export async function incrementDistraction(sessionId: string) {
  const supabase = await createClient()

  // Both the read and the write must be scoped to the caller. Without the auth
  // check and the user_id filter, "Sessions viewable by members" let any
  // workspace member read a colleague's session and drive this counter.
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Not authenticated' }

  const { data: session } = await supabase
    .from('focus_sessions')
    .select('distractions_count, task_id')
    .eq('id', sessionId)
    .eq('user_id', user.id)
    .maybeSingle()

  // Not the caller's session (or gone). Must not report success: the offline
  // sync queue treats a clean return as "synced" and drops the queued item.
  if (!session) return { success: false, error: 'Focus session not found' }

  const { error: updateError } = await supabase.from('focus_sessions').update({
    distractions_count: (session.distractions_count || 0) + 1
  }).eq('id', sessionId).eq('user_id', user.id)

  if (updateError) return { success: false, error: updateError.message }

  // Attempt to revalidate if we can find the project
  const s = session as any
  if (s.task_id) {
    const { data: taskData } = await supabase.from('tasks').select('project_id').eq('id', s.task_id).single()
    if (taskData?.project_id) {
      revalidatePath(`/dashboard/projects/${taskData.project_id}`)
    }
  }
  revalidatePath('/dashboard', 'layout')

  return { success: true }
}

/**
 * Core cancellation logic. Idempotent and non-redirecting — safe for offline sync.
 */
export async function cancelFocusSessionCore(sessionId: string) {
  const supabase = await createClient()
  const { data: session } = await supabase.from('focus_sessions').select('*, tasks(project_id)').eq('id', sessionId).single()

  if (!session) return { success: false, error: 'Session not found', projectId: null as string | null }
  const projectId = (session.tasks as any)?.project_id || session.project_id || null

  // Only an active session can be cancelled; otherwise treat as already handled.
  if (session.status !== 'active') {
    return { success: true, projectId }
  }

  await supabase.from('focus_sessions').update({
    status: 'cancelled',
    ended_at: new Date().toISOString()
  }).eq('id', sessionId)

  await supabase.from('task_activity').insert({
    task_id: session.task_id,
    user_id: session.user_id,
    workspace_id: session.workspace_id,
    project_id: projectId,
    type: 'focus_session_cancelled',
    body: 'Cancelled focus session'
  })

  if (projectId) revalidatePath(`/dashboard/projects/${projectId}`)
  return { success: true, projectId }
}

export async function cancelFocusSession(sessionId: string) {
  const result = await cancelFocusSessionCore(sessionId)
  return redirect(result.projectId ? `/dashboard/projects/${result.projectId}` : '/dashboard')
}

/**
 * "End early": stop the clock NOW and remember when, so the time worked is fixed even if the tab is closed
 * before the note is written. The session stays 'active' until it is completed with a note. Idempotent: a second
 * call keeps the first stop time.
 */
export async function stopFocusClock(sessionId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false as const, error: 'Not authenticated' }

  const { data: session } = await supabase
    .from('focus_sessions')
    .select('status, started_at, duration_minutes, paused_at, total_paused_seconds, actual_seconds')
    .eq('id', sessionId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (!session) return { success: false as const, error: 'Focus session not found' }
  if (session.status !== 'active') return { success: false as const, error: 'Session is not running' }
  if (session.actual_seconds !== null) return { success: true as const, actualSeconds: session.actual_seconds as number }

  const actualSeconds = computeActualSeconds({
    startedAt: session.started_at,
    now: Date.now(),
    plannedMinutes: session.duration_minutes,
    pausedAt: session.paused_at,
    totalPausedSeconds: session.total_paused_seconds,
  })

  // Only the first stop wins (actual_seconds IS NULL), and zero matched rows must not read as success.
  const { data: updated, error } = await supabase
    .from('focus_sessions')
    .update({ actual_seconds: actualSeconds, paused_at: null })
    .eq('id', sessionId)
    .eq('user_id', user.id)
    .is('actual_seconds', null)
    .select('id')
  if (error) return { success: false as const, error: 'Could not stop the session' }
  if (!updated || updated.length === 0) return { success: false as const, error: 'Could not stop the session' }

  return { success: true as const, actualSeconds }
}

/**
 * Core completion logic. Idempotent (a second call on an already-completed
 * session is a no-op) and never redirects, so it is safe to call from the
 * offline sync engine as well as from redirecting form actions.
 */
export async function completeFocusSessionCore(sessionId: string, progressNote: string, isMeaningful: boolean, distractions: number, actualSecondsHint?: number | null) {
  const supabase = await createClient()

  const { data: session } = await supabase.from('focus_sessions').select('*, tasks(*)').eq('id', sessionId).single()
  if (!session) return { success: false, error: 'Session not found', projectId: null as string | null }

  const task = session.tasks as any
  const projectId = task?.project_id || session.project_id || null

  // Already completed — don't run the side effects (pomodoro count) again.
  if (session.status === 'completed') {
    return { success: true, projectId }
  }

  // Time actually worked: the stop time if "End early" recorded one, else the server's own clock. A client hint can
  // only lower it (stopped at 2 minutes, wrote the note later), never raise it.
  const serverSeconds = session.actual_seconds ?? computeActualSeconds({
    startedAt: session.started_at,
    now: Date.now(),
    plannedMinutes: session.duration_minutes,
    pausedAt: session.paused_at,
    totalPausedSeconds: session.total_paused_seconds,
  })
  const actualSeconds = session.actual_seconds ?? resolveActualSeconds(serverSeconds, actualSecondsHint)

  // The completion must be checked: a refused UPDATE matches zero rows without an error, and reporting
  // success then would tell the user a session was saved (and the offline queue to drop it) when it was not.
  const { data: completed, error: completeError } = await supabase.from('focus_sessions').update({
    status: 'completed',
    ended_at: new Date().toISOString(),
    progress_note: progressNote,
    is_meaningful: isMeaningful,
    distractions_count: distractions,
    actual_seconds: actualSeconds,
    paused_at: null,
  }).eq('id', sessionId).select('id')
  if (completeError || !completed || completed.length === 0) {
    return { success: false, error: 'Could not save the session', projectId }
  }

  // Move a freshly-started task into "doing". NOTE: completed_pomodoros is
  // incremented by the DB trigger process_focus_session_completion (migration
  // 0004) when the session flips to 'completed' — do NOT increment it here or it
  // double-counts.
  if (session.task_id && task && (task.status === 'backlog' || task.status === 'today')) {
    await supabase.from('tasks').update({ status: 'doing' }).eq('id', session.task_id)
  }

  await supabase.from('task_activity').insert({
    task_id: session.task_id,
    user_id: session.user_id,
    workspace_id: session.workspace_id,
    project_id: projectId,
    type: 'focus_session_completed',
    body: `Completed a focus session. ${progressNote ? 'Note: ' + progressNote : ''}`
  })

  if (projectId) revalidatePath(`/dashboard/projects/${projectId}`)
  revalidatePath('/dashboard')
  return { success: true, projectId }
}

export async function completeFocusSession(sessionId: string, progressNote: string, isMeaningful: boolean, distractions: number, actualSecondsHint?: number | null) {
  const result = await completeFocusSessionCore(sessionId, progressNote, isMeaningful, distractions, actualSecondsHint)
  if (!result.success) return { error: result.error }
  return redirect(result.projectId ? `/dashboard/projects/${result.projectId}` : '/dashboard')
}

export async function markSessionAbandoned(sessionId: string) {
  const supabase = await createClient()

  const { data: session } = await supabase.from('focus_sessions').select('*, tasks(project_id)').eq('id', sessionId).single()

  if (session) {
    await supabase.from('focus_sessions').update({
      status: 'abandoned',
      ended_at: new Date().toISOString()
    }).eq('id', sessionId)

    const projectId = (session.tasks as any)?.project_id || session.project_id

    await supabase.from('task_activity').insert({
      task_id: session.task_id,
      user_id: session.user_id,
      workspace_id: session.workspace_id,
      project_id: projectId,
      type: 'focus_session_abandoned',
      body: 'Focus session was abandoned'
    })

    if (projectId) {
      revalidatePath(`/dashboard/projects/${projectId}`)
      return redirect(`/dashboard/projects/${projectId}`)
    }
  }
  revalidatePath('/dashboard')
  return redirect('/dashboard')
}

function normalizeInstantSession(session: any) {
  return {
    ...session,
    task_title: 'Instant Focus',
    project_id: null,
    project_name: 'No Project',
    distractions_count: session?.distractions_count || 0,
  }
}

export async function createInstantFocusSession(durationMinutes: number = 25) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: { message: 'Not authenticated.' } };

  // Resolve the workspace the session belongs to. This must be the ACTIVE
  // workspace (the one the switcher shows), not an arbitrary `workspaces`
  // row: the RLS insert check is is_workspace_editor(workspace_id), so an
  // unordered limit(1) could land on a workspace where the user is a viewer
  // (insert rejected) or simply file the session under the wrong workspace.
  const { data: memberships } = await supabase
    .from('workspace_members')
    .select('workspace_id, role, created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true })

  if (!memberships || memberships.length === 0) {
    return { success: false, error: { message: 'No workspace found. Please create a workspace first.' } };
  }

  // File the instant session against the SAME workspace the rest of the UI is
  // showing (shared resolver), not an arbitrary editor workspace — otherwise an
  // instant session could silently belong to a different workspace than the one
  // on screen. Viewers of the active workspace still can't start one.
  const cookieWorkspaceId = await getActiveWorkspaceId()
  const workspaceId = pickActiveWorkspaceId(
    cookieWorkspaceId,
    memberships.map((m) => m.workspace_id),
  )

  const activeRole = memberships.find((m) => m.workspace_id === workspaceId)?.role
  if (!activeRole || activeRole === 'viewer') {
    return { success: false, error: { message: 'Viewers cannot start focus sessions in this workspace.' } };
  }

  // Already running? Return it instead of erroring — the caller just wants an
  // active session on screen, and a partial-unique index makes a second insert
  // fail anyway.
  const { data: activeSession } = await supabase
    .from('focus_sessions')
    .select('*')
    .eq('user_id', user.id)
    .eq('status', 'active')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (activeSession) {
    // Do NOT force instant labels here — the running session may be a task
    // Pomodoro. The client refreshes and re-reads it via getActiveFocusSession
    // (which labels task sessions correctly), so return the raw row rather than
    // mislabeling a task session as "Instant Focus / No Project".
    return { success: true, alreadyActive: true, data: activeSession };
  }

  const { data: newSession, error: insertError } = await supabase.from('focus_sessions').insert({
    user_id: user.id,
    workspace_id: workspaceId,
    status: 'active',
    duration_minutes: durationMinutes,
    // task_id and project_id can be null for instant sessions
  }).select('*').single();

  if (insertError) {
    console.error('Error creating instant focus session:', insertError);
    return {
      success: false,
      error: {
        message: insertError.code === '42501'
          ? 'You do not have permission to start a focus session in this workspace.'
          : `Failed to create instant focus session: ${insertError.message}`,
        details: insertError.message,
      },
    };
  }

  // 'layout' — the focus tube lives in the dashboard LAYOUT (fed by
  // getActiveFocusSession), so a page-only revalidate never surfaces it.
  revalidatePath('/dashboard', 'layout');

  // Return the full session object needed by FocusTubeProvider
  return { success: true, alreadyActive: false, data: normalizeInstantSession(newSession) };
}

export async function scheduleFocusSession(startTime: string, durationMinutes: number = 25, taskId?: string, projectId?: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Not authenticated' }

  const insertData: any = {
    user_id: user.id,
    start_time: startTime,
    duration_minutes: durationMinutes,
    status: 'pending'
  }

  if (taskId) {
    const { data: taskData } = await supabase
      .from('tasks')
      .select('workspace_id, project_id')
      .eq('id', taskId)
      .single()
      
    if (taskData) {
      insertData.task_id = taskId
      insertData.workspace_id = taskData.workspace_id
      insertData.project_id = taskData.project_id || projectId
    }
  }

  // A schedule with no workspace auto-starts a session with workspace_id NULL,
  // which the focus_sessions SELECT policy hides from its own owner while the
  // partial unique index still counts it as active. Always resolve one.
  if (!insertData.workspace_id) {
    insertData.workspace_id = await resolveActiveWorkspaceId()
  }

  if (!insertData.workspace_id) {
    return { success: false, error: 'No workspace found. Create or join a workspace first.' }
  }

  const { error } = await supabase.from('focus_schedules').insert(insertData)

  if (error) {
    console.error('Error scheduling focus session:', error)
    return { success: false, error: 'Failed to schedule session' }
  }

  if (projectId) {
    revalidatePath(`/dashboard/projects/${projectId}`)
  }
  revalidatePath('/dashboard', 'layout')

  return { success: true }
}
