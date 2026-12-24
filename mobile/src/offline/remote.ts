/** The sync engine's view of Supabase. RLS authorises every call, exactly as before. */
import type { PostgrestError } from '@supabase/supabase-js';

import { db } from '@/lib/supabase';

import type { Row } from './replica';
import type { Remote, RemoteError, RemoteResult } from './sync';

const PAGE = 1000;

function classify(error: Pick<PostgrestError, 'code' | 'message'>, status: number): RemoteError {
  // 0: never reached the server. 401: the login needs refreshing first.
  const kind = !status || status === 401 || status === 408 || status === 429 ? 'retry' : status >= 500 ? 'fault' : 'rejected';
  return { kind, code: error.code, message: error.message };
}

type Reply = { data: unknown; error: PostgrestError | null; status: number };

async function one(request: PromiseLike<Reply>): Promise<RemoteResult<Row | null>> {
  const { data, error, status } = await request;
  if (error) return { error: classify(error, status) };
  return { data: ((data as Row[] | null) ?? [])[0] ?? null };
}

export const remote: Remote = {
  async fetchAll({ name, recent }) {
    const rows: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      let query = db.from(name).select('*').order('id');
      if (recent) {
        const since = new Date(Date.now() - recent.days * 24 * 60 * 60 * 1000).toISOString();
        query = query.gte(recent.column, recent.column === 'completed_at' ? since.slice(0, 10) : since);
      }
      const { data, error, status } = await query.range(from, from + PAGE - 1);
      if (error) return { error: classify(error, status) };
      rows.push(...(data as Row[]));
      if (data.length < PAGE) return { data: rows };
    }
  },
  find: (table, match) => one(db.from(table).select('*').match(match).limit(1)),
  insert: (table, values) => one(db.from(table).insert(values).select('*')),
  update: (table, id, values) => one(db.from(table).update(values).eq('id', id).select('*')),
  remove: (table, id) => one(db.from(table).delete().eq('id', id).select('*')),
};
