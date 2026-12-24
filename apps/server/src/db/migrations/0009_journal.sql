-- The backups note which rows of the journal they hold. The worker erases only what they know about.
grant update (copied_at) on app.journal to app_backup;

-- Somebody was told that it is gone for good, so the backups have to learn it within a minute. What was in
-- the bin for 30 days can wait for the worker.
create function app.write_erasure() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into app.journal (kind, object) values ('erase', jsonb_build_object('type', tg_table_name, 'id', new.id));
  return null;
end $$;
revoke execute on function app.write_erasure() from public;
alter function app.write_erasure() owner to app_definer;
do $$ declare t text; begin
  foreach t in array array['thing', 'schedule', 'entry', 'file'] loop
    execute format($f$create trigger journal after update of deleted_at on app.%I for each row
      when (new.deleted_at = '-infinity' and old.deleted_at is distinct from new.deleted_at) execute function app.write_erasure()$f$, t);
  end loop;
end $$;
