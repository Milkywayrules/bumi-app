-- How the logo looks for one person inside the app. The contract knows the names, so a new roof needs no migration.
-- Only that person reads it, because a roof or an extra can hint at where somebody comes from or what they believe.
alter table app.person_setting
  add column logo jsonb check (jsonb_typeof(logo) = 'object' and length(logo::text) <= 200),
  add column logo_extra text check (logo_extra ~ '^[a-z]{1,20}$'),
  -- An extra belongs to an event, and ends with it.
  add column logo_extra_until date,
  add constraint logo_extra_ends check ((logo_extra is null) = (logo_extra_until is null));
grant update (logo, logo_extra, logo_extra_until) on app.person_setting to app_web;
