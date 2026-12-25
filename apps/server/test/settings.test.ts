import { expect, test } from "vitest";
import { readSettings } from "../src/settings.ts";

const urlOf = (login: string) => `postgres://${login}:secret@db:5432/app`;
const good = {
  APP_ENV: "staging",
  PUBLIC_URL: "https://example.com/",
  DATABASE_WEB_URL: "postgres://app_web:secret@db:5432/app",
  HEALTHCHECKS_PING_KEY: "key",
  DATABASE_AI_URL: "postgres://app_ai:secret@db:5432/app",
  DATABASE_AUTH_URL: "postgres://app_auth:secret@db:5432/app",
  AUTH_SECRET: "a1".repeat(32),
  SIGN_UP_EMAILS: "sari@example.com, Bagas@example.com",
  MAIL_FROM: "Test <test@example.com>",
  RESEND_API_KEY: "key",
  S3_ENDPOINT: "https://storage.example.com/",
  S3_BUCKET: "app-files",
  S3_ACCESS_KEY_ID: "id",
  S3_SECRET_ACCESS_KEY: "secret",
};

test("complete settings are read", () => {
  expect(readSettings("server", good)).toMatchObject({
    APP_ENV: "staging",
    PUBLIC_URL: "https://example.com",
    PORT: 3000,
    SIGN_UP_EMAILS: ["sari@example.com", "bagas@example.com"],
  });
});

test("a mistake names every setting and shows no value", () => {
  const bad = {
    ...good,
    APP_ENV: "prod-secret",
    PUBLIC_URL: " ",
    DATABASE_WEB_URL: "mysql://root:hunter2@db",
    SIGN_UP_EMAILS: "sari@example.com;bagas",
  };
  expect(() => readSettings("server", bad)).toThrow(
    /^These settings are missing or wrong: APP_ENV, DATABASE_WEB_URL, PUBLIC_URL, SIGN_UP_EMAILS$/,
  );
});

test("a deployment needs HTTPS and the alarm, a local computer does not", () => {
  const { HEALTHCHECKS_PING_KEY: _, ...rest } = { ...good, PUBLIC_URL: "http://example.com" };
  expect(() => readSettings("server", rest)).toThrow(/: HEALTHCHECKS_PING_KEY, PUBLIC_URL$/);
  expect(readSettings("server", { ...rest, APP_ENV: "local" }).APP_ENV).toBe("local");
  expect(() => readSettings("server", { ...good, HEALTHCHECKS_URL: "http://example.com" })).toThrow(
    /: HEALTHCHECKS_URL$/,
  );
});

test("a deployment needs a storage for proofs behind HTTPS, a local computer does not", () => {
  const {
    S3_ENDPOINT: _,
    S3_BUCKET: _name,
    S3_ACCESS_KEY_ID: _id,
    S3_SECRET_ACCESS_KEY: _key,
    ...rest
  } = good;
  expect(() => readSettings("server", rest)).toThrow(
    /: S3_ACCESS_KEY_ID, S3_BUCKET, S3_ENDPOINT, S3_SECRET_ACCESS_KEY$/,
  );
  expect(() => readSettings("server", { ...good, S3_ENDPOINT: "http://storage.example.com" })).toThrow(
    /: S3_ENDPOINT$/,
  );
  expect(readSettings("server", { ...rest, APP_ENV: "local" }).S3_ENDPOINT).toBeUndefined();
  expect(readSettings("server", good).S3_ENDPOINT).toBe("https://storage.example.com");
});

test("Telegram works without a bot, and a token has to look like one", () => {
  expect(readSettings("server", good).TELEGRAM_BOT_TOKEN).toBeUndefined();
  const token = `12345:${"x".repeat(35)}`;
  expect(readSettings("server", { ...good, TELEGRAM_BOT_TOKEN: token }).TELEGRAM_BOT_TOKEN).toBe(token);
  const wrong = { ...good, TELEGRAM_BOT_TOKEN: "@our_bot", TELEGRAM_API_URL: "http://127.0.0.1:1" };
  expect(() => readSettings("server", wrong)).toThrow(/: TELEGRAM_BOT_TOKEN$/);
  expect(() => readSettings("server", { ...wrong, TELEGRAM_BOT_TOKEN: token })).toThrow(
    /: TELEGRAM_API_URL$/,
  );
});

test("a deployment needs email and a list of who may join, a local computer does not", () => {
  const { MAIL_FROM: _, RESEND_API_KEY: _key, SIGN_UP_EMAILS: _list, ...rest } = good;
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = good;
  expect(() => readSettings("server", rest)).toThrow(/: MAIL_FROM, RESEND_API_KEY, SIGN_UP_EMAILS$/);
  const { DATABASE_WEB_URL, DATABASE_AUTH_URL } = good;
  const worker = {
    APP_ENV: "staging",
    PUBLIC_URL: "https://example.com",
    HEALTHCHECKS_PING_KEY: "key",
    S3_ENDPOINT,
    S3_BUCKET,
    S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY,
    DATABASE_WEB_URL,
    DATABASE_AUTH_URL,
    DATABASE_ADMIN_URL: urlOf("postgres"),
    DATABASE_WORKER_URL: urlOf("app_worker"),
    DATABASE_AI_URL: urlOf("app_ai"),
    DATABASE_BACKUP_URL: urlOf("app_backup"),
  };
  expect(() => readSettings("worker", worker)).toThrow(/: MAIL_FROM, RESEND_API_KEY$/);
  expect(readSettings("server", { ...rest, APP_ENV: "local" }).MAIL_PER_DAY).toBe(100);
  expect(readSettings("server", { ...good, SIGN_UP_EMAILS: "*" }).SIGN_UP_EMAILS).toEqual(["*"]);
});

test.each([
  "postgres://postgres:secret@db/app",
  "postgres://app_worker:secret@db/app",
  "postgres://app_web@db/app",
  "postgres://app_web:se/cret@db/app",
  "postgres://app_web:secret@db/app?user=postgres",
])("the server refuses another login: %s", (url) => {
  expect(() => readSettings("server", { ...good, DATABASE_WEB_URL: url })).toThrow(/: DATABASE_WEB_URL$/);
});

test("a part refuses to start with the settings of another", () => {
  const all = {
    ...good,
    DATABASE_ADMIN_URL: "postgres://a:b@db/app",
    SERVICE_HEX_64_BACKUP: "a1",
    BACKUP_KEY: "",
  };
  expect(() => readSettings("server", all)).toThrow(
    /^These settings belong to other parts: DATABASE_ADMIN_URL, SERVICE_HEX_64_BACKUP$/,
  );
});

test("the backup needs a whole key and a storage behind HTTPS", () => {
  const ops = {
    APP_ENV: good.APP_ENV,
    PUBLIC_URL: good.PUBLIC_URL,
    HEALTHCHECKS_PING_KEY: "key",
    DATABASE_BACKUP_URL: "postgres://app_backup:secret@db/app",
    BACKUP_KEY: "a1".repeat(32),
    BACKUP_S3_ENDPOINT: "https://storage.example.com/",
    BACKUP_S3_BUCKET: "test-backups",
    BACKUP_S3_ACCESS_KEY_ID: "id",
    BACKUP_S3_SECRET_ACCESS_KEY: "secret",
  };
  expect(readSettings("ops", ops).BACKUP_S3_ENDPOINT).toBe("https://storage.example.com");
  const wrong = { ...ops, BACKUP_KEY: "a1", BACKUP_S3_BUCKET: "a/b" };
  expect(() => readSettings("ops", wrong)).toThrow(/: BACKUP_KEY, BACKUP_S3_BUCKET$/);
  expect(() => readSettings("ops", { ...ops, BACKUP_S3_ENDPOINT: "http://storage" })).toThrow(
    /: BACKUP_S3_ENDPOINT$/,
  );
});
