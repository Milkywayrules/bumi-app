-- News leaves the app by email from now on. What waited until today is old, and everybody has seen it in the app.
update app.delivery set status = 'cancelled' where kind = 'notice' and channel_id is not null and status in ('waiting', 'retry', 'sending');
