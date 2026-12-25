-- News leaves the app by email from now on. What waited until today is old, and everybody has seen it in the app.
update app.delivery set status = 'cancelled' where kind = 'notice' and channel_id is not null and status in ('waiting', 'retry', 'sending');

-- A home whose time is over is gone for everybody at that moment, also when the worker needs a while to erase it.
create or replace function app.my_households() returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.household_id from app.membership m join app.household h on h.id = m.household_id
  where m.person_id = app.person_id() and m.approved_at is not null and m.left_at is null
    and (h.erase_after is null or h.erase_after > now())
$$;
-- For whoever changes a row that the walls show them anyway, such as their own membership.
create function app.is_over(home uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select from app.household where id = home and erase_after <= now())
$$;
alter function app.is_over(uuid) owner to app_definer;
revoke execute on function app.is_over(uuid) from public;
grant execute on function app.is_over(uuid) to app_web;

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

-- As before, and an email that was cancelled leaves after all when the news is true again on the same day, such
-- as a home that closed, stayed open and closed once more. The new id is a new key for the email company.
grant update (id, status, attempts) on app.delivery to app_definer;
create or replace function app.notify(who uuid, notice jsonb) returns void language sql security definer set search_path = '' as $$
  insert into app.delivery (person_id, channel_id, kind, slot, notice)
  select who, c.id, 'notice', md5((notify.notice - 'on')::text) || current_date, notify.notice
  from (select null::uuid as id union all select id from app.channel where person_id = who and status = 'on') c
  on conflict (person_id, channel_id, kind, slot) do update set notice = excluded.notice, read_at = null, send_at = now(),
    id = case when app.delivery.channel_id is null then app.delivery.id else excluded.id end, status = 'waiting', attempts = 0
    where app.delivery.channel_id is null or app.delivery.status = 'cancelled'
$$;
