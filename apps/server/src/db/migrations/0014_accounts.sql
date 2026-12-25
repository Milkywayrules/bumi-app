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
  -- One after the other, in the same order for everybody. Nobody comes in or leaves until this is done.
  perform from app.household where id in (select household_id from app.membership where person_id = me and left_at is null) order by id for update;
  update app.person_setting set erase_requested_at = now() where person_id = me and erase_requested_at is null;
  if not found then return; end if;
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
  insert into app.journal (kind, object) values ('erase', jsonb_build_object('type', 'account', 'id', me));
end $$;

alter function app.homes_without_me() owner to app_definer;
revoke execute on function app.homes_without_me() from public;
grant execute on function app.homes_without_me() to app_web;
