/** Finance entries, mirroring app/actions/finances.ts. RLS: admins see all, others see their own. */
import type { EntryType } from '@/core/finances';
import { supabase } from '@/lib/supabase';

import type { Result } from './tasks';

const fail = (error: string): Result<never> => ({ ok: false, error });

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

export async function listEntries(workspaceId: string): Promise<Result<FinanceEntry[]>> {
  const { data, error } = await supabase
    .from('financial_entries')
    .select('id, type, amount, description, visibility, entry_date, created_by, projects(name)')
    .eq('workspace_id', workspaceId)
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) return fail(error.message);
  return {
    ok: true,
    data: (data ?? []).map(({ projects, ...e }) => ({
      ...(e as Omit<FinanceEntry, 'project_name'>),
      amount: Number(e.amount),
      project_name: (projects as unknown as { name: string } | null)?.name ?? null,
    })),
  };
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
  const { error } = await supabase.from('financial_entries').insert({
    workspace_id: input.workspaceId,
    project_id: input.projectId,
    type: input.type,
    amount: input.amount,
    description: input.description.trim(),
    visibility: input.visibility,
    entry_date: input.entryDate,
    created_by: input.userId,
  });
  return error ? fail(error.message) : { ok: true, data: undefined };
}

export async function deleteEntry(id: string): Promise<Result> {
  const { data, error } = await supabase.from('financial_entries').delete().eq('id', id).select('id');
  if (error) return fail(error.message);
  return data?.length ? { ok: true, data: undefined } : fail('You can only delete your own entries');
}
