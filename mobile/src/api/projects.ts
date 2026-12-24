/** Projects, mirroring app/actions/projects.ts. */
import { local, me, newId } from '@/offline';

import { done, fail, mayAdmin, mayEdit, newestFirst, ok, VIEW_ONLY, type Result } from './result';

export type ProjectDetail = {
  id: string;
  name: string;
  description: string | null;
  created_by: string | null;
  workspace_id: string;
};
export type ProjectSummary = ProjectDetail & { open: number; done: number };

const NOT_FOUND = 'Project not found';

export async function listProjectSummaries(workspaceId: string): Promise<Result<ProjectSummary[]>> {
  const projects = local().where<ProjectDetail & { updated_at: string }>('projects', { workspace_id: workspaceId });
  return ok(
    newestFirst(projects, 'updated_at').map((p) => {
      const tasks = local().where<{ status: string }>('tasks', { project_id: p.id });
      const finished = tasks.filter((t) => t.status === 'done').length;
      return { ...p, done: finished, open: tasks.length - finished };
    }),
  );
}

export async function getProject(id: string): Promise<Result<ProjectDetail>> {
  const project = local().get<ProjectDetail>('projects', id);
  return project ? ok(project) : fail(NOT_FOUND);
}

export async function saveProject(
  input: { id?: string; workspaceId: string; name: string; description: string },
  userId: string,
): Promise<Result<string>> {
  const name = input.name.trim();
  const description = input.description.trim() || null;
  const label = `Project "${name}"`;
  if (!name) return fail('Name is required');
  if (!input.id) {
    if (!mayEdit(input.workspaceId)) return fail(VIEW_ONLY);
    const id = newId();
    const created_at = new Date().toISOString();
    local().insert('projects', { id, workspace_id: input.workspaceId, name, description, created_by: userId, created_at }, label);
    return ok(id);
  }
  const project = local().get<ProjectDetail>('projects', input.id);
  if (!project) return fail(NOT_FOUND);
  if (!mayAdmin(project.workspace_id) && project.created_by !== me()) {
    return fail('Only workspace admins or the project creator can edit this project');
  }
  local().update('projects', project.id, { name, description }, label);
  return ok(project.id);
}

export async function deleteProject(id: string): Promise<Result> {
  const project = local().get<ProjectDetail>('projects', id);
  if (!project) return fail(NOT_FOUND);
  if (!mayAdmin(project.workspace_id)) return fail('Only workspace admins can delete projects');
  local().remove('projects', id, `Project "${project.name}"`);
  return done;
}
