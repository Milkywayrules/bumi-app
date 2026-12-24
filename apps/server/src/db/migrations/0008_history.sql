-- To undo a change, we need everything that one command did, and the list shows the newest changes first.
create index on app.event (household_id, change_id);
