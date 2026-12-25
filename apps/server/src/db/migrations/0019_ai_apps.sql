-- A program that is switched off in the same moment asks for nothing any more. Its request waits until the
-- switch is through, or the switch finds the request and ends it.
create function app.only_while_on() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform from app.ai_connection where id = new.connection_id and revoked_at is null for share;
  if not found then
    raise exception 'the program is switched off' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function app.only_while_on() from public;
create trigger only_while_on before insert on app.deletion_request for each row execute function app.only_while_on();
alter function app.only_while_on() owner to app_definer;

-- One that ran out stays as it is.
create or replace function app.end_requests() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update app.deletion_request set status = 'outdated'
    where connection_id = new.id and status = 'waiting' and expires_at > now();
  return null;
end $$;

-- AI apps that asked and were not let in, or are not here any more. The worker clears their descriptions away.
grant select (client_id, updated_at), delete on auth.oauth_client to app_worker;
