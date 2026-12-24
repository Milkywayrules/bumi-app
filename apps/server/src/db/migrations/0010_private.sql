-- "Hanya saya" gets its page. What was wrong with moving a thing to a shared home before anybody used it:
-- something erased a minute ago stood in the way until the worker came, a photo that never arrived went
-- along, and the same client id in both homes stopped everything.
-- The person of the private space lives in the shared home too, so what says "me" stays.
create or replace function app.share_thing(moving uuid, home uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.must_be_person(); source uuid;
begin
  select t.household_id into source from app.thing t join app.household h on h.id = t.household_id
    where t.id = moving and t.deleted_at is null and h.personal_of = me for update of t;
  if source is null or home = source or home not in (select app.my_open_households()) then
    raise exception 'not possible' using errcode = '42501';
  end if;
  -- Something thrown away at this moment, on another phone, counts too.
  perform from app.schedule s where s.thing_id = moving order by s.id for update;
  perform from app.entry e where e.thing_id = moving order by e.id for update;
  perform from app.file f where f.thing_id = moving
    or f.entry_id in (select e.id from app.entry e where e.thing_id = moving) order by f.id for update;
  -- What was thrown away in private must not appear in front of others.
  if exists (select from app.schedule s where s.thing_id = moving and s.deleted_at > now() - interval '30 days')
    or exists (select from app.entry e where e.thing_id = moving and e.deleted_at > now() - interval '30 days')
    or exists (select from app.file f left join app.entry e on e.id = f.entry_id
      where (f.thing_id = moving or e.thing_id = moving) and f.status = 'ready' and f.deleted_at > now() - interval '30 days') then
    raise exception 'empty the bin first' using errcode = '23514', constraint = 'bin_not_empty';
  end if;
  -- The rest is gone for the person already. The worker erases it, and nothing tells of it from now on.
  update app.file f set deleted_at = '-infinity' where (f.deleted_at is not null or f.status = 'waiting') and f.deleted_at is distinct from '-infinity'
    and (f.thing_id = moving or f.entry_id in (select e.id from app.entry e where e.thing_id = moving));
  update app.entry e set deleted_at = '-infinity' where e.thing_id = moving and e.deleted_at > '-infinity';
  update app.schedule s set deleted_at = '-infinity' where s.thing_id = moving and s.deleted_at > '-infinity';
  delete from app.event v where v.household_id = source and (v.object_type, v.object_id) in (
      select 'schedule', s.id from app.schedule s where s.thing_id = moving and s.deleted_at is not null
      union all select 'occurrence', o.id from app.occurrence o join app.schedule s on s.id = o.schedule_id where s.thing_id = moving and s.deleted_at is not null
      union all select 'entry', e.id from app.entry e where e.thing_id = moving and e.deleted_at is not null
      union all select 'file', f.id from app.file f left join app.entry e on e.id = f.entry_id
        where (f.thing_id = moving or e.thing_id = moving) and (f.deleted_at is not null or e.deleted_at is not null));

  update app.thing t set client_id = uuidv7() where t.id = moving
    and exists (select from app.thing x where x.household_id = home and x.client_id = t.client_id);
  update app.schedule s set client_id = uuidv7() where s.thing_id = moving
    and exists (select from app.schedule x where x.household_id = home and x.client_id = s.client_id);
  update app.entry e set client_id = uuidv7() where e.thing_id = moving
    and exists (select from app.entry x where x.household_id = home and x.client_id = e.client_id);
  set constraints all deferred;
  update app.thing set household_id = home, version = version + 1 where id = moving;
  set constraints all immediate;
  update app.event set household_id = home where household_id = source and (object_type, object_id) in (
      select 'thing', moving union all select 'schedule', s.id from app.schedule s where s.thing_id = moving
      union all select 'occurrence', o.id from app.occurrence o join app.schedule s on s.id = o.schedule_id where s.thing_id = moving
      union all select 'entry', e.id from app.entry e where e.thing_id = moving
      union all select 'file', f.id from app.file f left join app.entry e on e.id = f.entry_id where f.thing_id = moving or e.thing_id = moving);
  insert into app.event (household_id, person_id, action, object_type, object_id, after)
    values (source, me, 'update', 'thing', moving, '{"moved": "away"}'), (home, me, 'update', 'thing', moving, '{"moved": "here"}');
end $$;
