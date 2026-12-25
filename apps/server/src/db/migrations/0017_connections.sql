-- Programs that a person lets in: the command line tool, and later AI apps. The sign-in library keeps
-- these tables, and app.ai_connection says which home a key opens. A key without a connection opens nothing.

create table auth.oauth_client (
  id                                  uuid primary key default uuidv7(),
  client_id                           text not null unique,
  client_secret                       text,
  client_discovery_id                 text,
  disabled                            boolean default false,
  skip_consent                        boolean,
  enable_end_session                  boolean,
  subject_type                        text,
  scopes                              text[],
  client_credentials_scopes           text[] default '{}',
  user_id                             uuid references auth."user" on delete cascade,
  created_at                          timestamptz default now(),
  updated_at                          timestamptz default now(),
  name                                text,
  uri                                 text,
  icon                                text,
  contacts                            text[],
  tos                                 text,
  policy                              text,
  software_id                         text,
  software_version                    text,
  software_statement                  text,
  redirect_uris                       text[] not null,
  post_logout_redirect_uris           text[],
  backchannel_logout_uri              text,
  backchannel_logout_session_required boolean,
  token_endpoint_auth_method          text,
  application_type                    text,
  jwks                                text,
  jwks_uri                            text,
  grant_types                         text[],
  response_types                      text[],
  require_pkce                        boolean,
  dpop_bound_access_tokens            boolean default false,
  reference_id                        text,
  metadata                            jsonb
);
-- Our own command line tool. It has no secret, because everybody can read what is in it.
insert into auth.oauth_client
  (client_id, redirect_uris, scopes, grant_types, response_types, token_endpoint_auth_method, application_type, require_pkce)
values
  ('cli', '{http://127.0.0.1/return}', '{read,write,offline_access}', '{authorization_code,refresh_token}', '{code}', 'none', 'native', true);

-- What a key can open. The server adds its own address at the first start.
create table auth.oauth_resource (
  id                                uuid primary key default uuidv7(),
  identifier                        text not null unique,
  name                              text not null,
  access_token_ttl                  int,
  refresh_token_ttl                 int,
  signing_algorithm                 text,
  signing_key_id                    text,
  allowed_scopes                    text[],
  custom_claims                     jsonb,
  dpop_bound_access_tokens_required boolean default false,
  disabled                          boolean default false,
  created_at                        timestamptz default now(),
  updated_at                        timestamptz default now(),
  policy_version                    int default 1,
  metadata                          jsonb
);
create table auth.oauth_client_resource (
  id          uuid primary key default uuidv7(),
  client_id   text not null references auth.oauth_client (client_id) on delete cascade,
  resource_id text not null references auth.oauth_resource (identifier) on delete cascade,
  metadata    jsonb,
  created_at  timestamptz default now(),
  unique (client_id, resource_id)
);
create index on auth.oauth_client_resource (resource_id);

-- The keys themselves are never here, only what our secret makes of them. For a program whose line broke, the
-- answer with the newest keys stays for a moment, encrypted. The worker clears it away.
create table auth.oauth_refresh_token (
  id                         uuid primary key default uuidv7(),
  token                      text not null unique,
  client_id                  text not null references auth.oauth_client (client_id) on delete cascade,
  session_id                 uuid references auth.session on delete set null,
  user_id                    uuid not null references auth."user" on delete cascade,
  reference_id               uuid not null,         -- the connection
  authorization_code_id      text,
  resources                  text[],
  requested_user_info_claims text[],
  expires_at                 timestamptz not null,
  created_at                 timestamptz not null default now(),
  revoked                    timestamptz,
  rotated_at                 timestamptz,
  rotation_replay_response   text,
  rotation_replay_expires_at timestamptz,
  auth_time                  timestamptz,
  confirmation               jsonb,
  scopes                     text[] not null
);
create index on auth.oauth_refresh_token (client_id);
create index on auth.oauth_refresh_token (session_id);
create index on auth.oauth_refresh_token (user_id);
create index on auth.oauth_refresh_token (reference_id);
create index on auth.oauth_refresh_token (authorization_code_id);

create table auth.oauth_access_token (
  id                         uuid primary key default uuidv7(),
  token                      text not null unique,
  client_id                  text not null references auth.oauth_client (client_id) on delete cascade,
  session_id                 uuid references auth.session on delete set null,
  user_id                    uuid not null references auth."user" on delete cascade,
  reference_id               uuid not null,
  authorization_code_id      text,
  resources                  text[],
  requested_user_info_claims text[],
  refresh_id                 uuid references auth.oauth_refresh_token on delete cascade,
  expires_at                 timestamptz not null,
  created_at                 timestamptz not null default now(),
  revoked                    timestamptz,
  confirmation               jsonb,
  scopes                     text[] not null
);
create index on auth.oauth_access_token (client_id);
create index on auth.oauth_access_token (session_id);
create index on auth.oauth_access_token (user_id);
create index on auth.oauth_access_token (reference_id);
create index on auth.oauth_access_token (authorization_code_id);
create index on auth.oauth_access_token (refresh_id);

create table auth.oauth_consent (
  id                         uuid primary key default uuidv7(),
  client_id                  text not null references auth.oauth_client (client_id) on delete cascade,
  user_id                    uuid not null references auth."user" on delete cascade,
  reference_id               uuid not null,
  resources                  text[],
  requested_user_info_claims text[],
  scopes                     text[] not null,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);
create index on auth.oauth_consent (client_id);
create index on auth.oauth_consent (user_id);
create index on auth.oauth_consent (reference_id);

-- The library does not start without it. It stays empty until a program can prove itself with a key of its own.
create table auth.oauth_client_assertion (
  id         text primary key,
  expires_at timestamptz not null
);

grant select, insert, update, delete on auth.oauth_client, auth.oauth_resource, auth.oauth_client_resource,
  auth.oauth_refresh_token, auth.oauth_access_token, auth.oauth_consent, auth.oauth_client_assertion to app_auth;
-- The worker clears away what is over, and never sees a key.
grant select (reference_id, expires_at), delete on auth.oauth_refresh_token, auth.oauth_access_token to app_worker;
grant select (rotation_replay_expires_at), update (rotation_replay_response) on auth.oauth_refresh_token to app_worker;
grant select (reference_id), delete on auth.oauth_consent to app_worker;
grant select (expires_at), delete on auth.verification to app_worker;
grant select on auth.oauth_client, auth.oauth_resource, auth.oauth_client_resource,
  auth.oauth_refresh_token, auth.oauth_access_token, auth.oauth_consent, auth.oauth_client_assertion to app_backup;

-- A program hears that its home is closing, and not that its key is wrong.
drop policy sign_in on app.household;
create policy sign_in on app.household for select to app_auth using (true);
