-- LC & FIC Shift System: tighter access rules for the Supabase (GitHub Pages) version.
-- Run this AFTER setup.sql, in Supabase › SQL Editor › New query, before real staff use the site.
-- It replaces the "any signed-in account may change anything" rules with role-based rules:
--   * accounts (users) can only be created or changed by the admin; a person may update only their own
--     record and cannot change their own role or switch their account back on;
--   * the change log can be added to by anyone signed in, but only the admin can edit or delete it;
--   * staff accounts can write only their own working records (flight log, receipt, notes, requests,
--     scans, trip files, e-filing, presence); supervisors can write all shift data;
--   * disabled accounts lose access at once.
-- Safe to run more than once.

-- role of the signed-in account: 'admin', 'sup', 'staff' or null (unknown / disabled)
create or replace function public.my_role()
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.app_admins a where lower(a.email) = lower(auth.jwt()->>'email')) then 'admin'
    else (select d.data->>'role' from public.docs d
          where d.coll = 'users'
            and d.id = split_part(lower(auth.jwt()->>'email'), '@', 1)
            and coalesce((d.data->>'active')::boolean, true))
  end
$$;
revoke all on function public.my_role() from public, anon;
grant execute on function public.my_role() to authenticated;

create or replace function public.my_user()
returns text language sql stable as $$
  select case when public.my_role() = 'admin' then 'admin' else split_part(lower(auth.jwt()->>'email'), '@', 1) end
$$;
grant execute on function public.my_user() to authenticated;

-- collections a staff account may write
create or replace function public.staff_coll(c text)
returns boolean language sql immutable as $$
  select c in ('flog', 'ack', 'occ', 'req', 'pwreq', 'scan', 'tripfile', 'efile', 'presence', 'changelog')
$$;

drop policy if exists docs_read on public.docs;
drop policy if exists docs_write on public.docs;
drop policy if exists docs_update on public.docs;
drop policy if exists docs_delete on public.docs;

-- read: any active account; staff cannot read other people's account records, the change log or the training record
create policy docs_read on public.docs for select to authenticated using (
  public.my_role() in ('admin', 'sup')
  or (public.my_role() = 'staff' and (coll not in ('users', 'changelog', 'training') or (coll = 'users' and id = public.my_user())))
);

-- add
create policy docs_write on public.docs for insert to authenticated with check (
  case
    when coll = 'users' then public.my_role() = 'admin'
    when coll = 'changelog' then public.my_role() is not null
    when public.my_role() in ('admin', 'sup') then true
    when public.my_role() = 'staff' then public.staff_coll(coll)
    else false
  end
);

-- change
create policy docs_update on public.docs for update to authenticated
using (
  case
    when coll = 'users' then public.my_role() = 'admin' or id = public.my_user()
    when coll = 'changelog' then public.my_role() = 'admin'
    when public.my_role() in ('admin', 'sup') then true
    when public.my_role() = 'staff' then public.staff_coll(coll)
    else false
  end
)
with check (
  case
    when coll = 'users' then public.my_role() = 'admin'
      or (id = public.my_user() and data->>'role' = public.my_role() and coalesce((data->>'active')::boolean, true))
    when coll = 'changelog' then public.my_role() = 'admin'
    when public.my_role() in ('admin', 'sup') then true
    when public.my_role() = 'staff' then public.staff_coll(coll)
    else false
  end
);

-- delete: admin anything; supervisors shift data (not accounts or the change log); staff only their scans
create policy docs_delete on public.docs for delete to authenticated using (
  case
    when coll in ('users', 'changelog') then public.my_role() = 'admin'
    when public.my_role() in ('admin', 'sup') then true
    when public.my_role() = 'staff' then coll = 'scan'
    else false
  end
);

-- scanned pages: active accounts only; only supervisors and the admin can delete
drop policy if exists "scans read" on storage.objects;
drop policy if exists "scans add" on storage.objects;
drop policy if exists "scans delete" on storage.objects;
create policy "scans read" on storage.objects for select to authenticated using (bucket_id = 'scans' and public.my_role() is not null);
create policy "scans add" on storage.objects for insert to authenticated with check (bucket_id = 'scans' and public.my_role() is not null);
create policy "scans delete" on storage.objects for delete to authenticated using (bucket_id = 'scans' and public.my_role() in ('admin', 'sup'));
