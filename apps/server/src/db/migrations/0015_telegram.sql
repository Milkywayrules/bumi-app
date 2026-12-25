-- The text that somebody agreed to when they made the link. The agreement counts from the moment the link is used.
alter table app.telegram_link add column text_version text;
grant select, insert, update (withdrawn_at) on app.consent to app_definer;

-- Somebody without a name yet can connect Telegram too. Null still means that the link is old.
create or replace function app.telegram_link_name(hash bytea) returns text language sql stable security definer set search_path = '' as $$
  select coalesce(left(p.name, 1) || '…', '') from app.telegram_link l join app.person p on p.id = l.person_id where l.token_hash = hash and l.expires_at > now()
$$;

-- As before, and it notes the agreement in the same step.
create or replace function app.use_telegram_link(hash bytea, telegram_user text, chat jsonb) returns boolean language plpgsql security definer set search_path = '' as $$
declare who uuid; agreed text;
begin
  select person_id, text_version into who, agreed from app.telegram_link where token_hash = hash and expires_at > now() for update;
  if who is null or exists (select from app.person_setting where person_id = who and erase_requested_at is not null) then return null; end if;
  if exists (select from app.channel where kind = 'telegram' and external_id = telegram_user and person_id <> who) then return false; end if;
  delete from app.telegram_link where person_id = who;
  delete from app.channel where kind = 'telegram' and person_id = who;
  insert into app.channel (person_id, kind, external_id, address) values (who, 'telegram', telegram_user, chat);
  if agreed is not null and not exists (select from app.consent
      where person_id = who and topic = 'telegram' and text_version = agreed and withdrawn_at is null) then
    insert into app.consent (person_id, topic, text_version) values (who, 'telegram', agreed);
  end if;
  return true;
end $$;

-- Ends the messages, the agreement and every link that still waits. False when nothing was connected.
create function app.disconnect_telegram(which uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := app.must_be_person(); ended boolean;
begin
  delete from app.telegram_link where person_id = me;
  delete from app.channel where id = which and person_id = me and kind = 'telegram';
  ended := found;
  if ended then
    update app.consent set withdrawn_at = now() where person_id = me and topic = 'telegram' and withdrawn_at is null;
  end if;
  return ended;
end $$;
alter function app.disconnect_telegram(uuid) owner to app_definer;
revoke execute on function app.disconnect_telegram(uuid) from public;
grant execute on function app.disconnect_telegram(uuid) to app_web;
