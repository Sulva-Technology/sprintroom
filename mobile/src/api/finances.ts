/** Finance entries, mirroring app/actions/finances.ts. RLS: admins see all, others see their own. */
import type { EntryType } from '@/core/finances';
import { local, me, newId } from '@/offline';

import { done, fail, mayAdmin, mayEdit, ok, VIEW_ONLY, type Result } from './result';

export type FinanceEntry = {
  id: string;
  type: EntryType;
  amount: number;
  description: string;
  visibility: 'workspace' | 'personal';
  entry_date: string;
  created_by: string | null;
  project_name: string | null;
};
type EntryRow = Omit<FinanceEntry, 'project_name'> & { project_id: string | null; workspace_id: string; created_at: string };

export async function listEntries(workspaceId: string): Promise<Result<FinanceEntry[]>> {
  return ok(
    local()
      .where<EntryRow>('financial_entries', { workspace_id: workspaceId })
      .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || Date.parse(b.created_at) - Date.parse(a.created_at))
      .map((e) => ({
        ...e,
        amount: Number(e.amount),
        project_name: local().get<{ name: string }>('projects', e.project_id)?.name ?? null,
      })),
  );
}

export async function addEntry(input: {
  workspaceId: string;
  type: EntryType;
  amount: number;
  description: string;
  visibility: 'workspace' | 'personal';
  entryDate: string;
  projectId: string | null;
  userId: string;
}): Promise<Result> {
  if (!mayEdit(input.workspaceId)) return fail(VIEW_ONLY);
  const description = input.description.trim();
  local().insert(
    'financial_entries',
    {
      id: newId(),
      workspace_id: input.workspaceId,
      project_id: input.projectId,
      type: input.type,
      amount: input.amount,
      description,
      visibility: input.visibility,
      entry_date: input.entryDate,
      created_by: input.userId,
      created_at: new Date().toISOString(),
    },
    `Finance entry "${description}"`,
  );
  return done;
}

export async function deleteEntry(id: string): Promise<Result> {
  const entry = local().get<EntryRow>('financial_entries', id);
  if (!entry) return fail('Entry not found');
  if (!mayAdmin(entry.workspace_id) && entry.created_by !== me()) return fail('You can only delete your own entries');
  local().remove('financial_entries', id, `Finance entry "${entry.description}"`);
  return done;
}
