/** Projects, mirroring app/actions/projects.ts. */
import { supabase } from '@/lib/supabase';

import type { Result } from './tasks';

const fail = (error: string): Result<never> => ({ ok: false, error });

export type ProjectDetail = {
  id: string;
  name: string;
  description: string | null;
  created_by: string | null;
  workspace_id: string;
};
export type ProjectSummary = ProjectDetail & { open: number; done: number };

const COLUMNS = 'id, name, description, created_by, workspace_id';

export async function listProjectSummaries(workspaceId: string): Promise<Result<ProjectSummary[]>> {
  const { data, error } = await supabase
    .from('projects')
    .select(`${COLUMNS}, tasks(status)`)
    .eq('workspace_id', workspaceId)
    .order('updated_at', { ascending: false });
  if (error) return fail(error.message);
  return {
    ok: true,
    data: (data ?? []).map(({ tasks, ...project }) => {
      const statuses = (tasks ?? []) as { status: string }[];
      const done = statuses.filter((t) => t.status === 'done').length;
      return { ...(project as ProjectDetail), done, open: statuses.length - done };
    }),
  };
}

export async function getProject(id: string): Promise<Result<ProjectDetail>> {
  const { data, error } = await supabase.from('projects').select(COLUMNS).eq('id', id).maybeSingle();
  if (error) return fail(error.message);
  return data ? { ok: true, data: data as ProjectDetail } : fail('Project not found');
}

export async function saveProject(
  input: { id?: string; workspaceId: string; name: string; description: string },
  userId: string,
): Promise<Result<string>> {
  const name = input.name.trim();
  const description = input.description.trim() || null;
  if (!name) return fail('Name is required');
  if (!input.id) {
    const { data, error } = await supabase
      .from('projects')
      .insert({ workspace_id: input.workspaceId, name, description, created_by: userId })
      .select('id')
      .single();
    return error ? fail(error.message) : { ok: true, data: data.id as string };
  }
  const { data, error } = await supabase.from('projects').update({ name, description }).eq('id', input.id).select('id');
  if (error) return fail(error.message);
  return data?.length
    ? { ok: true, data: input.id }
    : fail('Only workspace admins or the project creator can edit this project');
}

export async function deleteProject(id: string): Promise<Result> {
  const { data, error } = await supabase.from('projects').delete().eq('id', id).select('id');
  if (error) return fail(error.message);
  return data?.length ? { ok: true, data: undefined } : fail('Only workspace admins can delete projects');
}
