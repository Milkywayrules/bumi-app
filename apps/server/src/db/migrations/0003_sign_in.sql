-- Who can sign in, and where they are signed in. Only the login app_auth opens these tables,
-- so a mistake in a command cannot show an address, a code or a session.

create table auth."user" (
  id             uuid primary key default uuidv7(),  -- app.person gets the same id
  email          text not null unique check (email = lower(email) and length(email) <= 254),
  email_verified boolean not null default false,
  name           text not null default '',           -- the library asks for it. The real one is in app.person
  image          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create table auth.session (
  id         uuid primary key default uuidv7(),
  user_id    uuid not null references auth."user" on delete cascade,
  token      text not null unique,
  expires_at timestamptz not null,
  ip_address text check (ip_address = ''),           -- the library asks for it. We do not keep it
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on auth.session (user_id);
-- The library does not start without these two. They stay empty until somebody can sign in with
-- another account, such as Google, and until AI apps can connect.
create table auth.account (
  id                       uuid primary key default uuidv7(),
  account_id               text not null,
  provider_id              text not null,
  user_id                  uuid not null references auth."user" on delete cascade,
  access_token             text,
  refresh_token            text,
  id_token                 text,
  access_token_expires_at  timestamptz,
  refresh_token_expires_at timestamptz,
  scope                    text,
  password                 text,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index on auth.account (user_id);
create table auth.verification (
  id         uuid primary key default uuidv7(),
  identifier text not null,
  value      text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on auth.verification (identifier);

-- One code for one browser. A stranger who asks for the same address gets a code of their own,
-- and can neither use up the tries of this one nor replace it.
create table auth.code (
  browser    bytea primary key,                      -- HMAC of the cookie of that browser
  email      text not null,
  code       bytea not null,                         -- HMAC
  tries      int not null default 0,
  expires_at timestamptz not null default now() + interval '10 minutes'
);

grant select, insert, update, delete on all tables in schema auth to app_auth;
-- The worker sends email, clears away what is over, and erases an account.
grant select (id, email) on auth."user" to app_worker;
grant select (expires_at) on auth.session, auth.code to app_worker;
grant delete on auth."user", auth.session, auth.code to app_worker;
grant select on all tables in schema auth to app_backup;
