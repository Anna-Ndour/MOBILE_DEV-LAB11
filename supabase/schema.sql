-- =============================================================================
-- DAUST Messenger — Supabase PostgreSQL Schema & Realtime Setup
-- Owned by: Member 1 (Backend & Realtime Lead)
-- =============================================================================
-- Run this script in the Supabase Dashboard -> SQL Editor.
-- =============================================================================

-- 1. USERS TABLE
-- Stores DAUST Messenger user profiles and optional Expo push tokens.
create table if not exists public.users (
  id text primary key,
  name text not null,
  program text,
  avatar_url text,
  -- TODO(Member 3): Populate this column with the device's Expo Push Token
  -- using `updateUserPushToken(userId, token)` from `src/services/database.ts`.
  push_token text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. CONVERSATIONS TABLE
-- Represents a direct or group conversation between users.
create table if not exists public.conversations (
  id text primary key default gen_random_uuid()::text,
  title text,
  participant_ids text[] not null default '{}',
  last_message_text text,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_conversations_participants
  on public.conversations using gin (participant_ids);

-- 3. MESSAGES TABLE
-- Supports all existing DAUST Messenger message kinds: text, photo, location.
create table if not exists public.messages (
  id text primary key default gen_random_uuid()::text,
  conversation_id text not null references public.conversations(id) on delete cascade,
  sender_id text not null references public.users(id) on delete cascade,
  kind text not null default 'text' check (kind in ('text', 'photo', 'location')),
  text text,
  uri text,
  latitude double precision,
  longitude double precision,
  approximate boolean,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation_created_at
  on public.messages (conversation_id, created_at asc);

-- 4. ENABLE SUPABASE REALTIME (postgres_changes)
-- Allows clients to subscribe to new messages and conversation updates.
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'conversations'
  ) then
    alter publication supabase_realtime add table public.conversations;
  end if;
end
$$;

-- 5. ROW LEVEL SECURITY (RLS)
-- Enabled with permissive development policies for team integration & QA.
-- Tighten these policies once authentication is enforced in production.
alter table public.users enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;

drop policy if exists "Allow public read users" on public.users;
create policy "Allow public read users"
  on public.users for select using (true);

drop policy if exists "Allow public upsert users" on public.users;
create policy "Allow public upsert users"
  on public.users for insert with check (true);

drop policy if exists "Allow public update users" on public.users;
create policy "Allow public update users"
  on public.users for update using (true);

drop policy if exists "Allow public read conversations" on public.conversations;
create policy "Allow public read conversations"
  on public.conversations for select using (true);

drop policy if exists "Allow public insert conversations" on public.conversations;
create policy "Allow public insert conversations"
  on public.conversations for insert with check (true);

drop policy if exists "Allow public update conversations" on public.conversations;
create policy "Allow public update conversations"
  on public.conversations for update using (true);

drop policy if exists "Allow public read messages" on public.messages;
create policy "Allow public read messages"
  on public.messages for select using (true);

drop policy if exists "Allow public insert messages" on public.messages;
create policy "Allow public insert messages"
  on public.messages for insert with check (true);

-- 6. OPTIONAL SEED DATA (Matches src/data/contacts.ts for immediate QA testing)
insert into public.users (id, name, program, avatar_url)
values
  ('me', 'DAUST Student', 'Computer Science', 'https://i.pravatar.cc/100?u=me'),
  ('c1', 'Awa Diop', 'Computer Science', 'https://i.pravatar.cc/100?u=c1'),
  ('c2', 'Mamadou Sy', 'Electrical Engineering', 'https://i.pravatar.cc/100?u=c2'),
  ('c3', 'Fatou Ndiaye', 'Computer Science', 'https://i.pravatar.cc/100?u=c3'),
  ('c4', 'Ibrahima Fall', 'Mechanical Engineering', 'https://i.pravatar.cc/100?u=c4'),
  ('c5', 'Aminata Ba', 'Computer Science', 'https://i.pravatar.cc/100?u=c5'),
  ('c6', 'Ousmane Diallo', 'Electrical Engineering', 'https://i.pravatar.cc/100?u=c6'),
  ('c7', 'Khady Sow', 'Computer Science', 'https://i.pravatar.cc/100?u=c7'),
  ('c8', 'Cheikh Gueye', 'Mechanical Engineering', 'https://i.pravatar.cc/100?u=c8')
on conflict (id) do nothing;

insert into public.conversations (id, title, participant_ids)
values
  ('conv-me-c1', 'Awa Diop', array['me', 'c1'])
on conflict (id) do nothing;
