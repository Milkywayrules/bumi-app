import { claimState } from "@app/contract";
import { Pool } from "pg";
import { afterAll, expect, test, vi } from "vitest";
import { openPool } from "../src/db/pool.ts";
import type { Mail } from "../src/mail.ts";
import { openSigner } from "../src/reminders/stop-link.ts";
import { sendSummaries } from "../src/reminders/summaries.ts";
import { type Browser, newApp, publicUrl } from "./client.ts";

vi.spyOn(process.stdout, "write").mockImplementation(() => true);
const { newBrowser, adminUrl, urls } = await newApp();
const admin = new Pool({ connectionString: adminUrl });
const worker = openPool(urls.app_worker, "test worker");
const tokenFor = await openSigner(worker);
afterAll(async () => {
  await worker.end();
  await admin.end();
});
type Someone = { browser: Browser; id: string; email: string };
const ok = async ({ browser }: Someone, method: string, path: string, body?: unknown) => {
  const answer = await browser.send(method, `/api/v1${path}`, body);
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer.body)}`);
  return answer.body;
};
const codeOf = async ({ browser }: Someone, method: string, path: string, body?: unknown) =>
  (await browser.send(method, `/api/v1${path}`, body)).body?.code as string | undefined;
const news = async (who: Someone) =>
  (await ok(who, "GET", "/notices")).items.map(({ code }: { code: string }) => code);
/** The days that pass without anybody. */
const wait = (days: number) =>
  admin.query(`update app.person_setting set last_active_at = last_active_at - interval '${days} days';
    update app.membership set joined_at = joined_at - interval '${days} days', owner_since = owner_since - interval '${days} days';
    update app.ownership_claim set ready_at = ready_at - interval '${days} days', decided_at = decided_at - interval '${days} days';
    update app.delivery set send_at = send_at - interval '${days} days', slot = slot || 'x'`);
const work = async () => {
  await worker.query("select app.finish_claims()");
  await worker.query("select app.remind_of_claims()");
};
const mails = async () => {
  await admin.query(
    "update app.delivery set send_at = now() where status = 'waiting' and channel_id is not null; delete from app.rate_limit",
  );
  const sent: Mail[] = [];
  const sendMail = async (mail: Mail) => void sent.push(mail);
  await sendSummaries(worker, {
    sendMail,
    bot: null,
    sendPush: async () => undefined,
    mailPerDay: 1000,
    publicUrl,
    tokenFor,
    now: () => new Date(),
  });
  return sent.map(({ to, subject }) => `${to.replace(/\d+@.*/, "")}: ${subject}`).toSorted();
};

let people = 0;
const signIn = async (name: string): Promise<Someone> => {
  const email = `${name}${++people}@example.com`;
  const browser = await newBrowser().signIn(email);
  await browser.send("PATCH", "/api/v1/me", { name });
  return { browser, email, id: (await browser.send("GET", "/api/v1/me")).body.id };
};
async function start() {
  await admin.query("delete from app.delivery");
  const [sari, bagas, rani] = [await signIn("sari"), await signIn("bagas"), await signIn("rani")];
  const home = await ok(sari, "POST", "/homes", { name: "Rumah", timeZone: "Asia/Jakarta" });
  for (const { id } of [bagas, rani])
    await admin.query(
      "insert into app.membership (household_id, person_id, role, approved_at) values ($1, $2, 'member', now())",
      [home.id, id],
    );
  const path = `/homes/${home.id}`;
  const state = async (who: Someone) => claimState.parse(await ok(who, "GET", `${path}/claim`));
  return { sari, bagas, rani, home, path, state };
}

test("a member takes over a home whose owner is gone, and the owner can take it back", async () => {
  const { sari, bagas, rani, home, path, state } = await start();
  expect((await state(bagas)).mayClaim).toBe(false);
  expect(await codeOf(bagas, "POST", `${path}/claim`)).toBe("not_allowed");
  await wait(91);
  expect(await state(bagas)).toEqual({ mayClaim: true, waiting: [], taken: null, silentOwners: [] });
  await admin.query("update auth.session set created_at = now() - interval '1 hour'");
  expect(await codeOf(bagas, "POST", `${path}/claim`)).toBe("fresh_code_needed");
  await admin.query("update auth.session set created_at = now()");
  const { waiting } = claimState.parse(await ok(bagas, "POST", `${path}/claim`));
  expect(waiting).toMatchObject([{ name: "bagas", isMine: true }]);
  expect(Math.round((Date.parse(waiting[0]!.on) - Date.now()) / 86_400_000)).toBe(30);
  expect((await ok(bagas, "POST", `${path}/claim`)).waiting).toEqual(waiting); // the answer was lost
  expect(await state(rani)).toMatchObject({ mayClaim: true, waiting: [{ isMine: false }] });
  expect(await mails()).toEqual([
    "rani: Ada yang minta jadi pemilik rumah",
    "sari: Ada yang minta jadi pemilik rumah",
  ]);
  // The owner hears of it each week, and the others only once.
  await wait(3);
  await work();
  expect(await mails()).toEqual([]);
  await wait(4);
  await work();
  await work();
  expect(await mails()).toEqual(["sari: Ada yang minta jadi pemilik rumah"]);

  await ok(rani, "POST", `${path}/claim`);
  await ok(sari, "PATCH", path, { version: home.version, successorId: rani.id });
  await wait(23);
  await mails();
  await work();
  expect(await mails()).toEqual([
    "bagas: Kamu sekarang pemilik rumah",
    "rani: Rumahmu punya pemilik baru",
    "sari: Ada yang mengambil alih rumahmu",
  ]);
  // The other claim ended with it.
  expect(await state(rani)).toMatchObject({ mayClaim: false, waiting: [], taken: { isMine: false } });
  expect(await state(bagas)).toMatchObject({ taken: { isMine: true }, silentOwners: [] });
  for (const [method, what, body] of [
    ["POST", "/close", { atOnce: false }],
    ["PATCH", `/members/${rani.id}`, { role: "owner" }],
    ["POST", `/members/${sari.id}/leave`, undefined],
  ] as const)
    expect(await codeOf(bagas, method, path + what, body), what).toBe("not_allowed");

  // Nor can anybody arrange what would outlast the owner's return.
  const { version } = (await ok(bagas, "GET", "/homes")).items[0];
  expect(await codeOf(bagas, "PATCH", path, { version, successorId: bagas.id })).toBe("not_allowed");
  expect(await codeOf(bagas, "PATCH", path, { version, successorId: null })).toBe("not_allowed");
  await wait(29);
  expect((await state(rani)).mayClaim).toBe(false);
  expect(await codeOf(rani, "POST", `${path}/claim`)).toBe("not_allowed");

  await ok(sari, "GET", "/me");
  expect(await codeOf(rani, "POST", `${path}/claim/take-back`)).toBe("not_allowed");
  await admin.query("update auth.session set created_at = now() - interval '1 hour'");
  expect(await codeOf(sari, "POST", `${path}/claim/take-back`)).toBe("fresh_code_needed");
  await admin.query("update auth.session set created_at = now()");
  await mails();
  await ok(sari, "POST", `${path}/claim/take-back`);
  await ok(sari, "POST", `${path}/claim/take-back`);
  expect(await mails()).toEqual(["bagas: Kamu bukan pemilik lagi"]);
  expect(await news(bagas)).toContain("taken_back");
  const { items } = await ok(sari, "GET", `${path}/members`);
  expect(items.find(({ personId }: { personId: string }) => personId === bagas.id).role).toBe("member");
  await wait(61);
  // Not again so soon.
  expect((await state(bagas)).mayClaim).toBe(false);
  await wait(30);
  expect((await state(bagas)).mayClaim).toBe(true);
  // The choice of the owner outlasts all of it, unless that person is the one who took over.
  const chosen = async () => (await ok(sari, "GET", "/homes")).items[0].successorId;
  expect(await chosen()).toBe(rani.id);
  await wait(61);
  await ok(rani, "POST", `${path}/claim`);
  await wait(14);
  await work();
  await ok(sari, "POST", `${path}/claim/take-back`);
  expect(await chosen()).toBe(null);
  // Chosen again on purpose, and there is nothing to take back.
  const { version: newest } = (await ok(sari, "GET", "/homes")).items[0];
  await ok(sari, "PATCH", path, { version: newest, successorId: rani.id });
  await ok(sari, "POST", `${path}/claim/take-back`);
  expect(await chosen()).toBe(rani.id);
});

test("an owner who opens the app ends a claim, and whoever asked hears it", async () => {
  const { sari, bagas, path, state } = await start();
  await wait(91);
  await ok(bagas, "POST", `${path}/claim`);
  await mails();
  await ok(sari, "GET", "/me");
  expect(await mails()).toEqual(["bagas: Permintaanmu berhenti"]);
  expect(await news(bagas)).toEqual(["claim_ended"]);
  await wait(61);
  expect((await state(bagas)).mayClaim).toBe(false);

  // One can also think again.
  const other = await start();
  await wait(91);
  await ok(other.bagas, "POST", `${other.path}/claim`);
  expect(await ok(other.bagas, "POST", `${other.path}/claim/cancel`)).toMatchObject({
    mayClaim: false,
    waiting: [],
  });
  expect(await mails()).toEqual([]); // before anybody read of it
});

test("the one an owner chose waits 14 days, and later can show a silent owner the door", async () => {
  const { sari, bagas, rani, home, path, state } = await start();
  const stranger = await start();
  const choose = (successorId: string | null) =>
    sari.browser.send("PATCH", `/api/v1${path}`, { version: home.version, successorId });
  expect((await choose(stranger.bagas.id)).body).toMatchObject({
    fields: [{ path: "successorId", code: "not_an_option" }],
  });
  expect(await codeOf(bagas, "PATCH", path, { version: home.version, successorId: bagas.id })).toBe(
    "not_allowed",
  );
  expect((await choose(bagas.id)).body).toMatchObject({ successorId: bagas.id });
  await wait(91);
  const { waiting } = await ok(bagas, "POST", `${path}/claim`);
  expect(Math.round((Date.parse(waiting[0]!.on) - Date.now()) / 86_400_000)).toBe(14);
  await wait(14);
  await work();
  await wait(31);
  expect(await state(bagas)).toMatchObject({ taken: null, silentOwners: [sari.id] });
  expect((await state(rani)).silentOwners).toEqual([]);
  await ok(bagas, "POST", `${path}/members/${sari.id}/leave`);
  expect((await state(bagas)).silentOwners).toEqual([]);
});

test("the one an owner chose can leave while a take-over is fresh", async () => {
  const { sari, bagas, rani, home, path } = await start();
  await ok(sari, "PATCH", path, { version: home.version, successorId: rani.id });
  await wait(91);
  await ok(bagas, "POST", `${path}/claim`);
  await wait(31);
  await work();
  await ok(rani, "POST", `${path}/members/${rani.id}/leave`);
  expect((await ok(bagas, "GET", "/homes")).items[0].successorId).toBe(null);
});

test("two claims that are ready together make one owner, who cannot step down and ask again", async () => {
  const { bagas, rani, sari, path, state } = await start();
  await wait(91);
  await ok(bagas, "POST", `${path}/claim`);
  await ok(rani, "POST", `${path}/claim`);
  await wait(31);
  await work();
  const roles = async () =>
    (await ok(rani, "GET", `${path}/members`)).items
      .filter(({ role }: { role: string }) => role === "owner")
      .map(({ personId }: { personId: string }) => personId);
  expect((await roles()).toSorted()).toEqual([sari.id, bagas.id].toSorted());
  await ok(bagas, "PATCH", `${path}/members/${bagas.id}`, { role: "member" });
  expect((await state(bagas)).mayClaim).toBe(false);

  // Even a second one from before this rule is undone with the first.
  await admin.query("update app.ownership_claim set status = 'done' where claimant_id = $1", [rani.id]);
  await admin.query("update app.membership set role = 'owner' where person_id = any ($1)", [
    [bagas.id, rani.id],
  ]);
  await ok(sari, "POST", `${path}/claim/take-back`);
  expect(await roles()).toEqual([sari.id]);
});

test("nobody can claim while one of the owners is around", async () => {
  const { sari, bagas, rani, path, state } = await start();
  await ok(sari, "PATCH", `${path}/members/${rani.id}`, { role: "owner" });
  await wait(91);
  await ok(rani, "GET", "/me");
  expect((await state(bagas)).mayClaim).toBe(false);
});
