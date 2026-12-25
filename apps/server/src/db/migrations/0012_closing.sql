-- News leaves the app by email from now on. What waited until today is old, and everybody has seen it in the app.
update app.delivery set status = 'cancelled' where kind = 'notice' and channel_id is not null and status in ('waiting', 'retry', 'sending');

-- A home whose time is over is gone for everybody at that moment, also when the worker needs a while to erase it.
create or replace function app.my_households() returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.household_id from app.membership m join app.household h on h.id = m.household_id
  where m.person_id = app.person_id() and m.approved_at is not null and m.left_at is null
    and (h.erase_after is null or h.erase_after > now())
$$;

-- Closed at once is a promise that nothing comes back, so the backups learn it within a minute. After 30 days
-- the worker writes it.
create function app.write_closing() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into app.journal (kind, object) values ('erase', jsonb_build_object('type', 'household', 'id', new.id));
  return null;
end $$;
revoke execute on function app.write_closing() from public;
alter function app.write_closing() owner to app_definer;
create trigger journal after update of erase_after on app.household for each row
  when (old.erase_after is null and new.erase_after <= now()) execute function app.write_closing();
