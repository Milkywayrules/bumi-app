-- As before, and now a page that still names the person who left counts as old. Without a new version, a form
-- would send that name back and be refused, again and again.
create or replace function app.after_membership() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- One change at a time, or two owners could step down together. Needs READ COMMITTED.
  perform from app.household where id = new.household_id for update;
  -- The worker, which has no person, may leave a home without an owner when it erases an account.
  if app.person_id() is not null and not exists (select from app.membership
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
