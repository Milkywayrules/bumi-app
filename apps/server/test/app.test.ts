import { readFileSync } from "node:fs";
import { health, limits, problem } from "@app/contract";
import { afterEach, expect, test, vi } from "vitest";
import { openPool } from "../src/db/pool.ts";
import { createApp } from "../src/http/app.ts";
import { openapiFile, openapiText } from "../src/http/openapi.ts";
import { readyCheck } from "../src/ready.ts";
import { newDatabase } from "./database.ts";
import { query } from "./postgres.ts";

const lines: string[] = [];
vi.spyOn(process.stdout, "write").mockImplementation((line) => (lines.push(String(line)), true));
afterEach(() => void (lines.length = 0));

const app = createApp({ version: "1.2.3", isReady: async () => true });

test("health answers after the contract", async () => {
  const answer = await app.request("/api/health");
  expect(answer.status).toBe(200);
  expect(health.parse(await answer.json())).toEqual({ status: "ok", version: "1.2.3" });
  expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
  expect(answer.headers.get("cache-control")).toBe("no-store");
});

const healthWith = async (url: string) => {
  const pool = openPool(url, "test");
  const one = createApp({ version: "1", isReady: readyCheck(pool) });
  const { status } = await one.request("/api/health");
  await pool.end();
  return status;
};

test("health asks a real database, and needs the tables of this version", async () => {
  expect(await healthWith((await newDatabase()).urls.app_web)).toBe(200);
  expect(await healthWith((await newDatabase("empty")).urls.app_web)).toBe(503);
  const gap = await newDatabase();
  await query(gap.adminUrl, "update migration.done set name = '9999_later' where name = '0001_first'");
  expect(await healthWith(gap.urls.app_web)).toBe(503);
  expect(await healthWith("postgres://app_web:x@127.0.0.1:1/app")).toBe(503);
});

test("an unknown address is one kind of error, and the log does not repeat it", async () => {
  const answer = await app.request("/api/v1/homes/Budi-rahasia?name=Budi", {
    headers: { "X-Request-Id": "Budi" },
  });
  expect(answer.status).toBe(404);
  expect(answer.headers.get("content-type")).toBe("application/problem+json");
  expect(problem.parse(await answer.json())).toMatchObject({ code: "not_found", status: 404 });
  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('"route":"none"');
  expect(lines[0]).not.toContain("Budi");
});

test("a mistake in the code says nothing about itself", async () => {
  const broken = createApp({
    version: "1",
    isReady: () => Promise.reject(Object.assign(new Error("tagihan Budi"), { code: "XX000" })),
  });
  const answer = await broken.request("/api/health");
  const text = await answer.text();
  expect(problem.parse(JSON.parse(text))).toMatchObject({ code: "broken", status: 500 });
  expect(text + lines.join("")).not.toContain("Budi");
  expect(lines.join("")).toContain("XX000");
});

test("a huge request is refused", async () => {
  const body = "x".repeat(limits.bodyBytes + 1);
  const answer = await app.request("/api/health", { method: "POST", body });
  expect(problem.parse(await answer.json()).code).toBe("too_large");
});

test("openapi.gen.json is up to date. If not: pnpm --filter @app/server openapi", () => {
  expect(readFileSync(openapiFile, "utf8")).toBe(openapiText());
});
