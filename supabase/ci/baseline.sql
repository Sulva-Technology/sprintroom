-- KNOWN GAP in the migration history (see docs/fresh-database.md).
-- Objects the live database had BEFORE the migration folder existed. Nothing in supabase/migrations creates them,
-- yet 0004/0006 (policies on workspace_invites), 0004 (profiles) and 20260505072722 (task_status) need them.
create table if not exists public.profiles (
  id uuid references auth.users on delete cascade primary key,
  email text, full_name text, avatar_url text, updated_at timestamptz,
  created_at timestamptz default timezone('utc'::text, now()) not null
);
create type public.task_status as enum ('backlog','today','doing','blocked','review','done');
create table if not exists public.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete cascade not null,
  email text not null,
  inviter_id uuid references auth.users(id) on delete cascade not null,
  role text default 'member' not null,
  status text default 'pending' not null,
  created_at timestamptz default now() not null,
  unique(workspace_id, email)
);
-- Old helper versions 0004's policies call and 0006 drops + recreates.
create function public.is_workspace_member(uuid) returns boolean language sql stable security definer as
 $$ select exists (select 1 from public.workspace_members where workspace_id = $1 and user_id = auth.uid()) $$;
create function public.is_workspace_admin(uuid) returns boolean language sql stable security definer as
 $$ select exists (select 1 from public.workspace_members where workspace_id = $1 and user_id = auth.uid() and role in ('admin','owner')) $$;
create function public.is_workspace_owner(uuid) returns boolean language sql stable security definer as
 $$ select exists (select 1 from public.workspace_members where workspace_id = $1 and user_id = auth.uid() and role = 'owner') $$;
