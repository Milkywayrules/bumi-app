// What Drizzle knows about the tables: names, types and which values a column takes. The migrations are
// the source, and test/tables.test.ts compares the two. Keys, walls and triggers stand only there.
import {
  consentTopics,
  entryKinds,
  everyUnits,
  fileTypes,
  homeTimeZones,
  iconPacks,
  locales,
  roles,
  scheduleModes,
  thingKinds,
} from "@app/contract";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  customType,
  date,
  integer,
  jsonb,
  pgSchema,
  text,
  time,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const app = pgSchema("app");

// Only says that the database fills this column in when we leave it out. What it fills in stands there.
const ours = sql`default`;
const newId = () => uuid("id").primaryKey().default(ours);
const moment = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
/** Text such as 2027-01-20, because a day has no time and no zone. */
const day = (name: string) => date(name, { mode: "string" });
/** The contract allows far less than what a JavaScript number holds exactly. */
const amount = (name: string) => bigint(name, { mode: "number" });
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

export const people = app.table("person", {
  id: uuid("id").primaryKey(),
  name: text("name"),
  createdAt: moment("created_at").notNull().default(ours),
  erasedAt: moment("erased_at"),
});

export const personSettings = app.table("person_setting", {
  personId: uuid("person_id").primaryKey(),
  locale: text("locale", { enum: locales }).notNull().default("id"),
  timeZone: text("time_zone").notNull().default(ours),
  remindAt: time("remind_at").notNull().default(ours),
  tour: jsonb("tour").notNull().default(ours),
  lastActiveAt: moment("last_active_at").notNull().default(ours),
  eraseRequestedAt: moment("erase_requested_at"),
  iconPack: text("icon_pack", { enum: iconPacks }).notNull().default("3d"),
  /** Null is the official logo. */
  logo: jsonb("logo"),
  logoExtra: text("logo_extra"),
  logoExtraUntil: day("logo_extra_until"),
});

export const consents = app.table("consent", {
  id: newId(),
  personId: uuid("person_id").notNull(),
  topic: text("topic", { enum: consentTopics }).notNull(),
  textVersion: text("text_version").notNull(),
  givenAt: moment("given_at").notNull().default(ours),
  withdrawnAt: moment("withdrawn_at"),
});

export const households = app.table("household", {
  id: newId(),
  personalOf: uuid("personal_of"),
  name: text("name").notNull(),
  timeZone: text("time_zone", { enum: homeTimeZones }).notNull().default(ours),
  version: integer("version").notNull().default(1),
  createdAt: moment("created_at").notNull().default(ours),
  successorId: uuid("successor_id"),
  deletedAt: moment("deleted_at"),
  eraseAfter: moment("erase_after"),
});

export const memberships = app.table("membership", {
  householdId: uuid("household_id").notNull(),
  personId: uuid("person_id").notNull(),
  role: text("role", { enum: roles }).notNull(),
  muted: boolean("muted").notNull().default(false),
  joinedAt: moment("joined_at").notNull().default(ours),
  approvedAt: moment("approved_at"),
  leftAt: moment("left_at"),
  ownerSince: moment("owner_since"),
  wasHomeUntil: moment("was_home_until"),
});

export const invitations = app.table("invitation", {
  id: newId(),
  householdId: uuid("household_id").notNull(),
  tokenHash: bytea("token_hash").notNull(),
  createdBy: uuid("created_by").notNull(),
  expiresAt: moment("expires_at").notNull().default(ours),
  acceptedBy: uuid("accepted_by"),
  revokedAt: moment("revoked_at"),
});

export const ownershipClaims = app.table("ownership_claim", {
  id: newId(),
  householdId: uuid("household_id").notNull(),
  claimantId: uuid("claimant_id").notNull(),
  readyAt: moment("ready_at").notNull(),
  status: text("status", { enum: ["waiting", "cancelled", "done", "taken_back"] })
    .notNull()
    .default("waiting"),
  createdAt: moment("created_at").notNull().default(ours),
  decidedAt: moment("decided_at"),
});

export const downloads = app.table("export", {
  id: newId(),
  personId: uuid("person_id").notNull(),
  householdId: uuid("household_id").notNull(),
  status: text("status", { enum: ["waiting", "ready", "failed", "gone"] })
    .notNull()
    .default("waiting"),
  snapshot: jsonb("snapshot"),
  storageKey: text("storage_key"),
  createdAt: moment("created_at").notNull().default(ours),
  homeName: text("home_name"),
  bytes: bigint("bytes", { mode: "number" }),
  attempts: integer("attempts").notNull().default(0),
  tryAt: moment("try_at").notNull().default(ours),
  expiresAt: moment("expires_at").notNull().default(ours),
});

export const things = app.table("thing", {
  id: newId(),
  householdId: uuid("household_id").notNull(),
  clientId: uuid("client_id").notNull().default(ours),
  kind: text("kind", { enum: thingKinds }).notNull(),
  template: text("template"),
  name: text("name").notNull(),
  forWhom: text("for_whom"),
  details: jsonb("details").notNull().default(ours),
  note: text("note"),
  createdBy: uuid("created_by"),
  version: integer("version").notNull().default(1),
  createdAt: moment("created_at").notNull().default(ours),
  archivedAt: moment("archived_at"),
  deletedAt: moment("deleted_at"),
});

export const schedules = app.table("schedule", {
  id: newId(),
  householdId: uuid("household_id").notNull(),
  thingId: uuid("thing_id").notNull(),
  clientId: uuid("client_id").notNull().default(ours),
  title: text("title").notNull(),
  template: text("template"),
  mode: text("mode", { enum: scheduleModes }).notNull(),
  everyN: integer("every_n"),
  everyUnit: text("every_unit", { enum: everyUnits }),
  anchorDate: day("anchor_date"),
  everyKm: integer("every_km"),
  anchorKm: integer("anchor_km"),
  endsOn: day("ends_on"),
  expectedIdr: amount("expected_idr"),
  remindDays: integer("remind_days").array().notNull().default(ours),
  thenWeekly: boolean("then_weekly").notNull().default(false),
  assigneeId: uuid("assignee_id"),
  backupId: uuid("backup_id"),
  createdBy: uuid("created_by"),
  ruleVersion: integer("rule_version").notNull().default(1),
  version: integer("version").notNull().default(1),
  createdAt: moment("created_at").notNull().default(ours),
  deletedAt: moment("deleted_at"),
});

export const occurrences = app.table("occurrence", {
  id: newId(),
  householdId: uuid("household_id").notNull(),
  scheduleId: uuid("schedule_id").notNull(),
  ruleVersion: integer("rule_version").notNull(),
  seq: integer("seq").notNull(),
  dueOn: day("due_on"),
  dueKm: integer("due_km"),
  movedTo: day("moved_to"),
  snoozedUntil: day("snoozed_until"),
  guessOn: day("guess_on"),
  needsDate: boolean("needs_date").notNull().default(false),
  billedIdr: amount("billed_idr"),
  claimedBy: uuid("claimed_by"),
  status: text("status", { enum: ["open", "done", "skipped", "replaced"] })
    .notNull()
    .default("open"),
  settledOn: day("settled_on"),
  settledBy: uuid("settled_by"),
  version: integer("version").notNull().default(1),
  createdAt: moment("created_at").notNull().default(ours),
});

export const entries = app.table("entry", {
  id: newId(),
  householdId: uuid("household_id").notNull(),
  thingId: uuid("thing_id").notNull(),
  occurrenceId: uuid("occurrence_id"),
  clientId: uuid("client_id").notNull().default(ours),
  kind: text("kind", { enum: entryKinds }).notNull(),
  happenedOn: day("happened_on").notNull(),
  amountIdr: amount("amount_idr"),
  odometerKm: integer("odometer_km"),
  quantityMilli: amount("quantity_milli"),
  quantityUnit: text("quantity_unit", { enum: ["litre", "kwh"] }),
  fullTank: boolean("full_tank"),
  paidBy: uuid("paid_by"),
  createdBy: uuid("created_by"),
  note: text("note"),
  version: integer("version").notNull().default(1),
  createdAt: moment("created_at").notNull().default(ours),
  deletedAt: moment("deleted_at"),
});

export const files = app.table("file", {
  id: newId(),
  householdId: uuid("household_id").notNull(),
  thingId: uuid("thing_id"),
  entryId: uuid("entry_id"),
  storageKey: text("storage_key").notNull().default(ours),
  name: text("name").notNull(),
  mediaType: text("media_type", { enum: fileTypes }).notNull(),
  bytes: integer("bytes").notNull(),
  status: text("status", { enum: ["waiting", "ready"] })
    .notNull()
    .default("waiting"),
  uploadedBy: uuid("uploaded_by").notNull(),
  createdAt: moment("created_at").notNull().default(ours),
  deletedAt: moment("deleted_at"),
});

export const aiConnections = app.table("ai_connection", {
  id: newId(),
  householdId: uuid("household_id").notNull(),
  personId: uuid("person_id").notNull(),
  via: text("via", { enum: ["mcp", "cli"] }).notNull(),
  oauthClient: text("oauth_client").notNull(),
  clientName: text("client_name").notNull(),
  canWrite: boolean("can_write").notNull(),
  createdAt: moment("created_at").notNull().default(ours),
  lastUsedAt: moment("last_used_at"),
  revokedAt: moment("revoked_at"),
});

export const deletionRequests = app.table("deletion_request", {
  id: newId(),
  householdId: uuid("household_id").notNull(),
  connectionId: uuid("connection_id").notNull(),
  targets: jsonb("targets").notNull(),
  reason: text("reason"),
  status: text("status", { enum: ["waiting", "confirmed", "refused", "outdated"] })
    .notNull()
    .default("waiting"),
  expiresAt: moment("expires_at").notNull().default(ours),
  decidedBy: uuid("decided_by"),
  decidedAt: moment("decided_at"),
  createdAt: moment("created_at").notNull().default(ours),
});

export const events = app.table("event", {
  id: newId(),
  householdId: uuid("household_id").notNull(),
  at: moment("at").notNull().default(ours),
  personId: uuid("person_id"),
  connectionId: uuid("connection_id"),
  changeId: text("change_id").notNull().default(ours),
  action: text("action", { enum: ["insert", "update"] }).notNull(),
  objectType: text("object_type").notNull(),
  objectId: uuid("object_id").notNull(),
  before: jsonb("before"),
  after: jsonb("after").notNull(),
});

export const channels = app.table("channel", {
  id: newId(),
  personId: uuid("person_id").notNull(),
  kind: text("kind", { enum: ["email", "push", "telegram"] }).notNull(),
  externalId: text("external_id"),
  address: jsonb("address").notNull().default(ours),
  label: text("label"),
  status: text("status", { enum: ["on", "off", "broken"] })
    .notNull()
    .default("on"),
  createdAt: moment("created_at").notNull().default(ours),
});

export const deliveries = app.table("delivery", {
  id: newId(),
  personId: uuid("person_id").notNull(),
  channelId: uuid("channel_id"),
  kind: text("kind", { enum: ["day", "notice", "test"] }).notNull(),
  slot: text("slot").notNull(),
  notice: jsonb("notice"),
  payload: jsonb("payload"),
  sendAt: moment("send_at").notNull().default(ours),
  status: text("status", { enum: ["waiting", "sending", "sent", "retry", "failed", "unknown", "cancelled"] })
    .notNull()
    .default("waiting"),
  attempts: integer("attempts").notNull().default(0),
  leaseUntil: moment("lease_until"),
  providerId: text("provider_id"),
  errorCode: text("error_code"),
  sentAt: moment("sent_at"),
  readAt: moment("read_at"),
});

export const deliveryItems = app.table("delivery_item", {
  deliveryId: uuid("delivery_id").notNull(),
  occurrenceId: uuid("occurrence_id").notNull(),
  remindOn: day("remind_on").notNull(),
});

export const telegramLinks = app.table("telegram_link", {
  tokenHash: bytea("token_hash").primaryKey(),
  personId: uuid("person_id").notNull(),
  expiresAt: moment("expires_at").notNull().default(ours),
  textVersion: text("text_version"),
});

export const telegramUpdates = app.table("telegram_update", {
  updateId: amount("update_id").primaryKey(),
  receivedAt: moment("received_at").notNull().default(ours),
});

export const serverKeys = app.table("server_key", {
  name: text("name").primaryKey(),
  public: text("public").notNull(),
  private: text("private").notNull(),
  createdAt: moment("created_at").notNull().default(ours),
});

export const rateLimits = app.table("rate_limit", {
  key: text("key").notNull(),
  since: moment("since").notNull(),
  hits: integer("hits").notNull().default(1),
});

export const journal = app.table("journal", {
  id: newId(),
  kind: text("kind", { enum: ["erase", "leave", "disconnect", "withdraw"] }).notNull(),
  object: jsonb("object").notNull(),
  at: moment("at").notNull().default(ours),
  copiedAt: moment("copied_at"),
});

const auth = pgSchema("auth");

export const users = auth.table("user", {
  id: newId(),
  email: text("email").notNull(),
  emailVerified: boolean("email_verified").notNull().default(false),
  name: text("name").notNull().default(""),
  image: text("image"),
  createdAt: moment("created_at").notNull().default(ours),
  updatedAt: moment("updated_at").notNull().default(ours),
});

export const sessions = auth.table("session", {
  id: newId(),
  userId: uuid("user_id").notNull(),
  token: text("token").notNull(),
  expiresAt: moment("expires_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: moment("created_at").notNull().default(ours),
  updatedAt: moment("updated_at").notNull().default(ours),
  freshUntil: moment("fresh_until"),
});

export const accounts = auth.table("account", {
  id: newId(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: uuid("user_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: moment("access_token_expires_at"),
  refreshTokenExpiresAt: moment("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: moment("created_at").notNull().default(ours),
  updatedAt: moment("updated_at").notNull().default(ours),
});

export const verifications = auth.table("verification", {
  id: newId(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: moment("expires_at").notNull(),
  createdAt: moment("created_at").notNull().default(ours),
  updatedAt: moment("updated_at").notNull().default(ours),
});

export const codes = auth.table("code", {
  browser: bytea("browser").primaryKey(),
  email: text("email").notNull(),
  code: bytea("code").notNull(),
  tries: integer("tries").notNull().default(0),
  expiresAt: moment("expires_at").notNull().default(ours),
});

export const oauthClients = auth.table("oauth_client", {
  id: newId(),
  clientId: text("client_id").notNull(),
  clientSecret: text("client_secret"),
  clientDiscoveryId: text("client_discovery_id"),
  disabled: boolean("disabled").default(false),
  skipConsent: boolean("skip_consent"),
  enableEndSession: boolean("enable_end_session"),
  subjectType: text("subject_type"),
  scopes: text("scopes").array(),
  clientCredentialsScopes: text("client_credentials_scopes").array().default(ours),
  userId: uuid("user_id"),
  createdAt: moment("created_at").default(ours),
  updatedAt: moment("updated_at").default(ours),
  name: text("name"),
  uri: text("uri"),
  icon: text("icon"),
  contacts: text("contacts").array(),
  tos: text("tos"),
  policy: text("policy"),
  softwareId: text("software_id"),
  softwareVersion: text("software_version"),
  softwareStatement: text("software_statement"),
  redirectUris: text("redirect_uris").array().notNull(),
  postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
  backchannelLogoutUri: text("backchannel_logout_uri"),
  backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
  tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
  applicationType: text("application_type"),
  jwks: text("jwks"),
  jwksUri: text("jwks_uri"),
  grantTypes: text("grant_types").array(),
  responseTypes: text("response_types").array(),
  requirePkce: boolean("require_pkce"),
  dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").default(false),
  referenceId: text("reference_id"),
  metadata: jsonb("metadata"),
});

export const oauthResources = auth.table("oauth_resource", {
  id: newId(),
  identifier: text("identifier").notNull(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes").array(),
  customClaims: jsonb("custom_claims"),
  dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required").default(false),
  disabled: boolean("disabled").default(false),
  createdAt: moment("created_at").default(ours),
  updatedAt: moment("updated_at").default(ours),
  policyVersion: integer("policy_version").default(1),
  metadata: jsonb("metadata"),
});

export const oauthClientResources = auth.table("oauth_client_resource", {
  id: newId(),
  clientId: text("client_id").notNull(),
  resourceId: text("resource_id").notNull(),
  metadata: jsonb("metadata"),
  createdAt: moment("created_at").default(ours),
});

export const oauthRefreshTokens = auth.table("oauth_refresh_token", {
  id: newId(),
  token: text("token").notNull(),
  clientId: text("client_id").notNull(),
  sessionId: uuid("session_id"),
  userId: uuid("user_id").notNull(),
  referenceId: uuid("reference_id").notNull(),
  authorizationCodeId: text("authorization_code_id"),
  resources: text("resources").array(),
  requestedUserInfoClaims: text("requested_user_info_claims").array(),
  expiresAt: moment("expires_at").notNull(),
  createdAt: moment("created_at").notNull().default(ours),
  revoked: moment("revoked"),
  rotatedAt: moment("rotated_at"),
  rotationReplayResponse: text("rotation_replay_response"),
  rotationReplayExpiresAt: moment("rotation_replay_expires_at"),
  authTime: moment("auth_time"),
  confirmation: jsonb("confirmation"),
  scopes: text("scopes").array().notNull(),
});

export const oauthAccessTokens = auth.table("oauth_access_token", {
  id: newId(),
  token: text("token").notNull(),
  clientId: text("client_id").notNull(),
  sessionId: uuid("session_id"),
  userId: uuid("user_id").notNull(),
  referenceId: uuid("reference_id").notNull(),
  authorizationCodeId: text("authorization_code_id"),
  resources: text("resources").array(),
  requestedUserInfoClaims: text("requested_user_info_claims").array(),
  refreshId: uuid("refresh_id"),
  expiresAt: moment("expires_at").notNull(),
  createdAt: moment("created_at").notNull().default(ours),
  revoked: moment("revoked"),
  confirmation: jsonb("confirmation"),
  scopes: text("scopes").array().notNull(),
});

export const oauthConsents = auth.table("oauth_consent", {
  id: newId(),
  clientId: text("client_id").notNull(),
  userId: uuid("user_id").notNull(),
  referenceId: uuid("reference_id").notNull(),
  resources: text("resources").array(),
  requestedUserInfoClaims: text("requested_user_info_claims").array(),
  scopes: text("scopes").array().notNull(),
  createdAt: moment("created_at").notNull().default(ours),
  updatedAt: moment("updated_at").notNull().default(ours),
});

export const oauthClientAssertions = auth.table("oauth_client_assertion", {
  id: text("id").primaryKey(),
  expiresAt: moment("expires_at").notNull(),
});
