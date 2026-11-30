create table if not exists public.user_workspace_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  tasks jsonb not null default '[]'::jsonb
    check (jsonb_typeof(tasks) = 'array'),
  session_history jsonb not null default '[]'::jsonb
    check (jsonb_typeof(session_history) = 'array'),
  deleted_task_ids jsonb not null default '[]'::jsonb
    check (jsonb_typeof(deleted_task_ids) = 'array'),
  updated_at timestamptz not null default now()
);

alter table public.user_workspace_data enable row level security;

revoke all on table public.user_workspace_data from anon, authenticated;
grant select, insert, update, delete on table public.user_workspace_data to authenticated;

drop policy if exists "Users manage their own workspace data"
  on public.user_workspace_data;

create policy "Users manage their own workspace data"
  on public.user_workspace_data
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
