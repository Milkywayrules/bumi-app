-- What the first bill needs beside the first tables.

-- Each person chooses how the pictures of things look.
alter table app.person_setting add column icon_pack text not null default '3d' check (icon_pack in ('3d', 'sticker'));
grant update (icon_pack) on app.person_setting to app_web;

-- A day further away than a year would remind nobody in time. The contract has the same limit.
alter table app.schedule add constraint remind_days_within_a_year
  check (-366 <= all (remind_days) and 366 >= all (remind_days) and array_position(remind_days, null) is null);

-- The dates of one mode make no sense in another, so a schedule keeps its mode.
revoke update (mode) on app.schedule from app_web, app_ai;
