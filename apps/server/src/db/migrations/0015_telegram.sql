-- Somebody without a name yet can connect Telegram too. Null still means that the link is old.
create or replace function app.telegram_link_name(hash bytea) returns text language sql stable security definer set search_path = '' as $$
  select coalesce(left(p.name, 1) || '…', '') from app.telegram_link l join app.person p on p.id = l.person_id where l.token_hash = hash and l.expires_at > now()
$$;
