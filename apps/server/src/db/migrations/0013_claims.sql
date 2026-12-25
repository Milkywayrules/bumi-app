-- One rule, for the page that offers it and for the step itself.
create function app.may_claim(home uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select home in (select app.my_open_households()) and not app.i_own(home) and app.owners_are_gone(home)
    -- Whoever was the owner before that can still come back, and has only one change to undo.
    and not app.took_over_recently(home)
    and exists (select from app.membership where household_id = home and person_id = app.person_id() and joined_at < now() - interval '90 days')
    and not exists (select from app.ownership_claim where household_id = home and claimant_id = app.person_id()
      and (status = 'waiting' or status in ('cancelled', 'taken_back') and decided_at > now() - interval '90 days'))
$$;
create or replace function app.claim_ownership(home uuid) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare me uuid := app.must_be_person(); ready timestamptz; other uuid;
begin
  -- An owner who comes back at this moment is first, or waits until this claim is there to be stopped.
  perform from app.person_setting s join app.membership m on m.person_id = s.person_id
    where m.household_id = home and m.role = 'owner' and m.left_at is null for update of s;
  -- Whoever leaves at this moment is first, or their leaving ends this claim.
  perform from app.membership where household_id = home and person_id = me for update;
  if not app.may_claim(home) then raise exception 'not possible' using errcode = '42501'; end if;
  insert into app.ownership_claim (household_id, claimant_id, ready_at)
    select h.id, me, now() + case when h.successor_id = me then interval '14 days' else interval '30 days' end
    from app.household h where h.id = home
    returning ready_at into ready;
  -- The owners first, because they are the ones who have to do something.
  for other in select person_id from app.membership where household_id = home and person_id <> me and approved_at is not null and left_at is null
      order by role = 'owner' desc loop
    perform app.notify(other, jsonb_build_object('code', 'ownership_claimed', 'home', home, 'person', me, 'on', ready));
  end loop;
  return ready;
end $$;

-- As before, and now whoever asked hears why nothing comes of it.
create or replace function app.i_am_here() returns void language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  if app.connection_id() is not null and not exists (select from app.ai_connection
      where id = app.connection_id() and person_id = app.person_id() and via = 'cli' and revoked_at is null) then return; end if;
  update app.person_setting set last_active_at = now() where person_id = app.person_id();
  for c in update app.ownership_claim set status = 'cancelled', decided_at = now()
    where status = 'waiting' and claimant_id <> app.person_id()
      and household_id in (select household_id from app.membership where person_id = app.person_id() and role = 'owner' and left_at is null)
    returning household_id, claimant_id loop
    perform app.notify(c.claimant_id, jsonb_build_object('code', 'claim_ended', 'home', c.household_id));
  end loop;
end $$;

-- As before, and now everybody hears of it, and a second claim on the same home ends for sure.
create or replace function app.finish_claims() returns int language plpgsql security definer set search_path = '' as $$
declare c record; other record; n int := 0;
begin
  for c in select o.id, o.household_id, o.claimant_id from app.ownership_claim o
      join app.household h on h.id = o.household_id and h.deleted_at is null
      join app.membership m on m.household_id = o.household_id and m.person_id = o.claimant_id and m.approved_at is not null and m.left_at is null
      where o.status = 'waiting' and o.ready_at <= now() order by o.ready_at for update of o, h loop
    if not exists (select from app.ownership_claim where id = c.id and status = 'waiting') then continue; end if;
    if app.owners_are_gone(c.household_id) and not app.took_over_recently(c.household_id) then
      update app.ownership_claim set status = 'done', decided_at = now() where id = c.id;
      update app.membership set role = 'owner' where household_id = c.household_id and person_id = c.claimant_id;
      for other in select person_id, role from app.membership where household_id = c.household_id and approved_at is not null and left_at is null loop
        perform app.notify(other.person_id, case
          when other.person_id = c.claimant_id then jsonb_build_object('code', 'you_are_owner', 'home', c.household_id, 'person', c.claimant_id)
          when other.role = 'owner' then jsonb_build_object('code', 'took_over', 'home', c.household_id, 'person', c.claimant_id, 'on', now() + interval '30 days')
          else jsonb_build_object('code', 'new_owner', 'home', c.household_id, 'person', c.claimant_id) end);
      end loop;
      n := n + 1;
    end if;
    -- The new owner is active, so the other claims on this home end here.
    update app.ownership_claim set status = 'cancelled', decided_at = now() where household_id = c.household_id and status = 'waiting';
  end loop;
  return n;
end $$;

-- An owner who is gone hears of a claim again each week, because one email is easy to miss.
create function app.remind_of_claims() returns int language plpgsql security definer set search_path = '' as $$
declare c record; n int := 0;
begin
  for c in select o.household_id, o.claimant_id, o.ready_at, m.person_id as owner from app.ownership_claim o
      join app.membership m on m.household_id = o.household_id and m.role = 'owner' and m.left_at is null
      join app.membership a on a.household_id = o.household_id and a.person_id = o.claimant_id and a.left_at is null
      where o.status = 'waiting' and o.ready_at > now() and not exists (select from app.delivery d
        where d.person_id = m.person_id and d.channel_id is null and d.kind = 'notice' and d.send_at > now() - interval '7 days'
          and d.notice ->> 'code' = 'ownership_claimed' and d.notice ->> 'home' = o.household_id::text and d.notice ->> 'person' = o.claimant_id::text) loop
    perform app.notify(c.owner, jsonb_build_object('code', 'ownership_claimed', 'home', c.household_id, 'person', c.claimant_id, 'on', c.ready_at));
    n := n + 1;
  end loop;
  return n;
end $$;

-- As before, and now whoever has to step back hears it.
create or replace function app.take_back(home uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := app.must_be_person(); taken uuid; n int := 0;
begin
  if not app.i_own(home) then raise exception 'not possible' using errcode = '42501'; end if;
  for taken in update app.ownership_claim set status = 'taken_back', decided_at = now()
      where household_id = home and status = 'done' and claimant_id <> me and decided_at > now() - interval '30 days'
      returning claimant_id loop
    n := n + 1;
    update app.membership set role = 'member' where household_id = home and person_id = taken and role = 'owner' and left_at is null;
    if found then perform app.notify(taken, jsonb_build_object('code', 'taken_back', 'home', home, 'person', me)); end if;
  end loop;
  -- Whoever took over by surprise is not the one to trust next time.
  update app.household h set successor_id = null where h.id = home
    and exists (select from app.ownership_claim where household_id = home and claimant_id = h.successor_id and status = 'taken_back');
  return n > 0;
end $$;

grant select on app.delivery to app_definer;
do $$ declare f regprocedure; begin
  foreach f in array array['app.may_claim(uuid)', 'app.remind_of_claims()']::regprocedure[] loop
    execute format('alter function %s owner to app_definer', f);
    execute format('revoke execute on function %s from public', f);
  end loop;
end $$;
grant execute on function app.may_claim(uuid) to app_web;
grant execute on function app.remind_of_claims() to app_worker;

-- Somebody who does not live there cannot take over, so nobody can name them. And while the owner from before
-- can still take the home back, nobody chooses anew, because that would outlast the taking back.
create function app.check_successor() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Whoever leaves is no successor any more. That is not a choice.
  if new.successor_id is null and not exists (select from app.membership
      where household_id = new.id and person_id = old.successor_id and left_at is null) then return new; end if;
  if app.took_over_recently(new.id) or (app.person_id() is not null and not app.i_own(new.id)) then raise exception 'not possible' using errcode = '42501'; end if;
  if new.successor_id is not null and not exists (select from app.membership where household_id = new.id and person_id = new.successor_id and approved_at is not null and left_at is null) then
    raise exception 'not at home' using errcode = '23514', constraint = 'successor_lives_here';
  end if;
  return new;
end $$;
alter function app.check_successor() owner to app_definer;
revoke execute on function app.check_successor() from public;
create trigger successor before update of successor_id on app.household for each row
  when (new.successor_id is distinct from old.successor_id) execute function app.check_successor();
