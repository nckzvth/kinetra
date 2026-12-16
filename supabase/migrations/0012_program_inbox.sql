-- "Send to my Kinetra app": on iPhone a tapped link opens in Safari, not the installed app.
-- Safari (signed in) drops the program here; the installed app picks it up when it opens.
create table if not exists public.program_inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code text not null check (code ~ '^[A-Za-z0-9_-]+$' and char_length(code) <= 16000),
  created_at timestamptz not null default now()
);
create index if not exists program_inbox_user_idx on public.program_inbox(user_id, created_at desc);
alter table public.program_inbox enable row level security;
drop policy if exists own_rows on public.program_inbox;
create policy own_rows on public.program_inbox for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
