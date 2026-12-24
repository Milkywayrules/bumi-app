import { afterEach, expect, test, vi } from "vitest";
import { homesOfPerson, limits, notice } from "@app/contract";
import { openPool } from "../src/db/pool.ts";
import { tidy } from "../src/tidy.ts";
import { newApp } from "./client.ts";
import { query } from "./postgres.ts";

const lines: string[] = [];
vi.spyOn(process.stdout, "write").mockImplementation((line) => (lines.push(String(line)), true));
afterEach(() => void (lines.length = 0));

const { newBrowser, adminUrl, seal, urls } = await newApp();

let people = 0;
async function newPerson(name: string) {
  const email = `${name.toLowerCase()}${++people}@example.com`;
  const browser = await newBrowser().signIn(email);
  await browser.send("PATCH", "/api/v1/me", { name });
  const { id } = (await browser.send("GET", "/api/v1/me")).body;
  return { browser, email, id: id as string };
}
type Someone = Awaited<ReturnType<typeof newPerson>>;

const send = (who: Someone, method: string, path: string, body?: unknown) =>
  who.browser.send(method, `/api/v1${path}`, body);
/** Sends what has to work, and gives back the answer. */
const ok = async (who: Someone, method: string, path: string, body?: unknown) => {
  const answer = await send(who, method, path, body);
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer.body)}`);
  return answer.body;
};
const codeOf = async (...asked: Parameters<typeof send>) => (await send(...asked)).body?.code;
const news = async (who: Someone) => {
  const { items } = await ok(who, "GET", "/notices");
  return items.map((item: unknown) => notice.parse(item));
};
const ask = (who: Someone, token: string) => ok(who, "POST", "/invitations/accept", { token });

/** Sari has a home, and an invitation to it. */
async function newHome() {
  const sari = await newPerson("Sari");
  const home = await ok(sari, "POST", "/homes", { name: "Rumah Sari", timeZone: "Asia/Jakarta" });
  const path = `/homes/${home.id}`;
  const invite = async (who = sari) => ok(who, "POST", `${path}/invitations`);
  /** Somebody who came in through an invitation. */
  const join = async (name: string) => {
    const someone = await newPerson(name);
    await ask(someone, (await invite()).token);
    await ok(sari, "POST", `${path}/members/${someone.id}/approve`);
    return someone;
  };
  return { sari, home, path, invite, join };
}
const later = (text: string) => query(adminUrl, text);
/** As if they signed in hours ago. */
const longAgo = (who: Someone) =>
  query(
    adminUrl,
    `update auth.session set created_at = now() - interval '1 hour' where user_id = '${who.id}'`,
  );

test("an invited person sees the name, asks to come in, and lives there after an owner says yes", async () => {
  const { sari, home, path, invite } = await newHome();
  const bagas = await newPerson("Bagas");
  const { token } = await invite();
  const known = { id: home.id, name: "Rumah Sari" };
  expect(await ok(bagas, "POST", "/invitations/look", { token })).toEqual({ home: known, state: "invited" });
  // Looking uses nothing up.
  expect(await ask(bagas, token)).toEqual({ home: known, state: "waiting" });

  // The same link later says how it went.
  const lookAgain = () => ok(bagas, "POST", "/invitations/look", { token });
  expect((await lookAgain()).state).toBe("waiting");

  const waiting = homesOfPerson.parse(await ok(bagas, "GET", "/homes"));
  expect(waiting).toEqual({ items: [], waiting: [known] });
  expect((await send(bagas, "GET", `${path}/members`)).status).toBe(404);
  const [asked] = await news(sari);
  expect(asked).toMatchObject({ code: "wants_to_join", home: known, person: "Bagas", readAt: null });
  await ok(sari, "POST", `/messages/${asked.id}/read`);
  expect((await news(sari))[0].readAt).toEqual(expect.any(String));

  await ok(sari, "POST", `${path}/members/${bagas.id}/approve`);
  expect(await ok(bagas, "GET", "/homes")).toMatchObject({
    items: [{ id: home.id, role: "member" }],
    waiting: [],
  });
  expect((await lookAgain()).state).toBe("at_home");
  expect(await news(bagas)).toMatchObject([{ code: "welcome_home", home: known }]);
  expect(await codeOf(sari, "POST", `${path}/members/${bagas.id}/approve`)).toBe("not_found");
});

test("an invitation works once, for 7 days, and not after it is withdrawn", async () => {
  const { sari, path, invite } = await newHome();
  const [bagas, citra] = [await newPerson("Bagas"), await newPerson("Citra")];
  const gone = async (who: Someone, token: string) => {
    expect(await codeOf(who, "POST", "/invitations/look", { token })).toBe("gone");
    expect(await codeOf(who, "POST", "/invitations/accept", { token })).toBe("gone");
  };
  const used = await invite();
  // The link of their own home, and pressing it twice, does not use it up.
  expect((await ask(sari, used.token)).state).toBe("at_home");
  await ask(bagas, used.token);
  await gone(citra, used.token);

  const withdrawn = await invite();
  await ok(sari, "POST", `${path}/invitations/${withdrawn.id}/revoke`);
  await gone(citra, withdrawn.token);
  expect(await codeOf(sari, "POST", `${path}/invitations/${withdrawn.id}/revoke`)).toBe("not_found");

  const old = await invite();
  const days = (Date.parse(old.expiresAt) - Date.now()) / 86_400_000;
  expect(days).toBeGreaterThan(6.9);
  expect(days).toBeLessThan(7.1);
  await later(`update app.invitation set expires_at = now() where id = '${old.id}'`);
  await gone(citra, old.token);

  const closing = await invite();
  expect((await ok(sari, "GET", `${path}/invitations`)).items).toEqual([
    { id: closing.id, expiresAt: closing.expiresAt },
  ]);
  await later(`update app.household set deleted_at = now(), erase_after = now() + interval '30 days'
    where id = '${path.split("/")[2]}'`);
  await gone(citra, closing.token);
  await gone(citra, "a".repeat(43));
  expect(await codeOf(citra, "POST", "/invitations/accept", { token: "short" })).toBe("invalid");
});

test("a second person who takes the same link at the same moment does not come in", async () => {
  const { sari, path, invite } = await newHome();
  const [bagas, citra] = [await newPerson("Bagas"), await newPerson("Citra")];
  const { token } = await invite();
  const answers = await Promise.all(
    [bagas, citra].map((who) => send(who, "POST", "/invitations/accept", { token })),
  );
  expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 410]);
  expect((await ok(sari, "GET", `${path}/members`)).items).toHaveLength(2);
});

test("the secret of an invitation is shown once, and no line in the log holds it", async () => {
  const { sari, path, invite } = await newHome();
  const { token } = await invite();
  await ask(await newPerson("Bagas"), token);
  expect(JSON.stringify(await ok(sari, "GET", `${path}/invitations`))).not.toContain(token);
  expect(lines.join("")).not.toContain(token);
  // Nor does the database: the check fails when a row holds the secret itself.
  const bytes = Buffer.from(token, "base64url").toString("hex");
  await later(`do $$ begin
    if exists (select from app.invitation i where i::text like '%${bytes}%' or i::text like '%${token}%')
      or not exists (select from app.invitation where token_hash = sha256('\\x${bytes}')) then
      raise exception 'the secret is in the database';
    end if;
  end $$`);
});

test("only an owner invites, and a home has no more than ten open invitations", async () => {
  const { sari, path, invite, join } = await newHome();
  const bagas = await join("Bagas");
  const { id } = await invite();
  expect(await codeOf(bagas, "POST", `${path}/invitations`)).toBe("not_allowed");
  expect(await codeOf(bagas, "GET", `${path}/invitations`)).toBe("not_allowed");
  expect(await codeOf(bagas, "POST", `${path}/invitations/${id}/revoke`)).toBe("not_allowed");
  const citra = await newPerson("Citra");
  await ask(citra, (await invite()).token);
  expect(await codeOf(bagas, "POST", `${path}/members/${citra.id}/approve`)).toBe("not_allowed");
  for (let i = 1; i < limits.invitations; i++) await invite();
  const full = await send(sari, "POST", `${path}/invitations`);
  expect(full.body).toMatchObject({ code: "full", params: { most: limits.invitations } });
});

test("somebody who waits can change their mind, and an owner can say no", async () => {
  const { sari, path, invite } = await newHome();
  const bagas = await newPerson("Bagas");
  const { token } = await invite();
  await ask(bagas, token);
  await ok(bagas, "POST", `${path}/members/${bagas.id}/leave`);
  expect(await codeOf(bagas, "POST", "/invitations/look", { token })).toBe("gone");
  expect((await ok(bagas, "GET", "/homes")).waiting).toEqual([]);
  expect(await codeOf(sari, "POST", `${path}/members/${bagas.id}/approve`)).toBe("not_found");
  await ask(bagas, (await invite()).token);
  await ok(sari, "POST", `${path}/members/${bagas.id}/leave`);
  expect((await ok(bagas, "GET", "/homes")).waiting).toEqual([]);
  expect((await ok(sari, "GET", `${path}/members`)).items).toHaveLength(1);
});

test("who leaves loses the home at once, and what was theirs to do is free again", async () => {
  const { sari, path, join } = await newHome();
  const [bagas, citra] = [await join("Bagas"), await join("Citra")];
  const { id: thing } = await ok(sari, "POST", `${path}/things`, {
    clientId: crypto.randomUUID(),
    kind: "utility",
    name: "Listrik",
    schedules: [
      {
        clientId: crypto.randomUUID(),
        title: "Tagihan",
        rule: { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" },
        assigneeId: bagas.id,
        backupId: citra.id,
      },
    ],
  });
  await ok(bagas, "POST", `${path}/members/${bagas.id}/leave`);
  expect((await send(bagas, "GET", `${path}/things`)).status).toBe(404);
  expect((await ok(sari, "GET", `${path}/things/${thing}`)).schedules).toMatchObject([
    { assigneeId: null, backupId: citra.id },
  ]);
  expect(await codeOf(citra, "POST", `${path}/members/${sari.id}/leave`)).toBe("not_found");
  await ok(sari, "POST", `${path}/members/${citra.id}/leave`);
  expect((await send(citra, "GET", `${path}/things`)).status).toBe(404);
  expect((await news(citra))[0]).toMatchObject({ code: "no_longer_in_home", home: null });
  // Once more, so nobody comes back in by an old answer.
  expect(await codeOf(citra, "POST", `${path}/members/${citra.id}/leave`)).toBe("not_found");
});

test("a home always keeps an owner, and an owner does not remove another", async () => {
  const { sari, path, join } = await newHome();
  const bagas = await join("Bagas");
  expect(await codeOf(sari, "POST", `${path}/members/${sari.id}/leave`)).toBe("last_owner");
  expect(await codeOf(sari, "PATCH", `${path}/members/${sari.id}`, { role: "member" })).toBe("last_owner");
  expect(await codeOf(bagas, "PATCH", `${path}/members/${bagas.id}`, { role: "owner" })).toBe("not_allowed");
  const citra = await join("Citra");
  await ok(sari, "PATCH", `${path}/members/${bagas.id}`, { role: "owner" });
  expect((await news(bagas))[0]).toMatchObject({ code: "you_are_owner", person: "Bagas" });
  expect((await news(citra))[0]).toMatchObject({ code: "new_owner", person: "Bagas" });
  expect((await news(sari))[0].code).not.toBe("new_owner");
  expect(await codeOf(sari, "POST", `${path}/members/${bagas.id}/leave`)).toBe("not_allowed");
  expect(await codeOf(sari, "PATCH", `${path}/members/${bagas.id}`, { role: "member" })).toBe("not_allowed");
  await ok(sari, "PATCH", `${path}/members/${sari.id}`, { role: "member" });
  await ok(sari, "POST", `${path}/members/${sari.id}/leave`);
  expect((await ok(bagas, "GET", `${path}/members`)).items).toMatchObject([
    { personId: sari.id, state: "left" },
    { personId: bagas.id, role: "owner" },
    { personId: citra.id, role: "member" },
  ]);
});

test("passing on ownership asks for a new code when the last one is old", async () => {
  const { sari, path, join } = await newHome();
  const bagas = await join("Bagas");
  const pass = () => codeOf(sari, "PATCH", `${path}/members/${bagas.id}`, { role: "owner" });
  await longAgo(sari);
  expect(await pass()).toBe("fresh_code_needed");
  expect(await codeOf(sari, "POST", "/me/prove", { code: "123456" })).toBe("gone");

  // A code for the address of somebody else proves nothing about Sari.
  await sari.browser.askCode(bagas.email);
  const others = await sari.browser.codeFor(bagas.email);
  expect(await codeOf(sari, "POST", "/me/prove", { code: others })).toBe("wrong_code");
  expect(await pass()).toBe("fresh_code_needed");

  await ok(sari, "POST", "/me/code");
  const code = await sari.browser.codeFor(sari.email);
  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
  expect(await codeOf(sari, "POST", "/me/prove", { code: wrong })).toBe("wrong_code");
  await ok(sari, "POST", "/me/prove", { code });
  // Only this browser showed the code.
  const laptop = { ...sari, browser: await newBrowser().signIn(sari.email) };
  await query(
    adminUrl,
    `update auth.session set created_at = now() - interval '1 hour' where user_id = '${sari.id}' and fresh_until is null`,
  );
  expect(await codeOf(laptop, "PATCH", `${path}/members/${bagas.id}`, { role: "owner" })).toBe(
    "fresh_code_needed",
  );
  expect(await pass()).toBeUndefined();
  // Stepping down gives nobody more, so it needs no code.
  await longAgo(bagas);
  await ok(bagas, "PATCH", `${path}/members/${bagas.id}`, { role: "member" });
});

test("everybody turns off the reminders of a home for themself only", async () => {
  const { sari, path, join } = await newHome();
  const bagas = await join("Bagas");
  await ok(bagas, "PATCH", `${path}/members/${bagas.id}`, { muted: true });
  expect(await codeOf(sari, "PATCH", `${path}/members/${bagas.id}`, { muted: false })).toBe("not_allowed");
  expect((await ok(bagas, "GET", "/homes")).items).toMatchObject([{ muted: true }]);
});

test("nobody is invited into a personal space, and nobody leaves their own", async () => {
  const sari = await newPerson("Sari");
  await query(
    adminUrl,
    `begin; select set_config('app.person_id', '${sari.id}', true); select app.personal_space(); commit`,
  );
  const mine = (await ok(sari, "GET", "/homes")).items.find(
    ({ personal }: { personal: boolean }) => personal,
  );
  expect(await codeOf(sari, "POST", `/homes/${mine.id}/invitations`)).toBe("not_allowed");
  expect(await codeOf(sari, "POST", `/homes/${mine.id}/members/${sari.id}/leave`)).toBe("not_found");
});

test("the owner sees that somebody lived here before, whatever their name is now", async () => {
  const { sari, path, invite, join } = await newHome();
  const bagas = await join("Bagas");
  await ok(sari, "POST", `${path}/members/${bagas.id}/leave`);
  await ok(bagas, "PATCH", "/me", { name: "Citra" });
  await ask(bagas, (await invite()).token);
  const eko = await newPerson("Eko");
  await ask(eko, (await invite()).token);
  const { items } = await ok(sari, "GET", `${path}/members`);
  expect(items.filter(({ state }: { state: string }) => state === "waiting")).toMatchObject([
    { name: "Citra", livedHere: true },
    { name: "Eko", livedHere: false },
  ]);
});

test("a home that somebody joins comes after the one they had", async () => {
  const { sari, home, path, invite } = await newHome();
  const bagas = await newPerson("Bagas");
  const own = await ok(bagas, "POST", "/homes", { name: "Kos Bagas", timeZone: "Asia/Jakarta" });
  await ask(bagas, (await invite()).token);
  await ok(sari, "POST", `${path}/members/${bagas.id}/approve`);
  const { items } = await ok(bagas, "GET", "/homes");
  expect(items.map(({ id }: { id: string }) => id)).toEqual([own.id, home.id]);
});

test("nobody joins more homes than they could have, or goes on after too many changes", async () => {
  const { path, invite, join } = await newHome();
  const bagas = await newPerson("Bagas");
  for (let i = 0; i < limits.homes; i++)
    await ok(bagas, "POST", "/homes", { name: `Rumah ${i}`, timeZone: "Asia/Jakarta" });
  const { token } = await invite();
  expect(await codeOf(bagas, "POST", "/invitations/accept", { token })).toBe("full");
  // A home where they still wait counts too, or the yes would make it one too many.
  const eko = await newPerson("Eko");
  await ask(eko, (await invite()).token);
  const own = { name: "Rumah", timeZone: "Asia/Jakarta" };
  for (let i = 1; i < limits.homes; i++) await ok(eko, "POST", "/homes", own);
  expect(await codeOf(eko, "POST", "/homes", own)).toBe("full");
  const citra = await join("Citra");
  await query(
    adminUrl,
    `update app.rate_limit set hits = ${limits.changesPerDay} where key = '${seal("changes", citra.id)}'`,
  );
  expect(await codeOf(citra, "POST", "/invitations/accept", { token })).toBe("too_many");
  expect(await codeOf(citra, "POST", `${path}/members/${citra.id}/leave`)).toBe("too_many");
});

test("letting somebody in while they change their mind never breaks", async () => {
  const { sari, path, invite } = await newHome();
  const bagas = await newPerson("Bagas");
  for (let i = 0; i < 25; i++) {
    await ask(bagas, (await invite()).token);
    const answers = await Promise.all([
      send(sari, "POST", `${path}/members/${bagas.id}/approve`),
      send(bagas, "POST", `${path}/members/${bagas.id}/leave`),
    ]);
    expect(answers.map(({ status }) => status)).not.toContain(500);
    expect(answers[1].status).toBe(204);
  }
});

test("the copy that somebody could take along is gone after its 30 days", async () => {
  const { path, join } = await newHome();
  const [bagas, citra] = [await join("Bagas"), await join("Citra")];
  for (const who of [bagas, citra]) await ok(who, "POST", `${path}/members/${who.id}/leave`);
  await query(adminUrl, `update app.export set expires_at = now() where person_id = '${bagas.id}'`);
  const worker = openPool(urls.app_worker, "test worker");
  await tidy(worker);
  const { rows } = await worker.query(
    `select person_id as id from app.export where person_id in ('${bagas.id}', '${citra.id}')`,
  );
  await worker.end();
  expect(rows).toEqual([{ id: citra.id }]);
});
