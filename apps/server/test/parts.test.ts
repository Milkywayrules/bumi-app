import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { openPool } from "../src/db/pool.ts";
import { messagesLeft } from "../src/reminders/late.ts";
import { repeat } from "../src/repeat.ts";
import { siteOpens } from "../src/site.ts";
import { newDatabase } from "./database.ts";

// Plays the alarm service and the web page.
const signs: string[] = [];
let outside: Server;
let outsideUrl: string;
let apiAnswer = JSON.stringify({ status: "ok", version: "1" });
beforeAll(async () => {
  outside = createServer((request, answer) => {
    if (request.method === "POST") signs.push(request.url!);
    answer.end(request.url === "/api/health" ? apiAnswer : "<html>app</html>");
  }).listen(0, "127.0.0.1");
  await once(outside, "listening");
  outsideUrl = `http://127.0.0.1:${(outside.address() as AddressInfo).port}`;
});
afterAll(() => outside.close());

const run = (part: string, env: Record<string, string>) => {
  const child = spawn(process.execPath, [`src/${part}.ts`], {
    cwd: new URL("..", import.meta.url),
    env: { PATH: process.env["PATH"], ...env },
  });
  let output = "";
  child.stdout.on("data", (text) => (output += text));
  child.stderr.on("data", (text) => (output += text));
  return { child, output: () => output };
};
const signIn = (urls: { app_auth: string; app_ai: string }) => ({
  DATABASE_AI_URL: urls.app_ai,
  DATABASE_AUTH_URL: urls.app_auth,
  AUTH_SECRET: "only for tests ".repeat(3),
});
const until = async (what: () => boolean, output = () => "") => {
  try {
    await expect.poll(what, { timeout: 10_000 }).toBe(true);
  } catch (error) {
    throw new Error(`It took too long. The part said: ${output()}`, { cause: error });
  }
};
const stopped = async (child: ChildProcess) => {
  child.kill("SIGTERM");
  return (await once(child, "exit"))[0] as number;
};

test("worker and server start on an empty database, give signs of life and stop cleanly", async () => {
  const { adminUrl, urls } = await newDatabase("empty");
  const everyPart = {
    APP_ENV: "local",
    PUBLIC_URL: outsideUrl,
    HEALTHCHECKS_URL: outsideUrl,
    HEALTHCHECKS_PING_KEY: "key",
  };
  const worker = run("worker", {
    ...everyPart,
    DATABASE_ADMIN_URL: adminUrl,
    DATABASE_WEB_URL: urls.app_web,
    DATABASE_AI_URL: urls.app_ai,
    DATABASE_AUTH_URL: urls.app_auth,
    DATABASE_WORKER_URL: urls.app_worker,
    DATABASE_BACKUP_URL: urls.app_backup,
  });
  await until(() => signs.includes("/key/reminders?create=1"));

  // One that was free a moment ago. A number at random can belong to somebody else.
  const place = createServer().listen(0, "127.0.0.1");
  await once(place, "listening");
  const port = String((place.address() as AddressInfo).port);
  place.close();
  await once(place, "close");
  const server = run("api", { ...everyPart, PORT: port, DATABASE_WEB_URL: urls.app_web, ...signIn(urls) });
  await until(() => signs.includes("/key/site?create=1"), server.output);
  expect((await fetch(`http://127.0.0.1:${port}/api/health`)).status).toBe(200);

  expect(await stopped(server.child)).toBe(0);
  expect(await stopped(worker.child)).toBe(0);
  const password = new URL(urls.app_web).password;
  expect(worker.output() + server.output()).not.toContain(password);
});

test("the server stops at once, also while it waits for a site that never answers", async () => {
  const { urls } = await newDatabase();
  let asked = false;
  const silent = createServer(() => void (asked = true)).listen(0, "127.0.0.1");
  await once(silent, "listening");
  const { child } = run("api", {
    APP_ENV: "local",
    PUBLIC_URL: `http://127.0.0.1:${(silent.address() as AddressInfo).port}`,
    PORT: "0",
    DATABASE_WEB_URL: urls.app_web,
    ...signIn(urls),
  });
  await until(() => asked);
  const started = performance.now();
  expect(await stopped(child)).toBe(0);
  expect(performance.now() - started).toBeLessThan(3_000);
  silent.closeAllConnections();
  silent.close();
});

test("a part without its settings ends at once and says which are missing", async () => {
  const { child, output } = run("worker", { APP_ENV: "staging" });
  expect((await once(child, "exit"))[0]).toBe(1);
  expect(output()).toContain("missing or wrong: DATABASE_ADMIN_URL");
});

test("a page in the place of the API does not count as open", async () => {
  expect(await siteOpens(outsideUrl)).toBe(true);
  for (const wrong of ["<html>app</html>", JSON.stringify({ status: "not_ready", version: "1" })]) {
    apiAnswer = wrong;
    expect(await siteOpens(outsideUrl)).toBe(false);
  }
  expect(await siteOpens("http://127.0.0.1:1")).toBe(false);
});

test("a message that is stuck holds back the sign of life", async () => {
  const { adminUrl, urls } = await newDatabase();
  const db = new Client({ connectionString: adminUrl });
  const pool = openPool(urls.app_worker, "test");
  await db.connect();
  expect(await messagesLeft(pool)).toBe(true);
  await db.query(`
    insert into app.person (id, name) values ('00000000-0000-0000-0000-000000000001', 'Sari');
    insert into app.delivery (id, person_id, channel_id, kind, slot, status, send_at)
      select uuidv7(interval '-16 minutes'), person_id, id, 'day', '2027-01-20', 'retry', now() + interval '1 hour' from app.channel;
  `);
  expect(await messagesLeft(pool)).toBe(false);
  await db.end();
  await pool.end();
});

test("repeated work survives a mistake, never overlaps and stops after the current time", async () => {
  let running = 0;
  let times = 0;
  const stop = repeat("test", 1, async () => {
    expect(++running).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running--;
    if (++times === 2) throw new Error("oops");
  });
  await until(() => times >= 4);
  await stop();
  const after = times;
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect({ times, running }).toEqual({ times: after, running: 0 });
});
