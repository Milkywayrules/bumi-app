-- The copy of a home that somebody downloads. Whoever has left cannot ask for the name of the home any more, so
-- it stands here. It is null for the private space.
alter table app.export add column home_name text, add column bytes bigint check (bytes > 0),
  -- A try counts before it begins, so that one that stops the worker does not come back forever.
  add column attempts int not null default 0, add column try_at timestamptz not null default now();
update app.export e set home_name = coalesce(e.snapshot -> 'household' ->> 'name', (select h.name from app.household h where h.id = e.household_id))
  where e.snapshot -> 'household' ->> 'personal_of' is null
    and not exists (select from app.household h where h.id = e.household_id and h.personal_of is not null);
create function app.name_export() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select case when h.personal_of is null then h.name end into new.home_name from app.household h where h.id = new.household_id;
  new.bytes := null;
  new.attempts := 0;
  new.try_at := now();
  return new;
end $$;
alter function app.name_export() owner to app_definer;
revoke execute on function app.name_export() from public;
create trigger name_export before insert on app.export for each row execute function app.name_export();

-- As before, and now without people who were never let in and without numbers that mean something only to us.
-- When the notes alone are more than one file may hold, it says only that, because putting them together takes
-- long, and nobody may stay at home for that reason.
create or replace function app.household_snapshot(home uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (select coalesce(sum(octet_length(x.note)), 0) from app.entry x join app.thing t on t.id = x.thing_id
      where x.household_id = home and x.deleted_at is null and t.deleted_at is null) > 20 * 1024 * 1024 then
    return jsonb_build_object('too_large', true);
  end if;
  return jsonb_build_object(
    'household', (select to_jsonb(h) - 'version' from app.household h where h.id = home),
    'people', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name)) from app.membership m join app.person p on p.id = m.person_id
      where m.household_id = home and (m.approved_at is not null or m.was_home_until is not null)),
    'things', (select jsonb_agg(to_jsonb(x) - 'client_id' - 'version') from app.thing x where x.household_id = home and x.deleted_at is null),
    'schedules', (select jsonb_agg(to_jsonb(x) - 'client_id' - 'version') from app.schedule x join app.thing t on t.id = x.thing_id
      where x.household_id = home and x.deleted_at is null and t.deleted_at is null),
    'dates', (select jsonb_agg(to_jsonb(x) - 'version') from app.occurrence x join app.schedule s on s.id = x.schedule_id join app.thing t on t.id = s.thing_id
      where x.household_id = home and x.status <> 'replaced' and s.deleted_at is null and t.deleted_at is null),
    'entries', (select jsonb_agg(to_jsonb(x) - 'client_id' - 'version') from app.entry x join app.thing t on t.id = x.thing_id
      where x.household_id = home and x.deleted_at is null and t.deleted_at is null),
    'files', (select jsonb_agg(to_jsonb(x) - 'storage_key') from app.file x left join app.entry e on e.id = x.entry_id left join app.thing t on t.id = coalesce(x.thing_id, e.thing_id)
      where x.household_id = home and x.deleted_at is null and x.status = 'ready' and e.deleted_at is null and t.deleted_at is null));
exception when program_limit_exceeded then return jsonb_build_object('too_large', true);
end $$;
