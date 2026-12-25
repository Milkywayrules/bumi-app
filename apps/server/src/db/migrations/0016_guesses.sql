-- When a vehicle will probably reach its kilometres is worked out again after every reading. That is no change
-- by a person: it makes no page old, and it does not stand in the history. Anything else that changes in the
-- same step does both, and so does a guess for a date that does not wait for kilometres.
drop trigger stamp on app.occurrence;
create trigger stamp before insert on app.occurrence for each row
  when (current_user in ('app_web', 'app_ai', 'app_auth')) execute function app.stamp();
create trigger stamp_change before update on app.occurrence for each row
  when (current_user in ('app_web', 'app_ai', 'app_auth')
    and (new.guess_on is not distinct from old.guess_on or new.due_km is null or new.status <> 'open'
      or to_jsonb(new) - 'guess_on' <> to_jsonb(old) - 'guess_on'))
  execute function app.stamp();

drop trigger history on app.occurrence;
create trigger history after insert on app.occurrence for each row execute function app.record_event();
create trigger history_of_change after update on app.occurrence for each row
  when (new.guess_on is not distinct from old.guess_on or new.due_km is null or new.status <> 'open'
    or to_jsonb(new) - 'guess_on' <> to_jsonb(old) - 'guess_on')
  execute function app.record_event();
