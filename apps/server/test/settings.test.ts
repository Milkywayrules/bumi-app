import { expect, test } from "vitest";
import { readSettings } from "../src/settings.ts";

const good = {
  APP_ENV: "staging",
  PUBLIC_URL: "https://example.com/",
  DATABASE_WEB_URL: "postgres://app_web:secret@db:5432/app",
  HEALTHCHECKS_PING_KEY: "key",
};

test("complete settings are read", () => {
  expect(readSettings("server", good)).toMatchObject({
    APP_ENV: "staging",
    PUBLIC_URL: "https://example.com",
    PORT: 3000,
  });
});

test("a mistake names every setting and shows no value", () => {
  const bad = { APP_ENV: "prod-secret", PUBLIC_URL: " ", DATABASE_WEB_URL: "mysql://root:hunter2@db" };
  expect(() => readSettings("server", bad)).toThrow(
    /^These settings are missing or wrong: APP_ENV, DATABASE_WEB_URL, PUBLIC_URL$/,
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
  const { DATABASE_WEB_URL: _, ...every } = good;
  const ops = {
    ...every,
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
