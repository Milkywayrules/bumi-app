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
  const bad = { APP_ENV: "prod-secret", PUBLIC_URL: "", DATABASE_WEB_URL: "mysql://root:hunter2@db" };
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
