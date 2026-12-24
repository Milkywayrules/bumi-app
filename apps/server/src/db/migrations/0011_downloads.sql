-- The copy of a home that somebody downloads. Whoever has left cannot ask for the name of the home any more, so
-- it stands here. It is null for the private space.
alter table app.export add column home_name text, add column bytes bigint check (bytes > 0);
create function app.name_export() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select case when h.personal_of is null then h.name end into new.home_name from app.household h where h.id = new.household_id;
  new.bytes := null;
  return new;
end $$;
alter function app.name_export() owner to app_definer;
revoke execute on function app.name_export() from public;
create trigger name_export before insert on app.export for each row execute function app.name_export();
