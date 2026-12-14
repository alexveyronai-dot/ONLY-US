-- ONLY US: run this entire file in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.spaces (
  id uuid primary key default gen_random_uuid(),
  invite_code text not null unique,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.space_members (
  space_id uuid not null references public.spaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (space_id, user_id),
  unique (user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  attachment_path text,
  attachment_type text check (attachment_type is null or attachment_type in ('image','video','audio')),
  attachment_name text,
  attachment_size bigint,
  created_at timestamptz not null default now(),
  check (char_length(content) <= 2000 and (char_length(content) >= 1 or attachment_path is not null))
);

create table if not exists public.moments (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  note text not null default '' check (char_length(note) <= 1000),
  attachment_path text,
  attachment_name text,
  created_at timestamptz not null default now()
);

alter table public.moments add column if not exists attachment_path text, add column if not exists attachment_name text;

alter table public.messages
  add column if not exists attachment_path text,
  add column if not exists attachment_type text,
  add column if not exists attachment_name text,
  add column if not exists attachment_size bigint;
alter table public.messages drop constraint if exists messages_content_check;
alter table public.messages add constraint messages_content_check
  check (char_length(content) <= 2000 and (char_length(content) >= 1 or attachment_path is not null));
alter table public.messages drop constraint if exists messages_attachment_type_check;
alter table public.messages add constraint messages_attachment_type_check
  check (attachment_type is null or attachment_type in ('image','video','audio'));

create table if not exists public.space_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  space_id uuid not null references public.spaces(id) on delete cascade,
  display_name text not null default 'Я' check (char_length(display_name) between 1 and 40),
  status text not null default '' check (char_length(status) <= 80),
  updated_at timestamptz not null default now(),
  unique (space_id, user_id)
);

create index if not exists messages_space_created_idx on public.messages(space_id, created_at);
create index if not exists moments_space_created_idx on public.moments(space_id, created_at desc);
create index if not exists space_profiles_space_idx on public.space_profiles(space_id);

alter table public.spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.messages enable row level security;
alter table public.moments enable row level security;
alter table public.space_profiles enable row level security;

drop policy if exists "Members can read their spaces" on public.spaces;
create policy "Members can read their spaces" on public.spaces for select to authenticated
using (exists (select 1 from public.space_members m where m.space_id = id and m.user_id = (select auth.uid())));

-- Allow each participant to see both membership rows in their own space.
-- The SECURITY DEFINER helper avoids recursive RLS evaluation on space_members.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.is_space_member(p_space_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $
  select exists (
    select 1
    from public.space_members sm
    where sm.space_id = p_space_id
      and sm.user_id = (select auth.uid())
  );
$;
revoke all on function private.is_space_member(uuid) from public, anon, authenticated;
grant execute on function private.is_space_member(uuid) to authenticated;

drop policy if exists "Users can read own memberships" on public.space_members;
drop policy if exists "Members can read memberships in their space" on public.space_members;
create policy "Members can read memberships in their space" on public.space_members
for select to authenticated
using (private.is_space_member(space_id));

drop policy if exists "Members can read messages" on public.messages;
create policy "Members can read messages" on public.messages for select to authenticated
using (exists (select 1 from public.space_members m where m.space_id = messages.space_id and m.user_id = (select auth.uid())));

drop policy if exists "Members can send messages as themselves" on public.messages;
create policy "Members can send messages as themselves" on public.messages for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.space_members m where m.space_id = messages.space_id and m.user_id = (select auth.uid()))
  and (attachment_path is null or (
    split_part(attachment_path,'/',1) = space_id::text
    and split_part(attachment_path,'/',2) = (select auth.uid())::text
    and attachment_type in ('image','video','audio')
  ))
);

drop policy if exists "Members can read moments" on public.moments;
create policy "Members can read moments" on public.moments for select to authenticated
using (exists (select 1 from public.space_members m where m.space_id = moments.space_id and m.user_id = (select auth.uid())));

drop policy if exists "Members can create moments as themselves" on public.moments;
create policy "Members can create moments as themselves" on public.moments for insert to authenticated
with check (user_id = (select auth.uid()) and exists (select 1 from public.space_members m where m.space_id = moments.space_id and m.user_id = (select auth.uid()))
  and (attachment_path is null or (split_part(attachment_path,'/',1)=space_id::text and split_part(attachment_path,'/',2)=(select auth.uid())::text)));

drop policy if exists "Members can read profiles in their space" on public.space_profiles;
create policy "Members can read profiles in their space" on public.space_profiles for select to authenticated
using (exists (select 1 from public.space_members m where m.space_id = space_profiles.space_id and m.user_id = (select auth.uid())));

drop policy if exists "Users can create their own profile in their space" on public.space_profiles;
create policy "Users can create their own profile in their space" on public.space_profiles for insert to authenticated
with check (user_id = (select auth.uid()) and exists (select 1 from public.space_members m where m.space_id = space_profiles.space_id and m.user_id = (select auth.uid())));

drop policy if exists "Users can update their own profile" on public.space_profiles;
create policy "Users can update their own profile" on public.space_profiles for update to authenticated
using (user_id = (select auth.uid()) and exists (select 1 from public.space_members m where m.space_id = space_profiles.space_id and m.user_id = (select auth.uid())))
with check (user_id = (select auth.uid()) and exists (select 1 from public.space_members m where m.space_id = space_profiles.space_id and m.user_id = (select auth.uid())));

-- Privileged implementation functions live in a non-exposed schema.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.create_our_space()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_space_id uuid;
  new_code text;
begin
  if auth.uid() is null then raise exception 'Нужно войти в аккаунт'; end if;
  if exists (select 1 from public.space_members where user_id = auth.uid()) then
    raise exception 'У тебя уже есть пространство';
  end if;
  new_code := pg_catalog.upper(pg_catalog.substr(pg_catalog.encode(extensions.gen_random_bytes(8), 'hex'), 1, 10));
  insert into public.spaces(invite_code, created_by) values (new_code, auth.uid()) returning id into new_space_id;
  insert into public.space_members(space_id, user_id) values (new_space_id, auth.uid());
  return new_space_id;
end;
$$;

create or replace function private.join_our_space(p_invite_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_space_id uuid;
  member_count integer;
begin
  if auth.uid() is null then raise exception 'Нужно войти в аккаунт'; end if;
  if exists (select 1 from public.space_members where user_id = auth.uid()) then
    raise exception 'Этот аккаунт уже состоит в пространстве';
  end if;
  select id into target_space_id from public.spaces
  where invite_code = pg_catalog.upper(pg_catalog.trim(p_invite_code)) for update;
  if target_space_id is null then raise exception 'Код приглашения не найден'; end if;
  select count(*) into member_count from public.space_members where space_id = target_space_id;
  if member_count >= 2 then raise exception 'В этом пространстве уже два участника'; end if;
  insert into public.space_members(space_id, user_id) values (target_space_id, auth.uid());
  return target_space_id;
end;
$$;

revoke all on function private.create_our_space() from public, anon, authenticated;
revoke all on function private.join_our_space(text) from public, anon, authenticated;
grant execute on function private.create_our_space() to authenticated;
grant execute on function private.join_our_space(text) to authenticated;

-- Public RPC entry points are SECURITY INVOKER wrappers only.
create or replace function public.create_our_space()
returns uuid
language sql
security invoker
set search_path = ''
as $$ select private.create_our_space(); $$;

create or replace function public.join_our_space(p_invite_code text)
returns uuid
language sql
security invoker
set search_path = ''
as $$ select private.join_our_space(p_invite_code); $$;

revoke all on function public.create_our_space() from public, anon;
revoke all on function public.join_our_space(text) from public, anon;
grant execute on function public.create_our_space() to authenticated;
grant execute on function public.join_our_space(text) to authenticated;

do $
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end;
$;
revoke all on function public.create_our_space() from public;
revoke all on function public.join_our_space(text) from public;
grant execute on function public.create_our_space() to authenticated;
grant execute on function public.join_our_space(text) to authenticated;

do $
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='space_members') then
    alter publication supabase_realtime add table public.space_members;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='moments') then
    alter publication supabase_realtime add table public.moments;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='space_profiles') then
    alter publication supabase_realtime add table public.space_profiles;
  end if;
end;
$;


insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('only-us-media','only-us-media',false,52428800,array[
  'image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm',
  'audio/mpeg','audio/ogg','audio/webm','audio/mp4','audio/wav','audio/x-wav','audio/aac'
])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "Members can read media in their space" on storage.objects;
create policy "Members can read media in their space" on storage.objects for select to authenticated
using (bucket_id='only-us-media' and exists (
  select 1 from public.space_members m
  where m.space_id::text=(storage.foldername(name))[1] and m.user_id=(select auth.uid())
));

drop policy if exists "Members can upload their own media" on storage.objects;
create policy "Members can upload their own media" on storage.objects for insert to authenticated
with check (bucket_id='only-us-media'
  and (storage.foldername(name))[2]=(select auth.uid())::text
  and exists (select 1 from public.space_members m
    where m.space_id::text=(storage.foldername(name))[1] and m.user_id=(select auth.uid()))
);

drop policy if exists "Users can delete their own media" on storage.objects;
create policy "Users can delete their own media" on storage.objects for delete to authenticated
using (bucket_id='only-us-media'
  and (storage.foldername(name))[2]=(select auth.uid())::text
  and exists (select 1 from public.space_members m
    where m.space_id::text=(storage.foldername(name))[1] and m.user_id=(select auth.uid()))
);

-- Explicit Data API grants for signed-in users.
grant select on public.spaces to authenticated;
grant select on public.space_members to authenticated;
grant select, insert on public.messages to authenticated;
grant select, insert on public.moments to authenticated;
grant select, insert, update on public.space_profiles to authenticated;

 
-- Reactions on chat messages
create table if not exists public.message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  space_id uuid not null references public.spaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (emoji in ('❤️','😂','🥺','🔥')),
  created_at timestamptz not null default now(),
  unique (message_id,user_id,emoji)
);
create index if not exists message_reactions_message_idx on public.message_reactions(message_id);
alter table public.message_reactions enable row level security;
drop policy if exists "Members can read reactions in their space" on public.message_reactions;
create policy "Members can read reactions in their space" on public.message_reactions for select to authenticated
using (exists(select 1 from public.space_members m where m.space_id=message_reactions.space_id and m.user_id=(select auth.uid())));
drop policy if exists "Members can add their own reactions" on public.message_reactions;
create policy "Members can add their own reactions" on public.message_reactions for insert to authenticated
with check (
 user_id=(select auth.uid())
 and exists(select 1 from public.space_members m where m.space_id=message_reactions.space_id and m.user_id=(select auth.uid()))
 and exists(select 1 from public.messages msg where msg.id=message_reactions.message_id and msg.space_id=message_reactions.space_id)
);
drop policy if exists "Users can remove their own reactions" on public.message_reactions;
create policy "Users can remove their own reactions" on public.message_reactions for delete to authenticated
using (user_id=(select auth.uid()));
grant select,insert,delete on public.message_reactions to authenticated;
do $$
begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='message_reactions') then
  alter publication supabase_realtime add table public.message_reactions;
 end if;
end;
$$;



-- One-to-one WebRTC signaling. SDP and ICE are visible only to members of the same space.
create table if not exists public.call_signals (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  event text not null check (event in ('call-offer','call-answer','call-ice','call-reject','call-hangup')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (octet_length(payload::text) <= 100000)
);
alter table public.call_signals enable row level security;
grant select,insert,delete on public.call_signals to authenticated;
drop policy if exists "Space members can read call signals" on public.call_signals;
drop policy if exists "Space members can send own call signals" on public.call_signals;
drop policy if exists "Space members can clear call signals" on public.call_signals;
create policy "Space members can read call signals" on public.call_signals
for select to authenticated using (exists (
  select 1 from public.space_members sm
  where sm.space_id=call_signals.space_id and sm.user_id=(select auth.uid())
));
create policy "Space members can send own call signals" on public.call_signals
for insert to authenticated with check (
  sender_id=(select auth.uid()) and exists (
    select 1 from public.space_members sm
    where sm.space_id=call_signals.space_id and sm.user_id=(select auth.uid())
  )
);
create policy "Space members can clear call signals" on public.call_signals
for delete to authenticated using (exists (
  select 1 from public.space_members sm
  where sm.space_id=call_signals.space_id and sm.user_id=(select auth.uid())
));
do $$
begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='call_signals') then
    alter publication supabase_realtime add table public.call_signals;
  end if;
end $$;
