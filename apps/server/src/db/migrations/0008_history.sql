-- To undo a change, we need everything that one command did, and the list shows the newest changes first.
create index on app.event (household_id, change_id);
create index on app.event (household_id, id);

-- Somebody was told that nobody can bring it back.
create function app.stay_erased() returns trigger language plpgsql as $$
begin
  raise exception 'erased for good' using errcode = '42501';
end $$;
revoke execute on function app.stay_erased() from public;
do $$ declare t text; begin
  foreach t in array array['thing', 'schedule', 'entry', 'file'] loop
    execute format($f$create trigger stay_erased before update of deleted_at on app.%I for each row
      when (old.deleted_at = '-infinity' and new.deleted_at is distinct from old.deleted_at) execute function app.stay_erased()$f$, t);
  end loop;
end $$;
