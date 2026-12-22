-- LC & FIC Shift System: one-time Supabase setup.
-- Paste all of this into Supabase › SQL Editor › New query, change the admin email on the marked line, and press Run.

create extension if not exists pgcrypto;

-- every record the app writes, at "coll/id"
create table if not exists public.docs (
  coll text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (coll, id)
);
create index if not exists docs_month on public.docs ((data->>'month'));
create index if not exists docs_date on public.docs ((data->>'date'));
create index if not exists docs_kind on public.docs ((data->>'kind'));

-- who may create accounts and set passwords for others
create table if not exists public.app_admins (email text primary key);
insert into public.app_admins (email) values ('CHANGE-ME-admin@example.com')   -- <== the email of the admin account you create in Authentication › Users
on conflict do nothing;

alter table public.docs enable row level security;
grant select, insert, update, delete on public.docs to authenticated;
revoke all on public.docs from anon;
alter table public.app_admins enable row level security;

-- signed-in accounts only; nobody outside can read or write
drop policy if exists docs_read on public.docs;
drop policy if exists docs_write on public.docs;
drop policy if exists docs_update on public.docs;
drop policy if exists docs_delete on public.docs;
create policy docs_read on public.docs for select to authenticated using (true);
create policy docs_write on public.docs for insert to authenticated with check (true);
create policy docs_update on public.docs for update to authenticated using (true) with check (true);
create policy docs_delete on public.docs for delete to authenticated using (true);

-- live updates
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- admin creates an account or sets a new temporary password (account = PRN@saudiags.com)
create or replace function public.admin_set_password(p_email text, p_pw text)
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
declare uid uuid;
begin
  if not exists (select 1 from public.app_admins where lower(email) = lower(auth.jwt()->>'email')) then
    raise exception 'Only the admin can set passwords';
  end if;
  if length(p_pw) < 8 then raise exception 'Password too short'; end if;
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then
    uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', lower(p_email), crypt(p_pw, gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', lower(p_email), 'email_verified', true), 'email', now(), now(), now());
  else
    update auth.users set encrypted_password = crypt(p_pw, gen_salt('bf')), updated_at = now() where id = uid;
  end if;
end $$;
revoke all on function public.admin_set_password(text, text) from public, anon;
grant execute on function public.admin_set_password(text, text) to authenticated;

-- "Forgot your password?" before sign-in: only adds a request, cannot read anything
create or replace function public.ask_password_reset(p_user text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user !~ '^[0-9]{8}$' then raise exception 'Use your PRN@saudiags.com username'; end if;
  insert into public.docs (coll, id, data) values ('pwreq', p_user,
    jsonb_build_object('kind', 'pwreq', 'user', p_user, 'note', left(coalesce(p_note, ''), 300), 'status', 'Open', 'at', to_char(now() at time zone 'Asia/Riyadh', 'DD/MM/YYYY HH24:MI')))
  on conflict (coll, id) do update set data = excluded.data, updated_at = now();
end $$;
grant execute on function public.ask_password_reset(text, text) to anon, authenticated;

-- Scanned documents (run once when the scanner is used on this site): private bucket, signed-in users only, JPEG up to 600 KB
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('scans', 'scans', false, 614400, array['image/jpeg']) on conflict (id) do nothing;
create policy "scans read" on storage.objects for select to authenticated using (bucket_id = 'scans');
create policy "scans add" on storage.objects for insert to authenticated with check (bucket_id = 'scans');
create policy "scans delete" on storage.objects for delete to authenticated using (bucket_id = 'scans');
