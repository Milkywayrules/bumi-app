-- What people need to come into a home together.

-- What somebody with an invitation learns before they say yes. The same conditions as accept_invitation,
-- and whoever used it can open the link again, to see whether they are in.
create function app.invitation_home(hash bytea) returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select h.id, h.name from app.invitation i join app.household h on h.id = i.household_id
  where app.person_id() is not null and i.token_hash = hash
    and (i.accepted_by is null or i.accepted_by = app.person_id() and exists (select from app.membership m
      where m.household_id = h.id and m.person_id = i.accepted_by and m.left_at is null))
    and i.revoked_at is null and i.expires_at > now()
    and h.deleted_at is null and h.personal_of is null
$$;
-- The homes where an owner still has to say yes. Of these a person knows the name and nothing else.
create function app.waiting_homes() returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select h.id, h.name from app.membership m join app.household h on h.id = m.household_id
  where m.person_id = app.person_id() and m.approved_at is null and m.left_at is null and h.deleted_at is null
$$;
-- As before, and now the person hears that the door is open.
create or replace function app.approve_member(home uuid, who uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform app.must_be_person();
  -- The person first and then the home, as when somebody leaves, or the two could wait for each other.
  perform from app.membership where household_id = home and person_id = who for update;
  perform from app.household where id = home and deleted_at is null for update;
  if not found or not app.i_own(home) then raise exception 'not possible' using errcode = '42501'; end if;
  update app.membership set approved_at = now(), joined_at = now()
    where household_id = home and person_id = who and approved_at is null and left_at is null;
  if not found then return false; end if;
  perform app.notify(who, jsonb_build_object('code', 'welcome_home', 'home', home));
  return true;
end $$;
-- Nobody becomes an owner unseen, because no owner can take it back.
create function app.tell_new_owner() returns trigger language plpgsql security definer set search_path = '' as $$
declare other uuid;
begin
  for other in select person_id from app.membership
    where household_id = new.household_id and approved_at is not null and left_at is null and person_id <> app.person_id() loop
    perform app.notify(other, jsonb_build_object('home', new.household_id, 'person', new.person_id,
      'code', case when other = new.person_id then 'you_are_owner' else 'new_owner' end));
  end loop;
  return null;
end $$;
alter function app.tell_new_owner() owner to app_definer;
revoke execute on function app.tell_new_owner() from public;
create trigger new_owner after update of role on app.membership for each row
  when (current_user = 'app_web' and new.role = 'owner' and old.role <> 'owner') execute function app.tell_new_owner();

do $$ declare f regprocedure; begin
  foreach f in array array['app.invitation_home(bytea)', 'app.waiting_homes()']::regprocedure[] loop
    execute format('alter function %s owner to app_definer', f);
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to app_web', f);
  end loop;
end $$;

-- Some steps cannot be taken back by whoever finds an open phone, so they ask for a code again.
alter table auth.session add column fresh_until timestamptz;
