'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import {
  MAX_VIEWS_PER_PROJECT,
  friendlyViewError,
  sanitizeViewConfig,
  validateViewName,
  type ViewConfig,
} from '@/lib/tasks/saved-views'

/**
 * Saved views. RLS decides who may see, share, change and delete (see the migration); these actions shape input for
 * friendly messages and never take a workspace id or author from the client (the database derives both).
 * A forbidden UPDATE/DELETE matches zero rows rather than erroring, so every write asks for the row back.
 */

export type SavedViewRow = { id: string; name: string; shared: boolean; created_by: string; config: unknown }
type Result<T = object> = ({ success: true } & T) | { success: false; error: { message: string } }
const fail = (message: string): { success: false; error: { message: string } } => ({ success: false, error: { message } })

const uuid = z.string().uuid()

function revalidate(projectId: string) {
  revalidatePath(`/dashboard/projects/${projectId}`)
}

export async function createSavedView(projectId: string, name: string, config: ViewConfig, shared = false): Promise<Result<{ view: SavedViewRow }>> {
  if (!uuid.safeParse(projectId).success) return fail('Invalid input')

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('You are signed out')

  // Only my own views count toward name clashes and the cap (other people's private views are invisible to me anyway).
  const { data: existing, error: listError } = await supabase.from('saved_views').select('id, name').eq('project_id', projectId).eq('created_by', user.id)
  if (listError) return fail(friendlyViewError(listError))
  if ((existing ?? []).length >= MAX_VIEWS_PER_PROJECT) return fail(`You can keep up to ${MAX_VIEWS_PER_PROJECT} views per project`)

  const checked = validateViewName(name, existing ?? [])
  if (!checked.ok) return fail(checked.error)

  const { data, error } = await supabase
    .from('saved_views')
    .insert({ project_id: projectId, name: checked.name, config: sanitizeViewConfig(config), shared })
    .select('id, name, shared, created_by, config')
    .single()
  if (error || !data) return fail(friendlyViewError(error))
  revalidate(projectId)
  return { success: true, view: data as SavedViewRow }
}

/** Change the stored layout/filters, the name, or the sharing of a view. */
export async function updateSavedView(
  projectId: string,
  viewId: string,
  patch: { config?: ViewConfig; name?: string; shared?: boolean }
): Promise<Result<{ view: SavedViewRow }>> {
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(viewId).success) return fail('Invalid input')

  const supabase = await createClient()
  const update: Record<string, unknown> = {}

  if (patch.config !== undefined) update.config = sanitizeViewConfig(patch.config)
  if (patch.shared !== undefined) update.shared = patch.shared
  if (patch.name !== undefined) {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return fail('You are signed out')
    const { data: mine } = await supabase.from('saved_views').select('id, name').eq('project_id', projectId).eq('created_by', user.id)
    const checked = validateViewName(patch.name, mine ?? [], viewId)
    if (!checked.ok) return fail(checked.error)
    update.name = checked.name
  }
  if (Object.keys(update).length === 0) return fail('Nothing to change')

  const { data, error } = await supabase
    .from('saved_views')
    .update(update)
    .eq('id', viewId)
    .eq('project_id', projectId)
    .select('id, name, shared, created_by, config')
  if (error) return fail(friendlyViewError(error))
  if (!data || data.length === 0) return fail('Only the person who made this view or an admin can change it')
  revalidate(projectId)
  return { success: true, view: data[0] as SavedViewRow }
}

export async function deleteSavedView(projectId: string, viewId: string): Promise<Result> {
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(viewId).success) return fail('Invalid input')
  const supabase = await createClient()
  const { data, error } = await supabase.from('saved_views').delete().eq('id', viewId).eq('project_id', projectId).select('id')
  if (error) return fail(friendlyViewError(error, 'Could not delete the view'))
  if (!data || data.length === 0) return fail('Only the person who made this view or an admin can delete it')
  revalidate(projectId)
  return { success: true }
}
