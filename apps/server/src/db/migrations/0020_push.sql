-- A browser gets its reminders only while the person is signed in there, so the worker has to know which sessions exist.
grant select (id, user_id) on auth.session to app_worker;
