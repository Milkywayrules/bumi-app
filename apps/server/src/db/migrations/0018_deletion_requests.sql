-- One yes can delete things that have nothing to do with each other. Each of them is a step of its own in the
-- history, with its own way back. The two digits of the step stand behind the six of the time.
alter table app.event alter column change_id
  set default pg_current_xact_id()::text || '-' || extract(epoch from now())::text || coalesce(current_setting('app.step', true), '');

-- Whoever switches a program off, or sends its person away, no longer trusts what it asked for.
create function app.end_requests() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update app.deletion_request set status = 'outdated' where connection_id = new.id and status = 'waiting';
  return null;
end $$;
revoke execute on function app.end_requests() from public;
create trigger end_requests after update of revoked_at on app.ai_connection for each row
  when (old.revoked_at is null and new.revoked_at is not null) execute function app.end_requests();
create index on app.deletion_request (connection_id) where status = 'waiting';
grant select, update (status) on app.deletion_request to app_definer;
alter function app.end_requests() owner to app_definer;
