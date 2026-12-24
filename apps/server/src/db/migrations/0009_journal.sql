-- The backups note which rows of the journal they hold. The worker erases only what they know about.
grant update (copied_at) on app.journal to app_backup;
