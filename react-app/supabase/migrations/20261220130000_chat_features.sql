-- ONLY-US chat feature expansion. Additive only; existing rows are preserved.
alter table public.messages
  add column if not exists edited_at timestamptz,
  add column if not exists reply_to_id uuid references public.messages(id) on delete set null,
  add column if not exists pinned_at timestamptz,
  add column if not exists pinned_by uuid references auth.users(id) on delete set null,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users(id) on delete set null;

create index if not exists messages_space_created_desc_idx on public.messages(space_id, created_at desc);
create index if not exists messages_reply_to_idx on public.messages(reply_to_id);
create index if not exists messages_pinned_idx on public.messages(space_id, pinned_at desc) where pinned_at is not null;

create table if not exists public.message_hidden_for (
  message_id uuid not null references public.messages(id) on delete cascade,
  space_id uuid not null references public.spaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(message_id,user_id)
);
alter table public.message_hidden_for enable row level security;
create policy "Users manage their own hidden messages" on public.message_hidden_for
  for all to authenticated
  using (user_id=(select auth.uid()) and exists(select 1 from public.space_members m where m.space_id=message_hidden_for.space_id and m.user_id=(select auth.uid())))
  with check (user_id=(select auth.uid()) and exists(select 1 from public.space_members m where m.space_id=message_hidden_for.space_id and m.user_id=(select auth.uid()))
    and exists(select 1 from public.messages msg where msg.id=message_hidden_for.message_id and msg.space_id=message_hidden_for.space_id));

create table if not exists public.message_receipts (
  message_id uuid not null references public.messages(id) on delete cascade,
  space_id uuid not null references public.spaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  delivered_at timestamptz,
  read_at timestamptz,
  primary key(message_id,user_id)
);
alter table public.message_receipts enable row level security;
create policy "Members can read message receipts in their space" on public.message_receipts
  for select to authenticated
  using (exists(select 1 from public.space_members m where m.space_id=message_receipts.space_id and m.user_id=(select auth.uid())));
create policy "Users can create their own message receipts" on public.message_receipts
  for insert to authenticated
  with check (user_id=(select auth.uid()) and exists(select 1 from public.space_members m where m.space_id=message_receipts.space_id and m.user_id=(select auth.uid()))
    and exists(select 1 from public.messages msg where msg.id=message_receipts.message_id and msg.space_id=message_receipts.space_id));
create policy "Users can update their own message receipts" on public.message_receipts
  for update to authenticated
  using (user_id=(select auth.uid()))
  with check (user_id=(select auth.uid()) and exists(select 1 from public.space_members m where m.space_id=message_receipts.space_id and m.user_id=(select auth.uid()))
    and exists(select 1 from public.messages msg where msg.id=message_receipts.message_id and msg.space_id=message_receipts.space_id));

create or replace function private.ensure_reply_same_space()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if new.reply_to_id is not null and not exists(
    select 1 from public.messages parent where parent.id=new.reply_to_id and parent.space_id=new.space_id
  ) then raise exception 'Ответ должен ссылаться на сообщение из этого пространства'; end if;
  return new;
end;
$$;
drop trigger if exists messages_reply_same_space on public.messages;
create trigger messages_reply_same_space before insert or update of reply_to_id,space_id on public.messages
for each row execute function private.ensure_reply_same_space();

create or replace function private.edit_message(p_message_id uuid,p_content text)
returns void language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Требуется авторизация'; end if;
  if char_length(btrim(p_content)) not between 1 and 2000 then raise exception 'Сообщение должно содержать от 1 до 2000 символов'; end if;
  update public.messages set content=p_content,edited_at=now()
  where id=p_message_id and user_id=auth.uid() and deleted_at is null
    and exists(select 1 from public.space_members m where m.space_id=messages.space_id and m.user_id=auth.uid());
  if not found then raise exception 'Сообщение не найдено или редактирование недоступно'; end if;
end;
$$;

create or replace function private.delete_message_for_everyone(p_message_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Требуется авторизация'; end if;
  update public.messages set content='Сообщение удалено',attachment_path=null,attachment_type=null,attachment_name=null,attachment_size=null,
    deleted_at=now(),deleted_by=auth.uid()
  where id=p_message_id and user_id=auth.uid() and deleted_at is null
    and exists(select 1 from public.space_members m where m.space_id=messages.space_id and m.user_id=auth.uid());
  if not found then raise exception 'Удалить это сообщение нельзя'; end if;
end;
$$;

create or replace function private.toggle_pin_message(p_message_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
declare result boolean;
begin
  if auth.uid() is null then raise exception 'Требуется авторизация'; end if;
  update public.messages set pinned_at=case when pinned_at is null then now() else null end,
    pinned_by=case when pinned_at is null then auth.uid() else null end
  where id=p_message_id and deleted_at is null
    and exists(select 1 from public.space_members m where m.space_id=messages.space_id and m.user_id=auth.uid())
  returning pinned_at is not null into result;
  if not found then raise exception 'Сообщение не найдено'; end if;
  return result;
end;
$$;

revoke all on function private.edit_message(uuid,text) from public,anon,authenticated;
revoke all on function private.delete_message_for_everyone(uuid) from public,anon,authenticated;
revoke all on function private.toggle_pin_message(uuid) from public,anon,authenticated;
grant execute on function private.edit_message(uuid,text) to authenticated;
grant execute on function private.delete_message_for_everyone(uuid) to authenticated;
grant execute on function private.toggle_pin_message(uuid) to authenticated;

create or replace function public.edit_message(p_message_id uuid,p_content text)
returns void language sql security invoker set search_path=''
as $$ select private.edit_message(p_message_id,p_content); $$;
create or replace function public.delete_message_for_everyone(p_message_id uuid)
returns void language sql security invoker set search_path=''
as $$ select private.delete_message_for_everyone(p_message_id); $$;
create or replace function public.toggle_pin_message(p_message_id uuid)
returns boolean language sql security invoker set search_path=''
as $$ select private.toggle_pin_message(p_message_id); $$;

revoke all on function public.edit_message(uuid,text) from public,anon;
revoke all on function public.delete_message_for_everyone(uuid) from public,anon;
revoke all on function public.toggle_pin_message(uuid) from public,anon;
grant execute on function public.edit_message(uuid,text) to authenticated;
grant execute on function public.delete_message_for_everyone(uuid) to authenticated;
grant execute on function public.toggle_pin_message(uuid) to authenticated;

do $$
begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='message_hidden_for') then
    alter publication supabase_realtime add table public.message_hidden_for;
  end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='message_receipts') then
    alter publication supabase_realtime add table public.message_receipts;
  end if;
end;
$$;

grant select,insert,update,delete on public.message_hidden_for to authenticated;
grant select,insert,update on public.message_receipts to authenticated;
