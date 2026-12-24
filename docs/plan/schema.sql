-- Reference schema for PostgreSQL 18. The first migration starts from this file, and
-- then this file is deleted. data-model.md explains it, schema.test.sql checks it.
-- Names stay neutral, because the name of the product may change.

-- Roles ---------------------------------------------------------------------------
-- The worker creates the logins with real passwords. Each one has its own pool.
create role app_definer nologin bypassrls;  -- owns the few functions that look past a wall
create role app_web     login;              -- a signed-in person
create role app_ai      login;              -- the same API, called through the CLI or MCP
create role app_auth    login;              -- sign-in library only
create role app_worker  login;              -- reminders and erasing
create role app_backup  login bypassrls;    -- read only

create schema app;
create schema auth;  -- tables of the sign-in library, only for app_auth

-- Who is asking. Set with set_config(..., true) at the start of every transaction.
create function app.person_id() returns uuid language sql stable
  return nullif(current_setting('app.person_id', true), '')::uuid;
create function app.connection_id() returns uuid language sql stable
  return nullif(current_setting('app.connection_id', true), '')::uuid;

-- People and households -----------------------------------------------------------
-- What others at home may read. Everything else about a person is in person_setting.
create table app.person (
  id         uuid primary key,                  -- the id that the sign-in library uses
  name       text check (char_length(name) between 1 and 80),  -- null after erasing
  created_at timestamptz not null default now(),
  erased_at  timestamptz
);
create table app.person_setting (               -- made by a trigger, only for that person
  person_id      uuid primary key references app.person on delete cascade,
  locale         text not null default 'id' check (locale in ('id', 'en')),
  time_zone      text not null default 'Asia/Jakarta',  -- where the phone is, any IANA name
  remind_at      time not null default '07:00' check (remind_at between '05:00' and '21:00'),
  tour           jsonb not null default '{}',   -- version, status, step, time
  last_active_at timestamptz not null default now(),
  erase_requested_at timestamptz
);

-- Proof of what somebody agreed to: privacy text, being 18 or older, Telegram, photos of papers.
create table app.consent (
  id           uuid primary key default uuidv7(),
  person_id    uuid not null references app.person on delete cascade,
  topic        text not null check (topic in ('privacy', 'adult', 'telegram', 'proof')),
  text_version text not null,
  given_at     timestamptz not null default now(),
  withdrawn_at timestamptz
);

-- "Only me" items live in a household of one, the personal space. So one wall protects
-- everything, and what is private never has to be filtered out of a total.
create table app.household (
  id         uuid primary key default uuidv7(),
  personal_of uuid unique references app.person,
  name       text not null check (char_length(name) between 1 and 80),
  time_zone  text not null default 'Asia/Jakarta'
             check (time_zone in ('Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura')),
  version    int not null default 1,
  created_at timestamptz not null default now(),
  successor_id uuid references app.person,      -- may ask for ownership after 14 days instead of 30
  deleted_at timestamptz,                       -- read-only from here, see erase_after
  erase_after timestamptz,
  check ((deleted_at is null) = (erase_after is null))
);

-- A row stays after somebody leaves, so that the history keeps making sense.
create table app.membership (
  household_id uuid not null references app.household on delete cascade,
  person_id    uuid not null references app.person,
  role         text not null check (role in ('owner', 'member')),
  muted        boolean not null default false,  -- no reminders from this household
  joined_at    timestamptz not null default now(),
  approved_at  timestamptz,                     -- until an owner says yes, this person sees nothing
  left_at      timestamptz,
  owner_since  timestamptz,
  was_home_until timestamptz,                   -- last day at home, kept when somebody comes back
  primary key (household_id, person_id)
);
create index on app.membership (person_id) where left_at is null;

create table app.invitation (
  id           uuid primary key default uuidv7(),
  household_id uuid not null references app.household on delete cascade,
  token_hash   bytea not null unique,           -- SHA-256 of 32 random bytes
  created_by   uuid not null references app.person,
  expires_at   timestamptz not null default now() + interval '7 days',
  accepted_by  uuid references app.person,
  revoked_at   timestamptz
);
create index on app.invitation (household_id);

-- When the owner has been gone for 60 days. It adds an owner and removes nobody.
create table app.ownership_claim (
  id           uuid primary key default uuidv7(),
  household_id uuid not null references app.household on delete cascade,
  claimant_id  uuid not null references app.person,
  ready_at     timestamptz not null,
  status       text not null default 'waiting' check (status in ('waiting', 'cancelled', 'done', 'taken_back')),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz
);
create unique index on app.ownership_claim (household_id, claimant_id) where status = 'waiting';

-- A copy to download. No link to the household, because it outlives the membership.
create table app.export (
  id           uuid primary key default uuidv7(),
  person_id    uuid not null references app.person,
  household_id uuid not null,
  status       text not null default 'waiting' check (status in ('waiting', 'ready', 'failed', 'gone')),
  snapshot     jsonb,                           -- frozen when somebody leaves, empty once the file is made
  storage_key  text unique,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '30 days'
);

-- What a home has -----------------------------------------------------------------
create table app.thing (
  id           uuid primary key default uuidv7(),
  household_id uuid not null references app.household on delete cascade,
  client_id    uuid not null default uuidv7(),  -- sending a form twice adds one row
  kind         text not null check (kind in ('utility', 'vehicle', 'appliance', 'home', 'document', 'other')),
  template     text,                            -- key of a template in the contract
  name         text not null check (char_length(name) between 1 and 80),
  for_whom     text check (char_length(for_whom) <= 40),  -- somebody without a login, as a word
  details      jsonb not null default '{}',     -- checked per kind by the contract
  note         text check (char_length(note) <= 2000),
  created_by   uuid references app.person,
  version      int not null default 1,
  created_at   timestamptz not null default now(),
  archived_at  timestamptz,                     -- sold or thrown away, history stays
  deleted_at   timestamptz,                     -- in the bin for 30 days
  unique (household_id, id),
  unique (household_id, client_id)
);

create table app.schedule (
  id            uuid primary key default uuidv7(),
  household_id  uuid not null,
  thing_id      uuid not null,
  client_id     uuid not null default uuidv7(),
  title         text not null check (char_length(title) between 1 and 80),
  template      text,
  mode          text not null check (mode in ('once', 'fixed', 'from_completion', 'from_document', 'estimated')),
  every_n       int check (every_n between 1 and case every_unit when 'day' then 730 else 120 end),
  every_unit    text check (every_unit in ('day', 'week', 'month', 'year')),
  anchor_date   date,                           -- every date is counted from here
  every_km      int check (every_km between 1 and 1000000),
  anchor_km     int check (anchor_km >= 0),
  ends_on       date,
  expected_idr  bigint check (expected_idr >= 0),  -- null means unknown, 0 means free
  remind_days   int[] not null default '{-7,-1,0,1,8,15,22}' check (cardinality(remind_days) <= 12),
  then_weekly   boolean not null default false, -- after the last of these, every week until done or snoozed
  assignee_id   uuid,                           -- null means "needs someone", so everybody is told
  backup_id     uuid,
  created_by    uuid references app.person,
  rule_version  int not null default 1,         -- goes up when the dates change
  version       int not null default 1,
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  unique (household_id, id),
  unique (household_id, client_id),
  foreign key (household_id, thing_id) references app.thing (household_id, id) on delete cascade on update cascade deferrable,
  foreign key (household_id, assignee_id) references app.membership (household_id, person_id) on delete set null (assignee_id),
  foreign key (household_id, backup_id) references app.membership (household_id, person_id) on delete set null (backup_id),
  check ((every_n is null) = (every_unit is null)),
  check (anchor_date is not null or every_km is not null),
  check (every_unit is null or anchor_date is not null),
  check ((mode = 'once') = (every_unit is null and every_km is null)),
  check (every_km is null or (mode = 'from_completion' and anchor_km is not null)),
  check (mode <> 'estimated' or every_unit = 'day')   -- the gap between purchases, worked out again each time
);
create index on app.schedule (household_id, thing_id);

-- One date that somebody has to act on.
create table app.occurrence (
  id           uuid primary key default uuidv7(),
  household_id uuid not null,
  schedule_id  uuid not null,
  rule_version int not null,
  seq          int not null check (seq >= 0),   -- the n in "anchor plus n times the interval"
  due_on       date,
  due_km       int,
  moved_to     date,                            -- only this one moves, the rule stays
  snoozed_until date,
  guess_on     date,                            -- when due_km will probably be reached
  needs_date   boolean not null default false,  -- the new paper's date is still unknown
  billed_idr   bigint check (billed_idr >= 0),  -- what this bill asks for. Entries say what was paid
  claimed_by   uuid,                            -- "Saya urus"
  status       text not null default 'open' check (status in ('open', 'done', 'skipped', 'replaced')),
  settled_on   date,
  settled_by   uuid references app.person,
  version      int not null default 1,
  created_at   timestamptz not null default now(),
  unique (household_id, id),
  unique (schedule_id, rule_version, seq),
  foreign key (household_id, schedule_id) references app.schedule (household_id, id) on delete cascade on update cascade deferrable,
  foreign key (household_id, claimed_by) references app.membership (household_id, person_id) on delete set null (claimed_by),
  check (due_on is not null or due_km is not null or needs_date),
  check ((status = 'done') = (settled_on is not null))
);
create index on app.occurrence (household_id, coalesce(moved_to, due_on, guess_on)) where status = 'open';

-- What happened: paid, filled up, serviced, read the odometer. The only home of money.
create table app.entry (
  id            uuid primary key default uuidv7(),
  household_id  uuid not null,
  thing_id      uuid not null,
  occurrence_id uuid,
  client_id     uuid not null default uuidv7(),
  kind          text not null check (kind in ('payment', 'fuel', 'service', 'odometer', 'note')),
  happened_on   date not null,
  amount_idr    bigint check (amount_idr >= 0), -- null means unknown
  odometer_km   int check (odometer_km >= 0),
  quantity_milli bigint check (quantity_milli > 0),  -- 1.5 litres is 1500
  quantity_unit text check (quantity_unit in ('litre', 'kwh')),
  full_tank     boolean,
  paid_by       uuid,
  created_by    uuid references app.person,
  note          text check (char_length(note) <= 2000),
  version       int not null default 1,
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  unique (household_id, id),
  unique (household_id, client_id),
  foreign key (household_id, thing_id) references app.thing (household_id, id) on delete cascade on update cascade deferrable,
  foreign key (household_id, occurrence_id) references app.occurrence (household_id, id) on delete set null (occurrence_id) on update cascade deferrable,
  foreign key (household_id, paid_by) references app.membership (household_id, person_id) on delete set null (paid_by),
  check ((quantity_milli is null) = (quantity_unit is null))
);
create index on app.entry (occurrence_id);  -- a bill can be paid in parts
create index on app.entry (household_id, thing_id, happened_on desc);

-- "restrict" makes sure that the stored file goes before anything that leads to it.
create table app.file (
  id           uuid primary key default uuidv7(),
  household_id uuid not null references app.household on delete restrict,
  thing_id     uuid,
  entry_id     uuid,
  storage_key  text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  name         text not null check (char_length(name) between 1 and 200),
  media_type   text not null check (media_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  bytes        int not null check (bytes between 1 and 10485760),
  status       text not null default 'waiting' check (status in ('waiting', 'ready')),
  uploaded_by  uuid not null references app.person,
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  check (thing_id is null or entry_id is null),  -- one home for each proof
  unique (household_id, id),
  foreign key (household_id, thing_id) references app.thing (household_id, id) on delete restrict on update cascade deferrable,
  foreign key (household_id, entry_id) references app.entry (household_id, id) on delete restrict on update cascade deferrable
);

-- AI access ----------------------------------------------------------------------
create table app.ai_connection (
  id           uuid primary key default uuidv7(),
  household_id uuid not null references app.household on delete cascade,
  person_id    uuid not null references app.person,
  via          text not null check (via in ('mcp', 'cli')),
  oauth_client text not null,
  client_name  text not null,                   -- what the program calls itself, not proven
  can_write    boolean not null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz,
  unique (household_id, id)
);
create index on app.ai_connection (person_id);

create table app.deletion_request (
  id            uuid primary key default uuidv7(),
  household_id  uuid not null,
  connection_id uuid not null,
  targets       jsonb not null check (jsonb_array_length(targets) between 1 and 50),  -- type, id, version
  reason        text check (char_length(reason) <= 300),
  status        text not null default 'waiting' check (status in ('waiting', 'confirmed', 'refused', 'outdated')),
  expires_at    timestamptz not null default now() + interval '30 minutes',
  decided_by    uuid references app.person,
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  foreign key (household_id, connection_id) references app.ai_connection (household_id, id) on delete cascade
);

-- History, written by a trigger, so that no code path can forget it.
create table app.event (
  id            uuid primary key default uuidv7(),
  household_id  uuid not null references app.household on delete cascade,
  at            timestamptz not null default clock_timestamp(),
  person_id     uuid references app.person,     -- null means the app itself
  connection_id uuid,
  change_id     text not null default pg_current_xact_id()::text || '-' || extract(epoch from now())::text,  -- one command, one undo
  action        text not null check (action in ('insert', 'update')),
  object_type   text not null,
  object_id     uuid not null,
  before        jsonb,                          -- changed columns only
  after         jsonb not null
);
create index on app.event (household_id, at desc);
create index on app.event (object_id, at desc);

-- Reminders -----------------------------------------------------------------------
create table app.channel (
  id          uuid primary key default uuidv7(),
  person_id   uuid not null references app.person on delete cascade,
  kind        text not null check (kind in ('email', 'push', 'telegram')),
  external_id text,                             -- Telegram user id, or hash of the push address
  address     jsonb not null default '{}',
  label       text,                             -- "Chrome di laptop"
  status      text not null default 'on' check (status in ('on', 'off', 'broken')),
  created_at  timestamptz not null default now(),
  unique (kind, external_id)
);
create unique index on app.channel (person_id, kind) where kind in ('email', 'telegram');
create index on app.channel (person_id);

-- One summary for each person, channel and day, for all homes together. Its text is made
-- when it leaves, from what that person may still see.
create table app.delivery (
  id            uuid primary key default uuidv7(),
  person_id     uuid not null references app.person,
  channel_id    uuid references app.channel on delete cascade,  -- null means inside the app
  kind          text not null check (kind in ('day', 'notice', 'test')),
  slot          text not null,                  -- '2027-01-20', or the id of a notice
  notice        jsonb,                          -- code and values, never a sentence
  payload       jsonb,                          -- exactly what was sent, for a repeat. Empty afterwards
  send_at       timestamptz not null default now(),
  status        text not null default 'waiting'
                check (status in ('waiting', 'sending', 'sent', 'retry', 'failed', 'unknown', 'cancelled')),
  attempts      int not null default 0,
  lease_until   timestamptz,
  provider_id   text,
  error_code    text,
  sent_at       timestamptz,
  read_at       timestamptz,
  unique nulls not distinct (person_id, channel_id, kind, slot),
  check ((kind = 'notice') = (notice is not null))
);
create index on app.delivery (send_at) where status in ('waiting', 'retry', 'sending', 'unknown');
create index on app.delivery (person_id, send_at desc);

-- Which reminder days a summary covered. The real day is part of the key, so a date that
-- moves is reminded again.
create table app.delivery_item (
  delivery_id   uuid not null references app.delivery on delete cascade,
  occurrence_id uuid not null references app.occurrence on delete cascade,
  remind_on     date not null,
  primary key (delivery_id, occurrence_id, remind_on)
);
create index on app.delivery_item (occurrence_id, remind_on);

create table app.telegram_link (
  token_hash bytea primary key,
  person_id  uuid not null references app.person on delete cascade,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create table app.telegram_update (
  update_id   bigint primary key,
  received_at timestamptz not null default now()
);

-- The app itself -----------------------------------------------------------------
create table app.server_key (                   -- made by the worker at its first start
  name       text primary key,
  public     text not null,
  private    text not null,
  created_at timestamptz not null default now()
);
create table app.rate_limit (                   -- counted before anything costs money or effort
  key      text not null,                       -- HMAC of what is limited, never the address itself
  since    timestamptz not null,
  hits     int not null default 1,
  primary key (key, since)
);
-- What must happen again after a restore. The worker also copies each row to the storage
-- for backups, because a list inside the lost database cannot help. Ids only.
create table app.journal (
  id         uuid primary key default uuidv7(),
  kind       text not null check (kind in ('erase', 'leave', 'disconnect', 'withdraw')),
  object     jsonb not null,
  at         timestamptz not null default now(),
  copied_at  timestamptz
);

-- Functions that look past the walls ---------------------------------------------
create function app.my_households() returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.household_id from app.membership m
  where m.person_id = app.person_id() and m.approved_at is not null and m.left_at is null
$$;
-- A household that is going away can be read, not changed.
create function app.my_open_households() returns setof uuid language sql stable security definer set search_path = '' as $$
  select h.id from app.household h where h.deleted_at is null and h.id in (select app.my_households())
$$;
create function app.i_own(home uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select from app.membership m where m.household_id = home
    and m.person_id = app.person_id() and m.role = 'owner' and m.left_at is null)
$$;
-- Null when the connection is off, the person has left, or the household is going away.
-- A personal space opens only to a connection that its own person made for it, never to the
-- connection of a shared home.
create function app.ai_household(write boolean) returns uuid language sql stable security definer set search_path = '' as $$
  select c.household_id from app.ai_connection c
  join app.membership m on m.household_id = c.household_id and m.person_id = c.person_id and m.approved_at is not null and m.left_at is null
  join app.household h on h.id = c.household_id and h.deleted_at is null
  where c.id = app.connection_id() and c.person_id = app.person_id()
    and c.revoked_at is null and (c.can_write or not write)
    and not exists (select from app.person_setting s where s.person_id = c.person_id and s.erase_requested_at is not null)
$$;
create function app.people_near_me() returns setof uuid language sql stable security definer set search_path = '' as $$
  select app.person_id() union
  select other.person_id from app.membership other where other.household_id in (select app.my_households())
$$;
create function app.must_be_person() returns uuid language plpgsql stable as $$
begin
  if app.person_id() is null or app.connection_id() is not null
    or exists (select from app.person_setting where person_id = app.person_id() and erase_requested_at is not null) then
    raise exception 'only a signed-in person' using errcode = '42501';
  end if;
  return app.person_id();
end $$;

-- Tells somebody something, in the app and on every channel that is on. The same news about
-- the same home and person leaves the app once a day at most. In the app it becomes new again.
create function app.notify(who uuid, notice jsonb) returns void language sql security definer set search_path = '' as $$
  insert into app.delivery (person_id, channel_id, kind, slot, notice)
  select who, c.id, 'notice', md5((notify.notice - 'on')::text) || current_date, notify.notice
  from (select null::uuid as id union all select id from app.channel where person_id = who and status = 'on') c
  on conflict (person_id, channel_id, kind, slot) do update set notice = excluded.notice, read_at = null, send_at = now()
    where app.delivery.channel_id is null
$$;
create function app.send_test(which uuid) returns void language sql security definer set search_path = '' as $$
  insert into app.delivery (person_id, channel_id, kind, slot)
  select person_id, id, 'test', date_trunc('minute', now())::text from app.channel
  where id = which and person_id = app.must_be_person() and status = 'on'
  on conflict do nothing
$$;

-- Households ---------------------------------------------------------------------
-- Nobody can insert a membership directly. These functions are the only ways in.
create function app.personal_space() returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.must_be_person(); home uuid;
begin
  insert into app.household (name, personal_of) values ('-', me) on conflict (personal_of) do nothing returning id into home;
  if home is null then select id into home from app.household where personal_of = me; return home; end if;
  insert into app.membership (household_id, person_id, role, approved_at) values (home, me, 'owner', now());
  return home;
end $$;
create function app.create_household(name text, zone text) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.must_be_person(); home uuid;
begin
  insert into app.household (name, time_zone) values (create_household.name, zone) returning id into home;
  insert into app.membership (household_id, person_id, role, approved_at) values (home, me, 'owner', now());
  return home;
end $$;
-- The person waits outside until an owner says yes.
create function app.accept_invitation(hash bytea) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.must_be_person(); home uuid; boss uuid;
begin
  update app.invitation i set accepted_by = me
    from app.household h
    where i.token_hash = hash and i.accepted_by is null and i.revoked_at is null and i.expires_at > now()
      and h.id = i.household_id and h.deleted_at is null and h.personal_of is null
    returning i.household_id into home;
  if home is null then return null; end if;
  insert into app.membership (household_id, person_id, role) values (home, me, 'member')
    on conflict (household_id, person_id) do update
      set left_at = null, role = 'member', joined_at = now(), approved_at = null, muted = false
    where app.membership.left_at is not null;
  if found then
    for boss in select person_id from app.membership where household_id = home and role = 'owner' and left_at is null loop
      perform app.notify(boss, jsonb_build_object('code', 'wants_to_join', 'home', home, 'person', me));
    end loop;
  end if;
  return home;
end $$;
create function app.approve_member(home uuid, who uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform app.must_be_person();
  perform from app.household where id = home and deleted_at is null for update;
  if not found or not app.i_own(home) then raise exception 'not possible' using errcode = '42501'; end if;
  update app.membership set approved_at = now(), joined_at = now()
    where household_id = home and person_id = who and approved_at is null and left_at is null;
  return found;
end $$;

-- For 30 days after a claim nobody at that home can do what cannot be undone, not even
-- somebody the new owner would promote. The old owner lifts it with take_back.
create function app.took_over_recently(home uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select from app.ownership_claim where household_id = home
    and status = 'done' and decided_at > now() - interval '30 days')
$$;
create function app.guard_membership() returns trigger language plpgsql as $$
declare me uuid := app.must_be_person();
begin
  if old.left_at is not null then raise exception 'already left' using errcode = '42501'; end if;
  if new.role <> old.role and (new.left_at is not null or not app.i_own(old.household_id)
      or (old.role = 'owner' and old.person_id <> me) or (new.role = 'owner' and (old.approved_at is null or app.took_over_recently(old.household_id)))) then
    raise exception 'role is not yours to change' using errcode = '42501';
  end if;
  if old.person_id <> me then
    if new.muted <> old.muted or not app.i_own(old.household_id) then
      raise exception 'not yours to change' using errcode = '42501';
    end if;
    -- An owner is removed only by somebody who took over more than 30 days ago.
    if old.role = 'owner' and not app.can_remove_owner(old.household_id, old.person_id) then
      raise exception 'not another owner' using errcode = '42501';
    end if;
  end if;
  if new.left_at is not null then new.left_at := now(); end if;
  return new;
end $$;
create function app.can_remove_owner(home uuid, who uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select from app.ownership_claim c
      join app.membership m on m.household_id = c.household_id and m.person_id = c.claimant_id and m.joined_at <= c.decided_at and m.owner_since <= c.decided_at
      where c.household_id = home and c.claimant_id = app.person_id()
      and c.status = 'done' and c.decided_at < now() - interval '30 days')
    and exists (select from app.person_setting s where s.person_id = who and s.last_active_at < now() - interval '60 days')
$$;
-- What is in the bin stays out, with everything under it.
create function app.household_snapshot(home uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'household', (select to_jsonb(h) from app.household h where h.id = home),
    'people', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name)) from app.membership m join app.person p on p.id = m.person_id where m.household_id = home),
    'things', (select jsonb_agg(to_jsonb(x)) from app.thing x where x.household_id = home and x.deleted_at is null),
    'schedules', (select jsonb_agg(to_jsonb(x)) from app.schedule x join app.thing t on t.id = x.thing_id
      where x.household_id = home and x.deleted_at is null and t.deleted_at is null),
    'dates', (select jsonb_agg(to_jsonb(x)) from app.occurrence x join app.schedule s on s.id = x.schedule_id join app.thing t on t.id = s.thing_id
      where x.household_id = home and x.status <> 'replaced' and s.deleted_at is null and t.deleted_at is null),
    'entries', (select jsonb_agg(to_jsonb(x)) from app.entry x join app.thing t on t.id = x.thing_id
      where x.household_id = home and x.deleted_at is null and t.deleted_at is null),
    'files', (select jsonb_agg(to_jsonb(x) - 'storage_key') from app.file x left join app.entry e on e.id = x.entry_id left join app.thing t on t.id = coalesce(x.thing_id, e.thing_id)
      where x.household_id = home and x.deleted_at is null and x.status = 'ready' and e.deleted_at is null and t.deleted_at is null))
$$;
create function app.keep_last_day() returns trigger language plpgsql as $$
begin
  if new.left_at is not null and old.left_at is null and old.approved_at is not null then new.was_home_until := now(); end if;
  if new.role = 'owner' and old.role <> 'owner' then new.owner_since := now(); end if;
  return new;
end $$;
create function app.after_membership() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- One change at a time, or two owners could step down together. Needs READ COMMITTED.
  perform from app.household where id = new.household_id for update;
  -- The worker, which has no person, may leave a home without an owner when it erases an account.
  if app.person_id() is not null and not exists (select from app.membership
      where household_id = new.household_id and role = 'owner' and left_at is null)
    -- Nor does a home that is closing hold back somebody who erases their account.
    and not exists (select from app.household h join app.person_setting s on s.person_id = new.person_id
      where h.id = new.household_id and h.deleted_at is not null and s.erase_requested_at is not null) then
    raise exception 'a household needs an owner' using errcode = '23514', constraint = 'household_needs_owner';
  end if;
  if (new.left_at is not null and old.left_at is null) or (new.role = 'member' and old.role = 'owner') then
    update app.invitation set revoked_at = now()
      where household_id = new.household_id and created_by = new.person_id and accepted_by is null and revoked_at is null;
  end if;
  if new.left_at is not null and old.left_at is null then
    update app.schedule set assignee_id = null where household_id = new.household_id and assignee_id = new.person_id;
    update app.schedule set backup_id = null where household_id = new.household_id and backup_id = new.person_id;
    update app.occurrence set claimed_by = null where household_id = new.household_id and claimed_by = new.person_id and status = 'open';
    update app.household set successor_id = null where id = new.household_id and successor_id = new.person_id;
    update app.ai_connection set revoked_at = now()
      where household_id = new.household_id and person_id = new.person_id and revoked_at is null;
    update app.ownership_claim set status = 'cancelled', decided_at = now()
      where household_id = new.household_id and claimant_id = new.person_id and status = 'waiting';
    insert into app.journal (kind, object) values ('leave', jsonb_build_object('home', new.household_id, 'person', new.person_id));
    if old.approved_at is not null and exists (select from app.person_setting where person_id = new.person_id and erase_requested_at is null) then
      insert into app.export (person_id, household_id, snapshot)
        values (new.person_id, new.household_id, app.household_snapshot(new.household_id));
      if app.person_id() is distinct from new.person_id then
        perform app.notify(new.person_id, jsonb_build_object('code', 'no_longer_in_home', 'home', new.household_id));
      end if;
    end if;
  end if;
  return null;
end $$;

-- "at_once" works only when nobody else was at home in the last 30 days.
create function app.close_household(home uuid, at_once boolean) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare me uuid := app.must_be_person(); gone timestamptz; other uuid; alone boolean;
begin
  perform from app.household where id = home and deleted_at is null and personal_of is null for update;
  if not found or not app.i_own(home) or app.took_over_recently(home) then
    raise exception 'not possible' using errcode = '42501';
  end if;
  select not exists (select from app.membership m where m.household_id = home and m.person_id <> me
    and ((m.approved_at is not null and m.left_at is null) or m.was_home_until > now() - interval '30 days')) into alone;
  gone := case when at_once and alone then now() else now() + interval '30 days' end;
  update app.household set deleted_at = now(), erase_after = gone where id = home;
  for other in select person_id from app.membership where household_id = home and person_id <> me and approved_at is not null and left_at is null loop
    perform app.notify(other, jsonb_build_object('code', 'home_is_closing', 'home', home, 'on', gone));
  end loop;
  return gone;
end $$;
create function app.reopen_household(home uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform app.must_be_person();
  update app.household set deleted_at = null, erase_after = null where id = home and app.i_own(home) and erase_after > now();
  if not found then return false; end if;
  -- Only inside the app. An email that says so could be the last one, after the home closes again.
  insert into app.delivery (person_id, kind, slot, notice)
    select m.person_id, 'notice', gen_random_uuid()::text, jsonb_build_object('code', 'home_stays_open', 'home', home) from app.membership m
    where m.household_id = home and m.person_id <> app.person_id() and m.approved_at is not null and m.left_at is null;
  return true;
end $$;

-- When an owner is gone ----------------------------------------------------------
-- Called at most once an hour for a person who does anything on the page, in Telegram or
-- with the CLI. It stops every claim on their homes. An AI app at work proves nothing.
create function app.i_am_here() returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.connection_id() is not null and not exists (select from app.ai_connection
      where id = app.connection_id() and person_id = app.person_id() and via = 'cli' and revoked_at is null) then return; end if;
  update app.person_setting set last_active_at = now() where person_id = app.person_id();
  update app.ownership_claim set status = 'cancelled', decided_at = now()
    where status = 'waiting' and claimant_id <> app.person_id()
      and household_id in (select household_id from app.membership where person_id = app.person_id() and role = 'owner' and left_at is null);
end $$;
create function app.owners_are_gone(home uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select from app.membership m join app.person_setting s on s.person_id = m.person_id
    where m.household_id = home and m.role = 'owner' and m.left_at is null and s.last_active_at > now() - interval '60 days')
$$;
create function app.claim_ownership(home uuid) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare me uuid := app.must_be_person(); ready timestamptz; other uuid;
begin
  if home not in (select app.my_open_households()) or app.i_own(home) or not app.owners_are_gone(home)
    or not exists (select from app.membership where household_id = home and person_id = me and joined_at < now() - interval '90 days')
    or exists (select from app.ownership_claim where household_id = home and claimant_id = me
               and status in ('cancelled', 'taken_back') and decided_at > now() - interval '90 days') then
    raise exception 'not possible' using errcode = '42501';
  end if;
  insert into app.ownership_claim (household_id, claimant_id, ready_at)
    select h.id, me, now() + case when h.successor_id = me then interval '14 days' else interval '30 days' end
    from app.household h where h.id = home
    returning ready_at into ready;
  for other in select person_id from app.membership where household_id = home and person_id <> me and approved_at is not null and left_at is null loop
    perform app.notify(other, jsonb_build_object('code', 'ownership_claimed', 'home', home, 'person', me, 'on', ready));
  end loop;
  return ready;
end $$;
-- Owners stop any claim by being here. A claimant can stop their own.
create function app.cancel_claim(home uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update app.ownership_claim set status = 'cancelled', decided_at = now()
    where household_id = home and status = 'waiting' and claimant_id = app.must_be_person();
  return found;
end $$;
-- For the worker. Checks everything again, because a month has passed.
create function app.finish_claims() returns int language plpgsql security definer set search_path = '' as $$
declare c record; n int := 0;
begin
  for c in select o.id, o.household_id, o.claimant_id from app.ownership_claim o
      join app.household h on h.id = o.household_id and h.deleted_at is null
      join app.membership m on m.household_id = o.household_id and m.person_id = o.claimant_id and m.approved_at is not null and m.left_at is null
      where o.status = 'waiting' and o.ready_at <= now() order by o.ready_at for update of o, h loop
    if app.owners_are_gone(c.household_id) then
      update app.ownership_claim set status = 'done', decided_at = now() where id = c.id;
      update app.membership set role = 'owner' where household_id = c.household_id and person_id = c.claimant_id;
      n := n + 1;
    end if;
    -- The new owner is active, so the other claims on this home end here.
    update app.ownership_claim set status = 'cancelled', decided_at = now() where household_id = c.household_id and status = 'waiting';
  end loop;
  return n;
end $$;
-- The old owner came back within 30 days.
create function app.take_back(home uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := app.must_be_person(); taken uuid;
begin
  if not app.i_own(home) then raise exception 'not possible' using errcode = '42501'; end if;
  update app.ownership_claim set status = 'taken_back', decided_at = now()
    where household_id = home and status = 'done' and claimant_id <> me and decided_at > now() - interval '30 days'
    returning claimant_id into taken;
  update app.membership set role = 'member' where household_id = home and person_id = taken and left_at is null;
  return taken is not null;
end $$;

-- Private things and the bin -----------------------------------------------------
-- From the personal space to a shared home, with everything under it. Never the other way,
-- because others may have seen it. Payments, notes, proofs and history all go along. Somebody
-- who wants to keep the past private shares a fresh copy instead.
create function app.share_thing(moving uuid, home uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.must_be_person(); source uuid;
begin
  select t.household_id into source from app.thing t join app.household h on h.id = t.household_id
    where t.id = moving and t.deleted_at is null and h.personal_of = me for update of t;
  if source is null or home = source or home not in (select app.my_open_households()) then
    raise exception 'not possible' using errcode = '42501';
  end if;
  -- What was thrown away in private must not appear in front of others.
  if exists (select from app.schedule s where s.thing_id = moving and s.deleted_at is not null)
    or exists (select from app.entry e where e.thing_id = moving and e.deleted_at is not null)
    or exists (select from app.file f left join app.entry e on e.id = f.entry_id where (f.thing_id = moving or e.thing_id = moving) and f.deleted_at is not null) then
    raise exception 'empty the bin first' using errcode = '23514', constraint = 'bin_not_empty';
  end if;
  set constraints all deferred;
  update app.schedule s set assignee_id = null, backup_id = null where s.thing_id = moving;
  update app.occurrence o set claimed_by = null from app.schedule s where o.schedule_id = s.id and s.thing_id = moving;
  update app.entry e set paid_by = null where e.thing_id = moving;
  update app.thing set household_id = home where id = moving;
  set constraints all immediate;
  update app.event set household_id = home where household_id = source and (object_type, object_id) in (
      select 'thing', moving union all select 'schedule', s.id from app.schedule s where s.thing_id = moving
      union all select 'occurrence', o.id from app.occurrence o join app.schedule s on s.id = o.schedule_id where s.thing_id = moving
      union all select 'entry', e.id from app.entry e where e.thing_id = moving
      union all select 'file', f.id from app.file f left join app.entry e on e.id = f.entry_id where f.thing_id = moving or e.thing_id = moving);
  insert into app.event (household_id, person_id, action, object_type, object_id, after)
    values (source, me, 'update', 'thing', moving, '{"moved": "away"}'), (home, me, 'update', 'thing', moving, '{"moved": "here"}');
end $$;
-- "Hapus sekarang": an owner only, and only from the bin. The worker does the rest.
create function app.empty_bin(what uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform app.must_be_person();
  update app.thing set deleted_at = '-infinity' where id = what and deleted_at is not null and household_id in (select app.my_open_households()) and app.i_own(household_id) and not app.took_over_recently(household_id);
  if found then return true; end if;
  update app.schedule set deleted_at = '-infinity' where id = what and deleted_at is not null and household_id in (select app.my_open_households()) and app.i_own(household_id) and not app.took_over_recently(household_id);
  if found then return true; end if;
  update app.entry set deleted_at = '-infinity' where id = what and deleted_at is not null and household_id in (select app.my_open_households()) and app.i_own(household_id) and not app.took_over_recently(household_id);
  if found then return true; end if;
  update app.file set deleted_at = '-infinity' where id = what and deleted_at is not null and household_id in (select app.my_open_households()) and app.i_own(household_id) and not app.took_over_recently(household_id);
  return found;
end $$;
create function app.file_is_ready(what uuid, real_type text, real_bytes int) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update app.file set status = 'ready', media_type = real_type, bytes = real_bytes
    where id = what and status = 'waiting' and uploaded_by = app.must_be_person() and household_id in (select app.my_open_households());
  return found;
end $$;

-- Accounts and channels ----------------------------------------------------------
create function app.new_person() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into app.person_setting (person_id) values (new.id);
  insert into app.channel (person_id, kind) values (new.id, 'email');  -- the address stays with the sign-in library
  return null;
end $$;
-- Stops everything at once. The worker erases, see data-model.md.
create function app.erase_me() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.person_id();
begin
  if me is null or app.connection_id() is not null then raise exception 'only a signed-in person' using errcode = '42501'; end if;
  update app.person_setting set erase_requested_at = now() where person_id = me;
  -- Fails with household_needs_owner when others would be left without an owner.
  update app.membership m set left_at = now() from app.household h
    where h.id = m.household_id and h.personal_of is null and m.person_id = me and m.left_at is null;
  update app.ai_connection set revoked_at = now() where person_id = me and revoked_at is null;
  delete from app.telegram_link where person_id = me;  -- first, because a link in use holds this row
  delete from app.channel where person_id = me;
end $$;
-- A browser belongs to whoever is signed in there now.
create function app.turn_on_push(address_hash text, push_address jsonb, name text) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := app.must_be_person(); made uuid;
begin
  update app.channel set address = push_address, label = name, status = 'on'
    where kind = 'push' and external_id = address_hash and person_id = me returning id into made;
  if found then return made; end if;
  delete from app.channel where kind = 'push' and external_id = address_hash;
  insert into app.channel (person_id, kind, external_id, address, label) values (me, 'push', address_hash, push_address, name) returning id into made;
  return made;
end $$;
-- The bot asks "connect to the account of S…?" before it uses the link.
create function app.telegram_link_name(hash bytea) returns text language sql stable security definer set search_path = '' as $$
  select left(p.name, 1) || '…' from app.telegram_link l join app.person p on p.id = l.person_id where l.token_hash = hash and l.expires_at > now()
$$;
-- Null: the link is old. False: this Telegram account belongs to somebody else already.
create function app.use_telegram_link(hash bytea, telegram_user text, chat jsonb) returns boolean language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  select person_id into who from app.telegram_link where token_hash = hash and expires_at > now() for update;
  if who is null or exists (select from app.person_setting where person_id = who and erase_requested_at is not null) then return null; end if;
  if exists (select from app.channel where kind = 'telegram' and external_id = telegram_user and person_id <> who) then return false; end if;
  delete from app.telegram_link where person_id = who;
  delete from app.channel where kind = 'telegram' and person_id = who;
  insert into app.channel (person_id, kind, external_id, address) values (who, 'telegram', telegram_user, chat);
  return true;
end $$;
create function app.person_for_telegram(telegram_user text) returns uuid language sql stable security definer set search_path = '' as $$
  select person_id from app.channel where kind = 'telegram' and external_id = telegram_user and status <> 'off'
$$;
-- For "logout" in the CLI.
create function app.disconnect_me() returns void language sql security definer set search_path = '' as $$
  update app.ai_connection set revoked_at = now() where id = app.connection_id() and person_id = app.person_id() and revoked_at is null
$$;

-- Triggers -----------------------------------------------------------------------
-- Fills in what a caller must not choose. Runs for the web and the AI login, which may name
-- these columns in an insert (Drizzle always lists all of them) but never decide them.
create function app.stamp() returns trigger language plpgsql as $$
declare row jsonb := to_jsonb(new); was jsonb; fixed jsonb := '{}'; k text;
begin
  if tg_op = 'INSERT' then
    foreach k in array array['deleted_at', 'archived_at', 'revoked_at', 'withdrawn_at', 'accepted_by', 'erased_at', 'decided_by', 'decided_at',
                             'settled_by', 'copied_at', 'snapshot', 'provider_id', 'last_used_at'] loop
      if row ? k then fixed := fixed || jsonb_build_object(k, null); end if;
    end loop;
    foreach k in array array['created_at', 'given_at'] loop
      if row ? k then fixed := fixed || jsonb_build_object(k, now()); end if;
    end loop;
    foreach k in array array['created_by', 'uploaded_by'] loop
      if row ? k then fixed := fixed || jsonb_build_object(k, app.person_id()); end if;
    end loop;
    if row ? 'version' then fixed := fixed || '{"version": 1}'; end if;
    fixed := fixed || case tg_table_name
      when 'file' then jsonb_build_object('status', 'waiting', 'storage_key', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
      when 'invitation' then jsonb_build_object('expires_at', now() + interval '7 days')
      when 'deletion_request' then jsonb_build_object('status', 'waiting', 'expires_at', now() + interval '30 minutes')
      when 'telegram_link' then jsonb_build_object('expires_at', now() + interval '10 minutes')
      when 'export' then jsonb_build_object('status', 'waiting', 'storage_key', null, 'expires_at', now() + interval '30 days')
      when 'channel' then jsonb_build_object('status', 'on')
      else '{}' end;
  else
    was := to_jsonb(old);
    if row ? 'version' then fixed := fixed || jsonb_build_object('version', (was ->> 'version')::int + 1); end if;
    -- The bin starts counting now, whatever date was asked for.
    foreach k in array array['deleted_at', 'archived_at'] loop
      if row ->> k is not null then fixed := fixed || jsonb_build_object(k, coalesce(was -> k, 'null')); end if;
      if row ->> k is not null and was ->> k is null then fixed := fixed || jsonb_build_object(k, now()); end if;
    end loop;
    -- These never go back.
    foreach k in array array['revoked_at', 'withdrawn_at'] loop
      if row ? k and was ->> k is not null then fixed := fixed || jsonb_build_object(k, was -> k);
      elsif row ->> k is not null then fixed := fixed || jsonb_build_object(k, now()); end if;
    end loop;
    if tg_table_name = 'occurrence' then
      fixed := fixed || jsonb_build_object('settled_by', case
        when row ->> 'status' = was ->> 'status' then was -> 'settled_by'
        when row ->> 'status' in ('done', 'skipped') then to_jsonb(app.person_id()) end);
    elsif tg_table_name = 'deletion_request' then
      fixed := fixed || jsonb_build_object('decided_by', app.person_id(), 'decided_at', now());
    end if;
  end if;
  return jsonb_populate_record(new, fixed);
end $$;
create function app.record_event() returns trigger language plpgsql security definer set search_path = '' as $$
declare a jsonb := to_jsonb(new) - 'storage_key'; b jsonb; home uuid; object uuid;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(o.key, o.value), jsonb_object_agg(o.key, a -> o.key) into b, a
      from jsonb_each(to_jsonb(old) - 'storage_key') o where o.value is distinct from to_jsonb(new) -> o.key and o.key <> 'version';
    if b is null then return null; end if;
    if tg_table_name <> 'household' and b ? 'household_id' then return null; end if;  -- share_thing writes this one
  end if;
  home := (to_jsonb(new) ->> case when tg_table_name = 'household' then 'id' else 'household_id' end)::uuid;
  object := (to_jsonb(new) ->> case when tg_table_name = 'membership' then 'person_id' else 'id' end)::uuid;
  if not exists (select from app.household where id = home) then return null; end if;  -- being erased
  insert into app.event (household_id, person_id, connection_id, action, object_type, object_id, before, after)
    values (home, app.person_id(), app.connection_id(), lower(tg_op), tg_table_name, object, b, a);
  return null;
end $$;
create function app.write_journal() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into app.journal (kind, object) values (tg_argv[0], jsonb_build_object('id', new.id));
  return null;
end $$;

-- What is erased also leaves the history, in every household it was in.
create function app.forget_events() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from app.event where object_id = old.id and object_type = tg_table_name;
  return null;
end $$;

create trigger new_person after insert on app.person for each row execute function app.new_person();
create trigger guard before update on app.membership for each row when (current_user = 'app_web') execute function app.guard_membership();
create trigger last_day before update on app.membership for each row execute function app.keep_last_day();
create trigger after_change after update on app.membership for each row execute function app.after_membership();
create trigger journal after update of revoked_at on app.ai_connection for each row
  when (old.revoked_at is null and new.revoked_at is not null) execute function app.write_journal('disconnect');
create trigger journal after update of withdrawn_at on app.consent for each row
  when (old.withdrawn_at is null and new.withdrawn_at is not null) execute function app.write_journal('withdraw');
do $$ declare t text; begin
  foreach t in array array['household', 'thing', 'schedule', 'occurrence', 'entry', 'file', 'person', 'consent', 'invitation', 'channel',
                           'ai_connection', 'deletion_request', 'export', 'telegram_link'] loop
    execute format($f$create trigger stamp before insert or update on app.%I for each row
      when (current_user in ('app_web', 'app_ai', 'app_auth')) execute function app.stamp()$f$, t);
  end loop;
  foreach t in array array['household', 'membership', 'thing', 'schedule', 'occurrence', 'entry', 'file'] loop
    execute format('create trigger history after insert or update on app.%I for each row execute function app.record_event()', t);
  end loop;
  foreach t in array array['thing', 'schedule', 'occurrence', 'entry', 'file'] loop
    execute format('create trigger forget after delete on app.%I for each row execute function app.forget_events()', t);
  end loop;
end $$;

-- What the functions above may touch, and nothing else.
grant usage on schema app to app_definer, app_web, app_ai, app_auth, app_worker, app_backup;
grant select, insert, update on app.household, app.membership, app.invitation, app.thing, app.schedule, app.occurrence, app.entry, app.file,
  app.ai_connection, app.ownership_claim, app.person_setting to app_definer;
grant select, insert, update, delete on app.channel to app_definer;
grant select, update, delete on app.telegram_link to app_definer;
grant select, insert on app.event, app.delivery to app_definer;
grant update (notice, read_at, send_at) on app.delivery to app_definer;
grant delete, update (household_id) on app.event to app_definer;
grant select on app.person to app_definer;
grant insert on app.export, app.journal to app_definer;
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.prosecdef loop
    execute format('alter function %s owner to app_definer', f);
    execute format('revoke execute on function %s from public', f);
  end loop;
end $$;
grant execute on function app.my_households(), app.my_open_households(), app.i_own(uuid), app.people_near_me(), app.send_test(uuid),
  app.personal_space(), app.create_household(text, text), app.accept_invitation(bytea), app.approve_member(uuid, uuid),
  app.can_remove_owner(uuid, uuid), app.took_over_recently(uuid), app.turn_on_push(text, jsonb, text), app.telegram_link_name(bytea), app.close_household(uuid, boolean), app.reopen_household(uuid), app.i_am_here(),
  app.claim_ownership(uuid), app.cancel_claim(uuid), app.take_back(uuid), app.share_thing(uuid, uuid), app.empty_bin(uuid),
  app.file_is_ready(uuid, text, int), app.erase_me(), app.use_telegram_link(bytea, text, jsonb), app.person_for_telegram(text) to app_web;
grant execute on function app.ai_household(boolean), app.disconnect_me(), app.i_am_here() to app_ai;
grant execute on function app.finish_claims(), app.notify(uuid, jsonb), app.household_snapshot(uuid) to app_worker;

-- Walls --------------------------------------------------------------------------
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('create policy worker on app.%I to app_worker using (true) with check (true)', t);
  end loop;
  -- Shared by everybody at home.
  foreach t in array array['thing', 'schedule', 'occurrence', 'entry', 'file'] loop
    execute format('create policy web on app.%I for select to app_web using (household_id in (select app.my_households()))', t);
    execute format('create policy web_add on app.%I for insert to app_web with check (household_id in (select app.my_open_households()))', t);
    execute format('create policy web_edit on app.%I for update to app_web using (household_id in (select app.my_open_households()))', t);
    execute format('create policy ai_read on app.%I for select to app_ai using (household_id = (select app.ai_household(false)))', t);
    execute format('create policy ai_add on app.%I for insert to app_ai with check (household_id = (select app.ai_household(true)))', t);
    execute format('create policy ai_edit on app.%I for update to app_ai using (household_id = (select app.ai_household(true)))', t);
  end loop;
end $$;
-- An AI sees nothing that is in the bin, nor anything under it, nor its history.
create policy ai_no_bin on app.thing      as restrictive to app_ai using (deleted_at is null);
create policy ai_no_bin on app.schedule   as restrictive to app_ai using (deleted_at is null and exists (select from app.thing t where t.id = thing_id));
create policy ai_no_bin on app.occurrence as restrictive to app_ai using (exists (select from app.schedule s where s.id = schedule_id));
create policy ai_no_bin on app.entry      as restrictive to app_ai using (deleted_at is null and exists (select from app.thing t where t.id = thing_id));
create policy ai_no_bin on app.file       as restrictive to app_ai using (deleted_at is null
  and (thing_id is null or exists (select from app.thing t where t.id = thing_id)) and (entry_id is null or exists (select from app.entry e where e.id = entry_id)));
create policy ai_read on app.event for select to app_ai using (household_id = (select app.ai_household(false)) and case object_type
  when 'thing' then exists (select from app.thing x where x.id = object_id)
  when 'schedule' then exists (select from app.schedule x where x.id = object_id)
  when 'occurrence' then exists (select from app.occurrence x where x.id = object_id)
  when 'entry' then exists (select from app.entry x where x.id = object_id)
  else false end);
create policy web on app.event for select to app_web using (household_id in (select app.my_households()));

create policy web on app.deletion_request for select to app_web using (household_id in (select app.my_households()));
create policy web_edit on app.deletion_request for update to app_web
  using (status = 'waiting' and expires_at > now() and household_id in (select app.my_open_households())) with check (status <> 'waiting');
create policy ai_read on app.deletion_request for select to app_ai using (connection_id = app.connection_id() and household_id = (select app.ai_household(false)));
create policy ai_ask on app.deletion_request for insert to app_ai
  with check (household_id = (select app.ai_household(true)) and connection_id = app.connection_id());

create policy web on app.household for select to app_web using (id in (select app.my_households()));
create policy web_edit on app.household for update to app_web using (app.i_own(id) and deleted_at is null);
create policy ai_read on app.household for select to app_ai using (id = (select app.ai_household(false)));
create policy web on app.membership for select to app_web using (household_id in (select app.my_households()) or person_id = app.person_id());
create policy web_edit on app.membership for update to app_web using (person_id = app.person_id() or app.i_own(household_id));
create policy ai_read on app.membership for select to app_ai using (household_id = (select app.ai_household(false)));
create policy web on app.invitation for select to app_web using (app.i_own(household_id));
create policy web_edit on app.invitation for update to app_web using (app.i_own(household_id));
create policy web_add on app.invitation for insert to app_web with check (app.i_own(household_id) and created_by = app.person_id()
  and exists (select from app.household h where h.id = household_id and h.personal_of is null and h.deleted_at is null));
create policy web on app.person for select to app_web using (id in (select app.people_near_me()));
create policy web_add on app.person for insert to app_web with check (id = app.person_id());
create policy web_edit on app.person for update to app_web using (id = app.person_id());
create policy ai_read on app.person for select to app_ai
  using (id in (select m.person_id from app.membership m where m.household_id = (select app.ai_household(false))));
create policy web on app.person_setting to app_web using (person_id = app.person_id());
create policy web on app.consent to app_web using (person_id = app.person_id());
create policy web on app.ownership_claim for select to app_web using (household_id in (select app.my_households()));
create policy web on app.export to app_web using (person_id = app.person_id())
  with check (person_id = app.person_id() and household_id in (select app.my_households()));
create policy web on app.channel for select to app_web using (person_id = app.person_id());
create policy web_edit on app.channel for update to app_web using (person_id = app.person_id());
create policy web_away on app.channel for delete to app_web using (person_id = app.person_id() and kind <> 'email');
create policy web on app.telegram_link for insert to app_web with check (person_id = app.person_id());
create policy web on app.telegram_update for insert to app_web with check (true);
create policy web on app.delivery to app_web using (person_id = app.person_id());
create policy web on app.delivery_item for select to app_web
  using (exists (select from app.delivery d where d.id = delivery_id) and exists (select from app.occurrence o where o.id = occurrence_id));
create policy web on app.ai_connection for select to app_web using (person_id = app.person_id() or app.i_own(household_id));
create policy web_off on app.ai_connection for update to app_web using (person_id = app.person_id() or app.i_own(household_id)) with check (revoked_at is not null);
create policy web on app.server_key for select to app_web using (true);
create policy limits on app.rate_limit to app_web, app_auth, app_ai using (true) with check (true);
-- The sign-in library asks which homes a person can choose, and keeps connections.
create policy sign_in on app.membership for select to app_auth using (approved_at is not null and left_at is null);
create policy sign_in on app.household for select to app_auth using (deleted_at is null);
create policy sign_in on app.ai_connection to app_auth using (true);

-- What each role may do ----------------------------------------------------------
-- Nobody but the worker deletes, except channels of one's own.
grant select on app.person, app.household, app.membership, app.thing, app.schedule, app.occurrence, app.entry,
  app.event, app.deletion_request to app_web, app_ai;
grant select on app.person_setting, app.consent, app.invitation, app.channel, app.delivery, app.delivery_item, app.ai_connection,
  app.ownership_claim, app.export, app.file to app_web;
-- An AI learns that a proof exists, not its name and not where it is stored.
grant select (id, household_id, thing_id, entry_id, deleted_at) on app.file to app_ai;
grant select (name, public) on app.server_key to app_web;
grant insert on app.thing, app.schedule, app.occurrence, app.entry to app_web, app_ai;
grant insert on app.file, app.person, app.consent, app.invitation, app.telegram_link, app.telegram_update, app.export to app_web;
grant insert on app.deletion_request to app_ai;
do $$ declare t text; edits text; begin
  foreach t in array array['thing', 'schedule', 'occurrence', 'entry'] loop
    select string_agg(quote_ident(column_name), ', ') into edits from information_schema.columns
      where table_schema = 'app' and table_name = t and column_name not in ('id', 'household_id', 'client_id', 'created_at', 'created_by',
        'version', 'settled_by', 'deleted_at', 'archived_at');
    execute format('grant update (%s) on app.%I to app_web, app_ai', edits, t);
  end loop;
end $$;
grant update (deleted_at) on app.thing, app.schedule, app.entry to app_web;
grant update (archived_at) on app.thing to app_web;
grant update (name, thing_id, entry_id, deleted_at) on app.file to app_web;
grant update (name, time_zone, successor_id) on app.household to app_web;
grant update (role, muted, left_at) on app.membership to app_web;
grant update (name) on app.person to app_web;
grant update (locale, time_zone, remind_at, tour) on app.person_setting to app_web;
grant update (withdrawn_at) on app.consent to app_web;
grant update (revoked_at) on app.invitation, app.ai_connection to app_web;
grant update (label, status), delete on app.channel to app_web;
grant update (read_at) on app.delivery to app_web;
grant update (status) on app.deletion_request to app_web;
grant select, insert, update (hits) on app.rate_limit to app_web, app_auth, app_ai;
grant select on app.membership, app.household to app_auth;
grant select, insert, update (last_used_at, revoked_at) on app.ai_connection to app_auth;
grant select, insert, update, delete on all tables in schema app to app_worker;
revoke insert, update on app.event from app_worker;  -- only the trigger writes history
grant usage on schema auth to app_auth, app_worker, app_backup;
grant select on all tables in schema app to app_backup;
