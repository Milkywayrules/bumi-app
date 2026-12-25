import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { openapiFile } from "../src/http/openapi.ts";
import { tidy } from "../src/tidy.ts";
import { type Browser, newApp, publicUrl } from "./client.ts";
import { query } from "./postgres.ts";
import { openPool } from "../src/db/pool.ts";

const lines: string[] = [];
vi.spyOn(process.stdout, "write").mockImplementation((line) => (lines.push(String(line)), true));
afterEach(() => void (lines.length = 0));

const { app, newBrowser, adminUrl, urls } = await newApp({ now: () => new Date("2027-01-10T03:00:00Z") });
const uuid = () => crypto.randomUUID();
let people = 0;
const newPerson = () => newBrowser().signIn(`orang${++people}@example.com`);
const idOf = async (browser: Browser): Promise<string> => (await browser.send("GET", "/api/v1/me")).body.id;
const returnTo = "http://127.0.0.1:53682/return";

async function newHome() {
  const sari = await newPerson();
  const { body: home } = await sari.send("POST", "/api/v1/homes", {
    name: "Rumah Sari",
    timeZone: "Asia/Jakarta",
  });
  return { sari, homeId: home.id as string };
}
async function addBill(browser: Browser, homeId: string, name = "Listrik") {
  const rule = { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" };
  const { body } = await browser.send("POST", `/api/v1/homes/${homeId}/things`, {
    clientId: uuid(),
    kind: "utility",
    name,
    schedules: [{ clientId: uuid(), title: "Tagihan bulanan", rule }],
  });
  return body;
}

type Keys = { access_token: string; refresh_token: string };

const token = async (form: Record<string, string>) => {
  const answer = await app.request("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: "cli", ...form }).toString(),
  });
  return { status: answer.status, body: (await answer.json()) as Keys & { error: string } };
};

const renew = (key: string) => token({ grant_type: "refresh_token", refresh_token: key });

/** A program that asks, as our command line tool does. */
function newProgram() {
  const verifier = randomBytes(32).toString("base64url");
  const asked = {
    response_type: "code",
    client_id: "cli",
    redirect_uri: returnTo,
    scope: "read write offline_access",
    state: "a state",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${publicUrl}/api`,
  };
  const ask = async (browser: Browser, changed: Record<string, string> = {}) => {
    const search = new URLSearchParams({ ...asked, ...changed });
    const answer = await browser.send("GET", `/api/auth/oauth2/authorize?${search}`);
    const url = new URL(answer.headers.get("Location")!, publicUrl);
    return { status: answer.status, url, request: url.search.slice(1) };
  };
  const redeem = (code: string, changed: Record<string, string> = {}) =>
    token({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: returnTo,
      ...changed,
    });
  return { ask, redeem };
}
const allow = (browser: Browser, request: string, homeId: string, canWrite = true) =>
  browser.send("POST", "/api/v1/connections", { request, homeId, canWrite });

/** Calls the API with a key and no cookie. */
const callWith = (key: string) => async (method: string, path: string, body?: unknown) => {
  const answer = await app.request(`/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await answer.text();
  return { status: answer.status, body: text ? JSON.parse(text) : null };
};

async function connect(browser: Browser, homeId: string, canWrite = true) {
  const program = newProgram();
  const { request } = await program.ask(browser);
  const { status, body } = await allow(browser, request, homeId, canWrite);
  if (status !== 200) throw new Error(JSON.stringify(body));
  const { body: keys } = await program.redeem(new URL(body.url).searchParams.get("code")!);
  const call = callWith(keys.access_token);
  const { body: me } = await call("GET", "/connection");
  return { ...program, keys, call, id: me.id as string, me };
}

test("somebody lets the command line tool into one home, and it works there", async () => {
  const { sari, homeId } = await newHome();
  await sari.send("PATCH", "/api/v1/me", { name: "Sari" });
  const program = newProgram();
  const { status, url, request } = await program.ask(sari);
  expect([status, url.origin, url.pathname]).toEqual([302, publicUrl, "/connect"]);

  const { body } = await allow(sari, request, homeId);
  const back = new URL(body.url);
  expect(back.origin + back.pathname).toBe(returnTo);
  expect(back.searchParams.get("state")).toBe("a state");
  const { body: keys } = await program.redeem(back.searchParams.get("code")!);
  expect(keys).toMatchObject({ token_type: "Bearer", expires_in: 600, scope: "read write offline_access" });

  const call = callWith(keys.access_token);
  const connection = (await call("GET", "/connection")).body;
  expect(connection).toEqual({
    id: expect.any(String),
    canWrite: true,
    person: { id: await idOf(sari), name: "Sari" },
    home: { id: homeId, name: "Rumah Sari", personal: false, timeZone: "Asia/Jakarta" },
  });
  const [listed] = (await sari.send("GET", "/api/v1/connections")).body.items;
  expect(listed).toMatchObject({
    id: connection.id,
    homeId,
    kind: "cli",
    name: "",
    canWrite: true,
    usedAt: expect.any(String),
  });
  // The keys themselves stand nowhere.
  const rows = await query(
    adminUrl,
    "select t.*, r.* from auth.oauth_access_token t, auth.oauth_refresh_token r",
  );
  expect(rows).not.toHaveLength(0);
  for (const key of [keys.access_token, keys.refresh_token]) {
    expect(JSON.stringify(rows)).not.toContain(key);
    expect(lines.join("")).not.toContain(key);
  }
});

test("a program does everything with bills that its person can, under its own name", async () => {
  const { sari, homeId } = await newHome();
  await sari.send("PATCH", "/api/v1/me", { name: "Sari" });
  const { call } = await connect(sari, homeId);
  const at = async (method: string, path: string, body?: unknown) => {
    const answer = await call(method, `/homes/${homeId}${path}`, body);
    expect([method, path, answer.status, answer.body?.code]).toEqual([
      method,
      path,
      expect.any(Number),
      undefined,
    ]);
    return answer.body;
  };
  const rule = { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" };
  const thing = await at("POST", "/things", {
    clientId: uuid(),
    kind: "utility",
    name: "Listrik",
    schedules: [{ clientId: uuid(), title: "Tagihan bulanan", rule }],
  });
  await at("PATCH", `/things/${thing.id}`, { version: 1, name: "Listrik rumah" });
  const second = await at("POST", `/things/${thing.id}/schedules`, {
    clientId: uuid(),
    title: "Cek meteran",
    rule: { mode: "from_completion", anchorDate: "2027-02-01", everyN: 3, everyUnit: "month" },
  });
  await at("PATCH", `/schedules/${second.id}`, { version: second.version, title: "Cek meteran listrik" });
  const path = "/occurrences?from=2027-01-01&to=2027-03-31";
  const [first] = (await at("GET", path)).items;
  await at("PATCH", `/occurrences/${first.id}`, { version: first.version, movedTo: "2027-01-22" });
  const [moved] = (await at("GET", path)).items;
  const paid = await at("POST", `/occurrences/${first.id}/done`, {
    clientId: uuid(),
    version: moved.version,
    settledOn: "2027-01-10",
    payment: { amountIdr: 300_000, paidBy: null },
  });
  await at("POST", `/occurrences/${paid.next.id}/skip`, { version: paid.next.version });
  const note = await at("POST", "/entries", {
    clientId: uuid(),
    thingId: thing.id,
    content: { kind: "note", happenedOn: "2027-01-10", note: "Meteran diganti" },
  });
  await at("PATCH", `/entries/${note.id}`, { version: note.version, content: { note: "Meteran baru" } });
  expect((await at("GET", "/entries")).items).toHaveLength(2);
  expect((await at("GET", "/overview")).month.paidIdr).toBe(300_000);
  expect((await at("GET", "/members")).items).toMatchObject([{ name: "Sari" }]);
  expect((await at("GET", "/things")).items).toMatchObject([{ name: "Listrik rumah" }]);
  await at("GET", `/things/${thing.id}`);

  const { items } = await at("GET", "/history");
  expect(items.length).toBeGreaterThan(6);
  expect(items[0]).toMatchObject({ byAi: true, personId: await idOf(sari) });
});

test("a program sees one home, and no proof, bin, setting or other home", async () => {
  const { sari, homeId } = await newHome();
  const other = (await sari.send("POST", "/api/v1/homes", { name: "Rumah Ibu", timeZone: "Asia/Jakarta" }))
    .body.id;
  const thing = await addBill(sari, homeId);
  await addBill(sari, other);
  const { call } = await connect(sari, homeId);
  for (const [method, path, body] of [
    ["GET", "/overview"],
    ["GET", "/things"],
    ["GET", "/history"],
    ["GET", "/members"],
    ["POST", "/things", { clientId: uuid(), kind: "other", name: "x" }],
  ] as const) {
    expect(await call(method, `/homes/${other}${path}`, body)).toMatchObject({ body: { code: "not_found" } });
  }
  // What goes into the bin is gone for the program, with everything that hangs on it.
  await sari.send("POST", `/api/v1/homes/${homeId}/things/${thing.id}/delete`, { version: 1 });
  expect((await call("GET", `/homes/${homeId}/things`)).body.items).toEqual([]);
  expect((await call("GET", `/homes/${homeId}/things/${thing.id}`)).status).toBe(404);
  expect((await call("GET", `/homes/${homeId}/history`)).body.items).toEqual([]);
});

test("these are all the commands that a program can call", async () => {
  const { sari, homeId } = await newHome();
  const { call } = await connect(sari, homeId);
  const { paths } = JSON.parse(readFileSync(openapiFile, "utf8")) as { paths: Record<string, object> };
  const open = [];
  for (const [path, methods] of Object.entries(paths)) {
    if (!path.startsWith("/api/v1/") || /sign-in|unsubscribe/.test(path)) continue;
    const real = path
      .slice("/api/v1".length)
      .replace("{homeId}", homeId)
      .replaceAll(/\{\w+\}/g, uuid);
    for (const method of Object.keys(methods)) {
      const { status, body } = await call(method.toUpperCase(), real, method === "get" ? undefined : {});
      if (body?.code !== "not_allowed") open.push(`${method} ${path}`);
      else expect(status).toBe(403);
    }
  }
  const inHome = "/api/v1/homes/{homeId}";
  expect(open.toSorted()).toEqual(
    [
      "get /api/v1/connection",
      "post /api/v1/connections/{connectionId}/off",
      `get ${inHome}/overview`,
      `get ${inHome}/members`,
      `get ${inHome}/history`,
      `get ${inHome}/things`,
      `post ${inHome}/things`,
      `get ${inHome}/things/{thingId}`,
      `patch ${inHome}/things/{thingId}`,
      `post ${inHome}/things/{thingId}/schedules`,
      `patch ${inHome}/schedules/{scheduleId}`,
      `get ${inHome}/occurrences`,
      `patch ${inHome}/occurrences/{dateId}`,
      `post ${inHome}/occurrences/{dateId}/done`,
      `post ${inHome}/occurrences/{dateId}/skip`,
      `get ${inHome}/entries`,
      `post ${inHome}/entries`,
      `patch ${inHome}/entries/{entryId}`,
    ].toSorted(),
  );
});

test("a program that may only look changes nothing", async () => {
  const { sari, homeId } = await newHome();
  const thing = await addBill(sari, homeId);
  const { call, id, me } = await connect(sari, homeId, false);
  expect(me.canWrite).toBe(false);
  expect((await call("GET", `/homes/${homeId}/things`)).body.items).toHaveLength(1);
  const change = await call("PATCH", `/homes/${homeId}/things/${thing.id}`, { version: 1, name: "x" });
  expect(change).toMatchObject({ status: 403, body: { code: "only_reads" } });
  // It can still say goodbye.
  expect((await call("POST", `/connections/${id}/off`)).status).toBe(204);
  expect((await call("GET", "/connection")).status).toBe(401);
});

test("switched off, it is over with the next call, and so is renewing", async () => {
  const { sari, homeId } = await newHome();
  const one = await connect(sari, homeId);
  const two = await connect(sari, homeId);
  // A program cannot end another one.
  expect((await one.call("POST", `/connections/${two.id}/off`)).status).toBe(404);
  expect((await sari.send("POST", `/api/v1/connections/${one.id}/off`)).status).toBe(204);
  expect((await sari.send("POST", `/api/v1/connections/${one.id}/off`)).status).toBe(404);
  expect(await one.call("GET", "/connection")).toMatchObject({
    status: 401,
    body: { code: "sign_in_needed" },
  });
  expect(await renew(one.keys.refresh_token)).toMatchObject({
    status: 400,
    body: { error: "invalid_grant" },
  });
  expect((await two.call("GET", "/connection")).status).toBe(200);
  expect((await sari.send("GET", "/api/v1/connections")).body.items).toHaveLength(1);
  // After a restore it is switched off again.
  const lost = await query(adminUrl, `select from app.journal where object ->> 'id' = '${one.id}'`);
  expect(lost).toHaveLength(1);
});

test("a key to renew works once, and somebody with an old copy ends only that connection", async () => {
  const { sari, homeId } = await newHome();
  const one = await connect(sari, homeId);
  const two = await connect(sari, homeId);
  const first = await renew(one.keys.refresh_token);
  expect(first.status).toBe(200);
  expect(first.body.refresh_token).not.toBe(one.keys.refresh_token);
  expect((await callWith(first.body.access_token)("GET", "/connection")).status).toBe(200);
  // The line broke, or two commands started at once. The second one gets the same keys.
  const again = await renew(one.keys.refresh_token);
  expect(again.body.access_token).toBe(first.body.access_token);

  await query(
    adminUrl,
    `update auth.oauth_refresh_token set rotation_replay_expires_at = now() - interval '1 second'
     where reference_id = '${one.id}' and revoked is not null`,
  );
  expect((await renew(one.keys.refresh_token)).status).toBe(400);
  expect((await callWith(first.body.access_token)("GET", "/connection")).status).toBe(401);
  expect((await renew(first.body.refresh_token)).status).toBe(400);
  expect((await two.call("GET", "/connection")).status).toBe(200);
  expect((await renew(two.keys.refresh_token)).status).toBe(200);
});

test("renewing outlives the browser, and a key ends after ten minutes", async () => {
  const { sari, homeId } = await newHome();
  const { keys, call, id } = await connect(sari, homeId);
  await sari.send("POST", "/api/v1/devices/all-off");
  expect((await call("GET", "/connection")).status).toBe(200);
  await query(
    adminUrl,
    `update auth.oauth_access_token set expires_at = now() - interval '1 second' where reference_id = '${id}'`,
  );
  expect((await call("GET", "/connection")).status).toBe(401);
  const { body } = await renew(keys.refresh_token);
  expect((await callWith(body.access_token)("GET", "/connection")).status).toBe(200);
});

test("the connection of somebody who left is over, and an owner can end that of others", async () => {
  const { sari, homeId } = await newHome();
  const bagas = await newPerson();
  const me = await idOf(bagas);
  const { body: invitation } = await sari.send("POST", `/api/v1/homes/${homeId}/invitations`);
  await bagas.send("POST", "/api/v1/invitations/accept", { token: invitation.token });
  const early = newProgram();
  const { request } = await early.ask(bagas);
  // Not before the owner said yes.
  expect((await allow(bagas, request, homeId)).body.code).toBe("not_found");
  await sari.send("POST", `/api/v1/homes/${homeId}/members/${me}/approve`);

  const one = await connect(bagas, homeId);
  const hers = await connect(sari, homeId);
  expect((await sari.send("GET", "/api/v1/connections")).body.items).toHaveLength(2);
  expect((await bagas.send("GET", "/api/v1/connections")).body.items).toHaveLength(1);
  expect((await bagas.send("POST", `/api/v1/connections/${hers.id}/off`)).status).toBe(404);
  expect((await sari.send("POST", `/api/v1/connections/${one.id}/off`)).status).toBe(204);
  expect((await one.call("GET", "/connection")).status).toBe(401);

  const two = await connect(bagas, homeId);
  await bagas.send("POST", `/api/v1/homes/${homeId}/members/${me}/leave`, {});
  expect((await two.call("GET", `/homes/${homeId}/things`)).status).toBe(401);
  expect((await renew(two.keys.refresh_token)).status).toBe(400);
});

test("the home of others and private things stay closed", async () => {
  const { sari, homeId } = await newHome();
  const { homeId: other } = await newHome();
  const { request } = await newProgram().ask(sari);
  expect((await allow(sari, request, other)).body.code).toBe("not_found");

  const { body: own } = await sari.send("POST", "/api/v1/private-space", { timeZone: "Asia/Jakarta" });
  await addBill(sari, own.id, "Rahasia");
  const shared = await connect(sari, homeId);
  expect((await shared.call("GET", `/homes/${own.id}/things`)).status).toBe(404);
  // Only a connection that the person made for it.
  const mine = await connect(sari, own.id);
  expect(mine.me.home.personal).toBe(true);
  expect((await mine.call("GET", `/homes/${own.id}/things`)).body.items).toHaveLength(1);
  expect((await mine.call("GET", `/homes/${homeId}/things`)).status).toBe(404);
});

test("a request that somebody changed, let grow old or made up leads nowhere", async () => {
  const { sari, homeId } = await newHome();
  const program = newProgram();
  // An address that is not ours to send a key to. The browser never goes there.
  for (const wrong of [
    { redirect_uri: "https://evil.example.com/return" },
    { redirect_uri: "http://127.0.0.1:53682/other" },
    { client_id: "unknown" },
  ]) {
    const { url } = await program.ask(sari, wrong);
    expect([url.origin, url.pathname]).toEqual([publicUrl, "/connect"]);
    expect(url.searchParams.get("error")).toBeTruthy();
  }
  // Without PKCE, or with the weak kind.
  for (const wrong of [{ code_challenge: "" }, { code_challenge_method: "plain" }]) {
    const { url } = await program.ask(sari, wrong);
    expect(url.searchParams.get("error")).toBeTruthy();
    expect(url.searchParams.get("code")).toBeNull();
  }
  for (const resource of ["https://example.com/mcp", "https://evil.example.com/api"]) {
    const { url, request } = await program.ask(sari, { resource });
    if (url.pathname === "/connect" && !url.searchParams.has("error"))
      expect((await allow(sari, request, homeId)).body.code).toBe("gone");
    else expect(url.searchParams.get("error")).toBe("invalid_target");
  }
  const { request } = await program.ask(sari);
  const changed = request.replace("53682", "9999");
  expect(changed).not.toBe(request);
  expect((await allow(sari, changed, homeId)).body.code).toBe("gone");
  vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ["Date"] });
  expect((await allow(sari, request, homeId)).body.code).toBe("gone");
  vi.useRealTimers();
  expect((await sari.send("GET", "/api/v1/connections")).body.items).toEqual([]);

  // A code works once, and only with what the program kept for itself.
  const back = new URL((await allow(sari, request, homeId)).body.url).searchParams.get("code")!;
  expect((await program.redeem(back, { code_verifier: "x".repeat(43) })).status).toBe(400);
  expect((await program.redeem(back, { redirect_uri: "http://127.0.0.1:1/return" })).status).toBe(400);
  const { body: keys } = await program.redeem(back);
  expect(keys.access_token).toBeTruthy();
  expect((await program.redeem(back)).status).toBe(400);
});

test("somebody says no, and the program hears it", async () => {
  const { sari } = await newHome();
  const { request } = await newProgram().ask(sari);
  const { body } = await sari.send("POST", "/api/v1/connections/refuse", { request });
  const back = new URL(body.url);
  expect(back.origin + back.pathname).toBe(returnTo);
  expect(back.searchParams.get("error")).toBe("access_denied");
  expect((await sari.send("GET", "/api/v1/connections")).body.items).toEqual([]);
});

test("changing things needs a fresh code, looking does not", async () => {
  const { sari, homeId } = await newHome();
  await query(adminUrl, "update auth.session set created_at = now() - interval '1 hour'");
  const { request } = await newProgram().ask(sari);
  expect((await allow(sari, request, homeId)).body.code).toBe("fresh_code_needed");
  expect((await allow(sari, request, homeId, false)).status).toBe(200);
  // A program that asked only to look cannot get more.
  const asked = await newProgram().ask(await newPerson(), { scope: "read offline_access" });
  expect((await allow(sari, asked.request, homeId)).body.code).toBe("invalid");
});

test("somebody who is not signed in comes to the same page, and a cookie never helps a program", async () => {
  const stranger = newBrowser();
  const { url } = await newProgram().ask(stranger);
  expect([url.pathname, url.searchParams.get("client_id")]).toEqual(["/connect", "cli"]);

  const { sari } = await newHome();
  for (const Authorization of ["Bearer wrong", "Basic abc", "Bearer "]) {
    const { status } = await sari.send("GET", "/api/v1/me", undefined, { Authorization });
    expect(status).toBe(401);
  }
});

test("a program cannot change more than 60 things in an hour", async () => {
  const { sari, homeId } = await newHome();
  const { call } = await connect(sari, homeId);
  const add = () => call("POST", `/homes/${homeId}/things`, { clientId: uuid(), kind: "other", name: "x" });
  for (let i = 0; i < 60; i++) expect((await add()).status).toBe(200);
  expect((await add()).body.code).toBe("too_many");
  // Its person goes on.
  const { status } = await sari.send("POST", `/api/v1/homes/${homeId}/things`, {
    clientId: uuid(),
    kind: "other",
    name: "x",
  });
  expect(status).toBe(200);
});

test("a call of the command line tool shows that its owner is still around", async () => {
  const { sari, homeId } = await newHome();
  const { call } = await connect(sari, homeId);
  const me = await idOf(sari);
  await query(
    adminUrl,
    `update app.person_setting set last_active_at = now() - interval '70 days' where person_id = '${me}';
     update app.ai_connection set last_used_at = now() - interval '1 day' where person_id = '${me}'`,
  );
  await call("GET", "/connection");
  const seen = `select from app.person_setting where person_id = '${me}' and last_active_at > now() - interval '1 minute'`;
  expect(await query(adminUrl, seen)).toHaveLength(1);
});

test("the worker clears away keys that open nothing", async () => {
  const { sari, homeId } = await newHome();
  const one = await connect(sari, homeId);
  const two = await connect(sari, homeId);
  await query(adminUrl, `update app.ai_connection set revoked_at = now() where id = '${one.id}'`);
  const worker = openPool(urls.app_worker, "test worker");
  await tidy(worker).finally(() => worker.end());
  for (const table of ["oauth_access_token", "oauth_refresh_token", "oauth_consent"]) {
    const kept = await query(
      adminUrl,
      `select from auth.${table} where reference_id in ('${one.id}', '${two.id}')`,
    );
    expect(kept).toHaveLength(1);
  }
});
