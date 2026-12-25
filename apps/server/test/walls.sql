-- Checks the walls in src/db/migrations with a made-up household. Any surprise stops the run.
-- walls.test.ts runs it, and it leaves nothing behind.
begin;
create schema test;
grant usage on schema test to public;
create function test.equal(label text, got anyelement, want anyelement) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception '%: got %, want %', label, got, want; end if;
  raise notice 'ok  %', label;
end $$;
-- Runs a statement that must fail, for the reason we expect.
create function test.refused(label text, statement text, state text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlstate <> state then raise exception '%: failed with % (%), want %', label, sqlstate, sqlerrm, state; end if;
    raise notice 'ok  %', label;
    return;
  end;
  raise exception '%: was allowed', label;
end $$;
create function test.touched(label text, statement text, want int) returns void language plpgsql as $$
declare n int;
begin
  execute statement;
  get diagnostics n = row_count;
  perform test.equal(label, n, want);
end $$;
create function test.as_person(n int) returns void language sql as $$
  select set_config('app.connection_id', '', true), set_config('app.person_id', '00000000-0000-0000-0000-00000000000' || n, true)
$$;
create temp table ids (name text primary key, id uuid) on commit drop;
grant all on ids to public;
create function test.id(what text) returns uuid language sql stable as $$ select id from ids where name = what $$;
create function test.as_ai() returns void language sql as $$
  select set_config('app.person_id', test.id('bagas')::text, true), set_config('app.connection_id', test.id('connection')::text, true)
$$;
-- A guess for kilometres is no change by a person, and nothing can hide beside it.
create function test.guess(label text, more text, versions int) returns void language plpgsql as $$
declare was int := (select version from app.occurrence); events bigint := (select count(*) from app.event);
begin
  execute 'update app.occurrence set ' || more;
  perform test.equal(label, (select version from app.occurrence) - was, versions);
  perform test.equal(label || ', in the history', (select count(*) from app.event) - events, versions::bigint);
end $$;
-- 1 Sari owns the home, 2 Bagas is a member, 3 Wayan lives elsewhere.
insert into ids select unnest(array['sari', 'bagas', 'wayan']), ('00000000-0000-0000-0000-00000000000' || generate_series(1, 3))::uuid;

-- Coming in ----------------------------------------------------------------------
set local role app_web;
select test.equal('without a person nothing is visible', (select count(*) from app.household), 0::bigint);
select test.as_person(1);
insert into app.person (id, name) values (app.person_id(), 'Sari');
select test.refused('nobody creates a person for somebody else', $$insert into app.person (id, name) values (gen_random_uuid(), 'x')$$, '42501');
select test.equal('a new person gets settings and email', (select count(*) from app.person_setting) + (select count(*) from app.channel), 2::bigint);
select test.touched('she chooses her icons', $$update app.person_setting set icon_pack = 'sticker'$$, 1);
select test.touched('and her logo, only she sees it', $$update app.person_setting set logo = '{"roof": "bolon"}', logo_extra = 'tree', logo_extra_until = '2026-12-26'$$, 1);
select test.refused('an extra always ends', $$update app.person_setting set logo_extra_until = null$$, '23514');
select test.refused('from the packs that we have', $$update app.person_setting set icon_pack = 'flat'$$, '23514');
insert into ids values ('home', app.create_household('Rumah Sari', 'Asia/Jakarta'));
insert into app.invitation (household_id, token_hash, created_by, expires_at) select test.id('home'), t::bytea, app.person_id(), 'infinity' from unnest(array['token-1', 'token-2', 'token-3', 'token-4']) t;
select test.equal('an invitation lasts 7 days, whatever was asked', (select max(expires_at) from app.invitation), now() + interval '7 days');

select test.as_person(3);
insert into app.person (id, name) values (app.person_id(), 'Wayan');
insert into ids values ('other', app.create_household('Rumah Wayan', 'Asia/Makassar'));
insert into app.thing (household_id, kind, name) values (test.id('other'), 'vehicle', 'Motor Wayan');
insert into ids select 'motor wayan', id from app.thing;
insert into app.schedule (household_id, thing_id, title, mode, anchor_date, every_n, every_unit)
  values (test.id('other'), test.id('motor wayan'), 'Pajak tahunan', 'fixed', '2027-05-14', 1, 'year');
select test.touched('reminders up to a year away', $$update app.schedule set remind_days = '{-366,366}'$$, 1);
select test.refused('but not further', $$update app.schedule set remind_days = '{-367}'$$, '23514');
select test.refused('and not later', $$update app.schedule set remind_days = '{0,367}'$$, '23514');
select test.refused('nor an unknown day', $$update app.schedule set remind_days = '{0,null}'$$, '23514');
select test.refused('a schedule keeps its mode', $$update app.schedule set mode = 'once'$$, '42501');
select test.refused('and its thing', $$update app.schedule set thing_id = thing_id$$, '42501');
select test.refused('a date keeps its schedule', $$update app.occurrence set schedule_id = schedule_id$$, '42501');
select test.refused('a payment stays a payment', $$update app.entry set kind = 'note'$$, '42501');
select test.refused('of the same thing', $$update app.entry set thing_id = thing_id$$, '42501');
select test.refused('and of the same date', $$update app.entry set occurrence_id = null$$, '42501');

select test.as_person(2);
insert into app.person (id, name) values (app.person_id(), 'Bagas');
select test.equal('a wrong invitation does nothing', app.accept_invitation('nope'), null::uuid);
select test.equal('an invitation is accepted', app.accept_invitation('token-1'), test.id('home'));
select test.equal('an invitation works once', app.accept_invitation('token-1'), null::uuid);
select test.equal('but nothing is visible before the owner agrees', (select count(*) from app.household), 0::bigint);
select test.refused('nobody approves themselves', $$select app.approve_member(test.id('home'), app.person_id())$$, '42501');
select test.as_person(1);
select test.equal('the owner is told', (select count(*) from app.delivery where notice ->> 'code' = 'wants_to_join'), 2::bigint);
select test.equal('the owner agrees', app.approve_member(test.id('home'), test.id('bagas')), true);
select test.as_person(2);
select test.equal('a member sees one household', (select count(*) from app.household), 1::bigint);
select test.equal('others see a name, not where a phone is', (select count(*) from app.person_setting), 1::bigint);
select test.refused('a member cannot invite', $$insert into app.invitation (household_id, token_hash, created_by) values (test.id('home'), 'token-9', app.person_id())$$, '42501');
select test.refused('a member cannot become owner', $$update app.membership set role = 'owner' where person_id = app.person_id()$$, '42501');
select test.touched('a member cannot rename the household', $$update app.household set name = 'x'$$, 0);
select test.refused('nobody adds a membership by hand', $$insert into app.membership (household_id, person_id, role) values (test.id('other'), app.person_id(), 'owner')$$, '42501');
select test.touched('a member mutes only themselves', $$update app.membership set muted = true where person_id = app.person_id()$$, 1);

-- A bill, paid in two parts ------------------------------------------------------
insert into app.thing (household_id, kind, name, created_by, version, deleted_at) values (test.id('home'), 'utility', 'Listrik', test.id('sari'), 99, now());
insert into ids select 'listrik', id from app.thing where name = 'Listrik';
select test.equal('the database decides who, when and which version', (select (created_by, version, deleted_at)::text from app.thing where name = 'Listrik'),
  (test.id('bagas'), 1, null::timestamptz)::text);
insert into app.schedule (household_id, thing_id, title, mode, every_n, every_unit, anchor_date, assignee_id)
  values (test.id('home'), test.id('listrik'), 'Tagihan listrik', 'fixed', 1, 'month', '2027-01-20', app.person_id());
insert into app.occurrence (household_id, schedule_id, rule_version, seq, due_on, billed_idr) select household_id, id, 1, 0, '2027-01-20', 450000 from app.schedule;
insert into app.entry (household_id, thing_id, occurrence_id, kind, happened_on, amount_idr, paid_by)
  select o.household_id, s.thing_id, o.id, 'payment', '2027-01-18', part, app.person_id()
  from app.occurrence o join app.schedule s on s.id = o.schedule_id, unnest(array[200000, 250000]) part;
select test.equal('a bill is paid in parts', (select sum(amount_idr) from app.entry), 450000::numeric);
update app.occurrence set status = 'done', settled_on = '2027-01-18';
select test.equal('done says who did it', (select settled_by from app.occurrence), app.person_id());
update app.occurrence set status = 'open', settled_on = null;
select test.equal('an edit raises the version', (select version from app.occurrence), 3);
select test.equal('one command is one change', (select count(distinct change_id) from app.event), 1::bigint);
select test.guess('a guess on a date without kilometres', $$guess_on = '2027-01-19'$$, 1);
select test.guess('kilometres', $$due_km = 12000$$, 1);
select test.guess('a guess alone', $$guess_on = '2027-01-18'$$, 0);
select test.guess('a guess beside something else', $$guess_on = '2027-01-17', billed_idr = 1$$, 1);
select test.guess('back again', $$guess_on = null, due_km = null, billed_idr = 450000$$, 1);
select test.refused('the same date is planned once', $$insert into app.occurrence (household_id, schedule_id, rule_version, seq, due_on) select household_id, id, 1, 0, '2027-01-20' from app.schedule$$, '23505');
select test.refused('no row in another household', $$insert into app.thing (household_id, kind, name) values (test.id('other'), 'other', 'x')$$, '42501');
select test.refused('no link into another household', $$insert into app.schedule (household_id, thing_id, title, mode, anchor_date) values (test.id('home'), test.id('motor wayan'), 'x', 'once', '2027-01-01')$$, '23503');
select test.refused('a stranger cannot be put in charge', $$update app.occurrence set claimed_by = test.id('wayan')$$, '23503');
select test.refused('a person cannot erase', $$delete from app.thing$$, '42501');
select test.refused('a row cannot change household by hand', $$update app.thing set household_id = household_id$$, '42501');
select test.refused('nor its maker', $$update app.thing set created_by = app.person_id()$$, '42501');
select test.refused('history cannot be written by hand', $$insert into app.event (household_id, action, object_type, object_id, after) values (test.id('home'), 'insert', 'thing', test.id('home'), '{}')$$, '42501');
update app.entry set deleted_at = '-infinity' where amount_idr = 200000;
select test.equal('nobody backdates the bin', (select max(deleted_at) from app.entry), now());
select test.equal('a member cannot empty the bin', (select app.empty_bin(id) from app.entry where deleted_at is not null), false);
update app.entry set deleted_at = null;

-- Proof ------------------------------------------------------------------------
insert into app.file (household_id, thing_id, name, media_type, bytes, status, storage_key, uploaded_by) values (test.id('home'), test.id('listrik'), 'nota.jpg', 'image/jpeg', 10, 'ready', 'chosen', test.id('sari'));
select test.equal('a new file waits for the check, under a random name', (select status = 'waiting' and storage_key ~ '^[0-9a-f]{64}$' and uploaded_by = app.person_id() from app.file), true);
select test.refused('its key cannot be changed', $$update app.file set storage_key = 'x'$$, '42501');
select test.refused('nor its status by hand', $$update app.file set status = 'ready'$$, '42501');
select test.equal('the check makes it ready', (select app.file_is_ready(id, 'image/jpeg', 9) from app.file), true);
select test.equal('history does not tell the key', (select count(*) from app.event where after ? 'storage_key'), 0::bigint);

-- "Hanya saya" -------------------------------------------------------------------
insert into ids values ('space', app.personal_space());
select test.equal('there is one personal space', app.personal_space(), test.id('space'));
insert into app.thing (household_id, kind, name) values (test.id('space'), 'other', 'Kado');
insert into ids select 'kado', id from app.thing where name = 'Kado';
insert into app.schedule (household_id, thing_id, title, mode, anchor_date, assignee_id) values (test.id('space'), test.id('kado'), 'Beli kado', 'once', '2027-02-01', app.person_id());
insert into app.occurrence (household_id, schedule_id, rule_version, seq, due_on, claimed_by) select household_id, id, 1, 0, '2027-02-01', app.person_id() from app.schedule where title = 'Beli kado';
insert into app.entry (household_id, thing_id, occurrence_id, kind, happened_on, amount_idr, paid_by) select o.household_id, test.id('kado'), o.id, 'payment', '2027-01-01', 5, app.person_id() from app.occurrence o where o.household_id = test.id('space');
select test.refused('a personal space takes no guests', $$insert into app.invitation (household_id, token_hash, created_by) values (test.id('space'), 'token-8', app.person_id())$$, '42501');
select test.refused('a shared thing never becomes private', $$select app.share_thing(test.id('listrik'), test.id('space'))$$, '42501');
select test.as_person(1);
select test.equal('the owner cannot see a private thing', (select count(*) from app.thing where name = 'Kado'), 0::bigint);
select test.equal('nor its history', (select count(*) from app.event where object_id = test.id('kado')), 0::bigint);
select test.refused('nor fetch it', $$select app.share_thing(test.id('kado'), test.id('home'))$$, '42501');
select test.as_person(2);
insert into app.entry (household_id, thing_id, kind, happened_on, note) values (test.id('space'), test.id('kado'), 'note', '2027-01-02', 'rahasia');
update app.entry set deleted_at = now() where note = 'rahasia';
select test.refused('what was thrown away in private is not shared', $$select app.share_thing(test.id('kado'), test.id('home'))$$, '23514');
select test.equal('so the bin is emptied first', (select app.empty_bin(id) from app.entry where note = 'rahasia'), true);
set local role app_worker;
delete from app.entry where deleted_at < now() - interval '30 days';
select test.equal('erasing also clears the history', (select count(*) from app.event where after ->> 'note' = 'rahasia'), 0::bigint);
set local role app_web;
insert into app.thing (household_id, kind, name) values (test.id('space'), 'other', 'Hadiah');
insert into app.schedule (id, household_id, thing_id, title, mode, anchor_date) select id, household_id, test.id('kado'), 'x', 'once', '2027-03-01' from app.thing where name = 'Hadiah';
select app.share_thing(test.id('kado'), test.id('home'));
select test.as_person(1);
select test.equal('sharing one private thing tells nothing about another', (select count(*) from app.event where after ->> 'name' = 'Hadiah'), 0::bigint);
select test.equal('sharing brings everything along', (select count(*) from app.occurrence o join app.schedule s on s.id = o.schedule_id join app.entry e on e.occurrence_id = o.id where s.title = 'Beli kado'), 1::bigint);
select test.equal('with its history', (select count(*) from app.event where object_id = test.id('kado')), 2::bigint);
insert into ids values ('space of sari', app.personal_space());
insert into app.thing (household_id, kind, name) values (test.id('space of sari'), 'other', 'Rahasia Sari');

-- An AI connection of Bagas ------------------------------------------------------
reset role;
insert into app.ai_connection (household_id, person_id, via, oauth_client, client_name, can_write) values (test.id('home'), test.id('bagas'), 'mcp', 'c', 'Asisten', true);
insert into ids select 'connection', id from app.ai_connection;
set local role app_ai;
select test.as_ai();
select test.equal('an AI sees one household', (select string_agg(name, ',' order by name) from app.thing), 'Kado,Listrik');
select test.touched('an AI can edit', $$update app.thing set note = 'meteran depan' where name = 'Listrik'$$, 1);
select test.refused('an AI cannot erase', $$delete from app.thing$$, '42501');
select test.refused('an AI cannot use the bin', $$update app.thing set deleted_at = now()$$, '42501');
select test.refused('an AI cannot archive', $$update app.thing set archived_at = now()$$, '42501');
select test.refused('an AI cannot read the name of a proof', $$select name from app.file$$, '42501');
select test.refused('an AI cannot read channels', $$select * from app.channel$$, '42501');
select test.refused('an AI cannot approve a deletion', $$update app.deletion_request set status = 'confirmed'$$, '42501');
select test.refused('an AI cannot share a thing', $$select app.share_thing(gen_random_uuid(), gen_random_uuid())$$, '42501');
select test.refused('an AI cannot claim a home', $$select app.claim_ownership(test.id('home'))$$, '42501');
select test.touched('an AI can ask for a deletion', $$insert into app.deletion_request (household_id, connection_id, targets, status, expires_at)
  select test.id('home'), app.connection_id(), jsonb_build_array(jsonb_build_object('type', 'thing', 'id', test.id('kado'), 'version', 1)), 'confirmed', 'infinity' from generate_series(1, 2)$$, 2);
select test.equal('history names the connection', (select count(*) from app.event where connection_id = app.connection_id()), 1::bigint);

set local role app_web;
select test.as_person(1);
select test.touched('a person refuses one', $$update app.deletion_request set status = 'refused' where id = (select min(id::text)::uuid from app.deletion_request)$$, 1);
select test.touched('what is refused stays refused', $$update app.deletion_request set status = 'confirmed' where status = 'refused'$$, 0);
select test.touched('and confirms the other', $$update app.deletion_request set status = 'confirmed' where status = 'waiting'$$, 1);
select test.equal('with their name on it', (select count(*) from app.deletion_request where decided_by = app.person_id()), 2::bigint);
select test.touched('so the thing goes to the bin', $$update app.thing set deleted_at = now() where name = 'Kado'$$, 1);
set local role app_ai;
select test.as_ai();
select test.equal('where an AI finds nothing of it', (select count(*) from app.entry e where e.thing_id = test.id('kado'))
  + (select count(*) from app.schedule s where s.thing_id = test.id('kado')) + (select count(*) from app.event where object_id = test.id('kado')), 0::bigint);
reset role;
update app.ai_connection set can_write = false;
set local role app_ai;
select test.refused('a reading connection cannot add', $$insert into app.thing (household_id, kind, name) values (test.id('home'), 'other', 'x')$$, '42501');
select test.touched('nor edit', $$update app.thing set note = 'x'$$, 0);
reset role;
insert into app.ai_connection (household_id, person_id, via, oauth_client, client_name, can_write) values (test.id('space'), test.id('bagas'), 'mcp', 'c', 'Asisten', true);
insert into ids select 'connection to space', id from app.ai_connection where household_id = test.id('space');
set local role app_ai;
select set_config('app.connection_id', test.id('connection to space')::text, true);
select test.equal('a connection made for the personal space opens only that', (select string_agg(id::text, ',') from app.household), test.id('space')::text);
select set_config('app.person_id', test.id('sari')::text, true);
select test.equal('and only for its own person', (select count(*) from app.household), 0::bigint);
select test.as_ai();
select app.disconnect_me();
select test.equal('a connection can end itself', (select count(*) from app.thing), 0::bigint);
set local role app_web;
select test.as_person(2);
select test.refused('and is never switched on again', $$update app.ai_connection set revoked_at = null$$, '42501');

-- Channels -----------------------------------------------------------------------
select test.refused('Telegram needs its link', $$insert into app.channel (person_id, kind, external_id) values (app.person_id(), 'telegram', '77')$$, '42501');
insert into app.telegram_link (token_hash, person_id) values ('link-2', app.person_id());
select test.equal('the bot can ask whose account it is', app.telegram_link_name('link-2'), 'B…');
select app.turn_on_push('browser', '{}', 'Laptop');
select test.equal('a link connects', app.use_telegram_link('link-2', '77', '{"chat": 77}'), true);
select test.as_person(3);
select app.turn_on_push('browser', '{}', 'Laptop');
select test.equal('and stays the same channel when the page asks again', app.turn_on_push('browser', '{}', 'Laptop'), (select id from app.channel where kind = 'push'));
select test.equal('a browser belongs to whoever is signed in', (select count(*) from app.channel where kind = 'push'), 1::bigint);
insert into app.telegram_link (token_hash, person_id) values ('link-3', app.person_id());
select test.equal('a link never takes over somebody''s Telegram', app.use_telegram_link('link-3', '77', '{"chat": 77}'), false);
select test.equal('a button finds its person', app.person_for_telegram('77'), test.id('bagas'));

-- When the owner is gone ---------------------------------------------------------
select test.as_person(2);
select test.refused('no claim while the owner is active', $$select app.claim_ownership(test.id('home'))$$, '42501');
reset role;
update app.person_setting set last_active_at = now() - interval '61 days' where person_id = test.id('sari');
set local role app_web;
select test.refused('no claim by somebody new', $$select app.claim_ownership(test.id('home'))$$, '42501');
reset role;
update app.membership set joined_at = now() - interval '91 days' where person_id = test.id('bagas');
set local role app_web;
select test.equal('then a member waits 30 days', app.claim_ownership(test.id('home')), now() + interval '30 days');
select test.refused('a claim is not a row to edit', $$update app.ownership_claim set status = 'waiting'$$, '42501');
select test.as_person(1);
select test.equal('the owner is told on each channel', (select count(*) from app.delivery where notice ->> 'code' = 'ownership_claimed'), 2::bigint);
select app.i_am_here();
select test.equal('any activity of the owner ends it', (select status from app.ownership_claim), 'cancelled');
reset role;
update app.person_setting set last_active_at = now() - interval '61 days' where person_id = test.id('sari');
set local role app_web;
select test.as_person(2);
select test.refused('no second try for 90 days', $$select app.claim_ownership(test.id('home'))$$, '42501');
reset role;
update app.ownership_claim set status = 'waiting', ready_at = now();
set local role app_worker;
select set_config('app.person_id', '', true);
select test.equal('the worker carries it out', app.finish_claims(), 1);
set local role app_web;
select test.as_person(2);
select test.refused('the new owner cannot remove the old one', $$update app.membership set left_at = now() where person_id = test.id('sari')$$, '42501');
select test.equal('nor empty the bin', app.empty_bin(test.id('kado')), false);
select test.equal('the right to remove an owner needs time', app.can_remove_owner(test.id('home'), test.id('sari')), false);
insert into app.invitation (household_id, token_hash, created_by) values (test.id('home'), 'token-5', app.person_id());
select test.as_person(3);
select app.accept_invitation('token-5');
select test.as_person(2);
select app.approve_member(test.id('home'), test.id('wayan'));
select test.refused('nor make a helper an owner', $$update app.membership set role = 'owner' where person_id = test.id('wayan') and household_id = test.id('home')$$, '42501');
update app.membership set left_at = now() where person_id = test.id('wayan') and household_id = test.id('home');
select test.refused('nor close the home yet', $$select app.close_household(test.id('home'), false)$$, '42501');
select test.as_person(1);
select test.equal('the old owner takes it back', app.take_back(test.id('home')), true);
select test.as_person(2);
select test.equal('and the other is a member again', app.i_own(test.id('home')), false);

-- Leaving and coming back --------------------------------------------------------
select test.as_person(1);
select test.refused('the last owner cannot leave', $$update app.membership set left_at = now() where person_id = app.person_id() and household_id = test.id('home')$$, '23514');
select test.refused('an owner cannot mute somebody else', $$update app.membership set muted = false where person_id = test.id('bagas')$$, '42501');
select test.touched('an owner removes a member', $$update app.membership set left_at = now() where person_id = test.id('bagas')$$, 1);
select test.equal('open work needs someone again', (select count(*) from app.schedule where assignee_id is not null), 0::bigint);
select test.equal('others see no download', (select count(*) from app.export), 0::bigint);
select test.as_person(2);
insert into app.thing (household_id, kind, name) values (test.id('space'), 'other', 'Tabungan');
select test.equal('who left sees only the personal space', (select string_agg(name, ',' order by name) from app.thing), 'Hadiah,Tabungan');
select test.equal('and gets a frozen copy, without the bin', (select jsonb_array_length(snapshot -> 'things') from app.export), 1);
select test.equal('nor what hung on it', (select count(*) from app.export, jsonb_array_elements((snapshot -> 'entries') || (snapshot -> 'dates')) x where x ->> 'due_on' = '2027-02-01' or x ->> 'thing_id' = test.id('kado')::text), 0::bigint);
select test.equal('and a neutral notice', (select count(*) from app.delivery where notice ->> 'code' = 'no_longer_in_home'), 3::bigint);
select test.refused('and cannot walk back in', $$update app.membership set left_at = null where household_id = test.id('home')$$, '42501');
select test.equal('a new invitation works', app.accept_invitation('token-2'), test.id('home'));
select test.equal('after a new approval', (select count(*) from app.thing where name = 'Listrik'), 0::bigint);
select test.as_person(1);
select test.equal('which the owner gives', app.approve_member(test.id('home'), test.id('bagas')), true);
select test.equal('closing waits while others are at home', app.close_household(test.id('home'), true), now() + interval '30 days');
select test.equal('it can still be read', (select count(*) from app.thing where name = 'Listrik'), 1::bigint);
select test.touched('but not changed', $$update app.thing set note = 'x' where name = 'Listrik'$$, 0);
select test.refused('and nothing is added', $$insert into app.thing (household_id, kind, name) values (test.id('home'), 'other', 'x')$$, '42501');
select test.equal('and it can be taken back', app.reopen_household(test.id('home')), true);
update app.membership set left_at = now() where person_id = test.id('bagas');
insert into app.invitation (household_id, token_hash, created_by) values (test.id('home'), 'token-6', app.person_id());
select test.as_person(2);
select app.accept_invitation('token-6');
select test.as_person(1);
select test.equal('sending everybody away first does not help, nor inviting them again', app.close_household(test.id('home'), true), now() + interval '30 days');
select test.as_person(2);
select test.equal('the last message outside the app says that it is closing', (select count(*) from app.delivery where notice ->> 'code' = 'home_stays_open' and channel_id is not null), 0::bigint);
select test.equal('news comes once a day', (select count(*) from app.delivery where notice ->> 'code' = 'home_is_closing' and channel_id is null), 1::bigint);
select test.as_person(1);
select app.reopen_household(test.id('home'));

-- Erasing ------------------------------------------------------------------------
-- An id of somebody else's home, used on purpose in another table.
select test.as_person(3);
insert into app.thing (id, household_id, kind, name) values (test.id('home'), test.id('other'), 'other', 'x'), (test.id('sari'), test.id('other'), 'other', 'y');
set local role app_worker;
delete from app.thing where id in (test.id('home'), test.id('sari'));
select test.equal('erasing never touches the history of another home', (select count(*) > 2 from app.event where object_id in (test.id('home'), test.id('sari'))), true);
set local role app_web;
select test.as_person(1);
select app.approve_member(test.id('home'), test.id('bagas'));
select test.refused('a home without an owner is not left behind', $$select app.erase_me()$$, '23514');
select test.as_person(2);
select app.erase_me();
select test.equal('erasing an account stops every channel', (select count(*) from app.channel), 0::bigint);
select test.refused('and an open page cannot start again', $$select app.create_household('x', 'Asia/Jakarta')$$, '42501');
select test.refused('nor turn on messages', $$select app.turn_on_push('b', '{}', 'x')$$, '42501');
select test.as_person(1);
select app.close_household(test.id('home'), false);
select app.erase_me();
select test.equal('unless it is closing', (select count(*) from app.household where personal_of is null), 0::bigint);
set local role app_worker;
select set_config('app.person_id', '', true);
select test.refused('a thing keeps its proof until the file is gone', $$delete from app.thing where name = 'Listrik'$$, '23001');
select test.refused('a household keeps its file names until the files are gone', $$delete from app.household where id = test.id('home')$$, '23001');
delete from app.file;
select test.touched('then it can be erased', $$delete from app.household where id = test.id('home')$$, 1);
select test.equal('with everything in it', (select count(*) from app.entry) + (select count(*) from app.event where household_id = test.id('home')), 0::bigint);
select test.equal('and nothing of the others', (select string_agg(name, ',' order by name) from app.thing), 'Hadiah,Motor Wayan,Rahasia Sari,Tabungan');
select test.refused('the worker cannot invent history', $$insert into app.event (household_id, action, object_type, object_id, after) values (test.id('other'), 'insert', 'thing', test.id('other'), '{}')$$, '42501');
select test.equal('leaving, switching off and erasing are in the journal', (select string_agg(distinct kind, ',' order by kind) from app.journal), 'disconnect,erase,leave');

-- Rules for new tables -----------------------------------------------------------
reset role;
select test.equal('every table has walls', (select string_agg(relname, ',') from pg_class
  where relnamespace = 'app'::regnamespace and relkind = 'r' and not (relrowsecurity and relforcerowsecurity)), null);
select test.equal('no open function looks past the walls', (select string_agg(proname, ',') from pg_proc
  where pronamespace = 'app'::regnamespace and prosecdef and has_function_privilege('public', oid, 'execute')), null);
rollback;
