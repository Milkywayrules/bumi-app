-- A proof stays where it was added. No command moves one, so the login of the server cannot either.
revoke update (thing_id, entry_id) on app.file from app_web;

-- For the proofs of a payment or a thing, and for how much one home holds.
create index on app.file (entry_id);
create index on app.file (thing_id);
create index on app.file (created_at) where status = 'waiting';
create index on app.file (household_id) include (bytes);
