-- What happens to each home when this person erases their account. For the page, before they say yes.
create function app.homes_without_me() returns table (id uuid, name text, ending text) language sql stable security definer set search_path = '' as $$
  select h.id, h.name, case
      when not exists (select from app.membership o where o.household_id = h.id and o.person_id <> m.person_id and o.approved_at is not null and o.left_at is null) then 'erase'
      when m.role = 'owner' and h.deleted_at is null and not exists (select from app.membership o
        where o.household_id = h.id and o.person_id <> m.person_id and o.role = 'owner' and o.left_at is null) then 'needs_owner'
      else 'leave' end
  from app.membership m join app.household h on h.id = m.household_id
  where m.person_id = app.person_id() and h.personal_of is null and h.id in (select app.my_households())
  order by m.joined_at, h.id
$$;

-- As before, and now a home that would be left empty ends with the account, the private space ends at once, and
-- the backups learn all of it within a minute.
create or replace function app.erase_me() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.person_id();
begin
  if me is null or app.connection_id() is not null then raise exception 'only a signed-in person' using errcode = '42501'; end if;
  update app.person_setting set erase_requested_at = now() where person_id = me and erase_requested_at is null;
  if not found then return; end if;
  -- The person first and then the homes, as when somebody is let in or leaves, or both could wait for each other.
  -- Nobody comes in or leaves until this is done.
  perform from app.membership where person_id = me and left_at is null order by household_id for update;
  perform from app.household where id in (select household_id from app.membership where person_id = me and left_at is null) order by id for update;
  update app.household h set deleted_at = coalesce(h.deleted_at, now()), erase_after = case
      -- Somebody who was sent away yesterday has the same 30 days as with every other home that closes.
      when exists (select from app.membership o where o.household_id = h.id and o.person_id <> me and o.was_home_until > now() - interval '30 days')
        then least(h.erase_after, now() + interval '30 days')
      else '-infinity' end
    from app.membership m
    where m.household_id = h.id and m.person_id = me and m.approved_at is not null and m.left_at is null
      and not exists (select from app.membership o where o.household_id = h.id and o.person_id <> me and o.approved_at is not null and o.left_at is null);
  -- Fails with household_needs_owner when others would be left without an owner.
  update app.membership m set left_at = now() from app.household h
    where h.id = m.household_id and h.personal_of is null and m.person_id = me and m.left_at is null;
  update app.ai_connection set revoked_at = now() where person_id = me and revoked_at is null;
  delete from app.telegram_link where person_id = me;  -- first, because a link in use holds this row
  delete from app.channel where person_id = me;
  update app.person set name = null where id = me;
  insert into app.journal (kind, object) values ('erase', jsonb_build_object('type', 'account', 'id', me));
end $$;

grant update (name) on app.person to app_definer;

-- As before, and also when a home that was closing already ends at once.
drop trigger journal on app.household;
create trigger journal after update of erase_after on app.household for each row
  when ((old.erase_after is null or old.erase_after > now()) and new.erase_after <= now()) execute function app.write_closing();

-- As before, and whoever has no settings any more is erased.
create or replace function app.must_be_person() returns uuid language plpgsql stable as $$
begin
  if app.person_id() is null or app.connection_id() is not null
    or not exists (select from app.person_setting where person_id = app.person_id() and erase_requested_at is null) then
    raise exception 'only a signed-in person' using errcode = '42501';
  end if;
  return app.person_id();
end $$;

-- As before, and now only an owner who goes can leave a home without one. When the last owner closed the home and
-- erased their account, the others can still leave it.
create or replace function app.after_membership() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- One change at a time, or two owners could step down together. Needs READ COMMITTED.
  perform from app.household where id = new.household_id for update;
  -- The worker, which has no person, may leave a home without an owner when it erases an account.
  if old.role = 'owner' and app.person_id() is not null and not exists (select from app.membership
      where household_id = new.household_id and role = 'owner' and left_at is null)
    -- Nor does a home that is closing hold back somebody who erases their account.
    and not exists (select from app.household h join app.person_setting s on s.person_id = new.person_id
      where h.id = new.household_id and h.deleted_at is not null and s.erase_requested_at is not null) then
    raise exception 'a household needs an owner' using errcode = '23514', constraint = 'household_needs_owner';
  end if;
  if (new.left_at is not null and old.left_at is null) or (new.role = 'member' and old.role = 'owner') then
    update app.invitation set revoked_at = now()
      where household_id = new.household_id and created_by = new.person_id and accepted_by is null and revoked_at is null;
  end if;
  if new.left_at is not null and old.left_at is null then
    update app.schedule set assignee_id = null, version = version + 1 where household_id = new.household_id and assignee_id = new.person_id;
    update app.schedule set backup_id = null, version = version + 1 where household_id = new.household_id and backup_id = new.person_id;
    update app.occurrence set claimed_by = null, version = version + 1 where household_id = new.household_id and claimed_by = new.person_id and status = 'open';
    update app.household set successor_id = null where id = new.household_id and successor_id = new.person_id;
    update app.ai_connection set revoked_at = now()
      where household_id = new.household_id and person_id = new.person_id and revoked_at is null;
    update app.ownership_claim set status = 'cancelled', decided_at = now()
      where household_id = new.household_id and claimant_id = new.person_id and status = 'waiting';
    insert into app.journal (kind, object) values ('leave', jsonb_build_object('home', new.household_id, 'person', new.person_id));
    if old.approved_at is not null and exists (select from app.person_setting where person_id = new.person_id and erase_requested_at is null) then
      insert into app.export (person_id, household_id, snapshot)
        values (new.person_id, new.household_id, app.household_snapshot(new.household_id));
      if app.person_id() is distinct from new.person_id then
        perform app.notify(new.person_id, jsonb_build_object('code', 'no_longer_in_home', 'home', new.household_id));
      end if;
    end if;
  end if;
  return null;
end $$;

-- As before, and it waits for the last owner who erases their account at the same moment.
create or replace function app.reopen_household(home uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform app.must_be_person();
  perform from app.household where id = home for update;
  update app.household set deleted_at = null, erase_after = null where id = home and app.i_own(home) and erase_after > now();
  if not found then return false; end if;
  -- Only inside the app. An email that says so could be the last one, after the home closes again.
  insert into app.delivery (person_id, kind, slot, notice)
    select m.person_id, 'notice', gen_random_uuid()::text, jsonb_build_object('code', 'home_stays_open', 'home', home) from app.membership m
    where m.household_id = home and m.person_id <> app.person_id() and m.approved_at is not null and m.left_at is null;
  return true;
end $$;

alter function app.homes_without_me() owner to app_definer;
revoke execute on function app.homes_without_me() from public;
grant execute on function app.homes_without_me() to app_web;
