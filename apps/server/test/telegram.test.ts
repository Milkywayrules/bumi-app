import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { telegramText } from "@app/contract";
import { afterAll, expect, test, vi } from "vitest";
import { openPool } from "../src/db/pool.ts";
import type { Mail } from "../src/mail.ts";
import { messagesLeft } from "../src/reminders/late.ts";
import { openSigner } from "../src/reminders/stop-link.ts";
import { planSummaries, type Sending, sendSummaries } from "../src/reminders/summaries.ts";
import { listen, openBot, TelegramError } from "../src/telegram/bot.ts";
import { tidy } from "../src/tidy.ts";
import { standInBot } from "./app.ts";
import { type Browser, newApp, publicUrl } from "./client.ts";

const lines: string[] = [];
vi.spyOn(process.stdout, "write").mockImplementation((line) => (lines.push(String(line)), true));

const uuid = () => crypto.randomUUID();
const monthly = { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" };

const ok = async (who: Browser, method: string, path: string, body?: unknown) => {
  const answer = await who.send(method, `/api/v1${path}`, body);
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer.body)}`);
  return answer.body;
};
const home = async (who: Browser, name = "Rumah") =>
  `/homes/${(await ok(who, "POST", "/homes", { name, timeZone: "Asia/Jakarta" })).id}`;
const bill = async (who: Browser, path: string, name: string) => {
  const schedules = [{ clientId: uuid(), title: "Tagihan", rule: monthly }];
  return ok(who, "POST", `${path}/things`, { clientId: uuid(), kind: "utility", name, schedules });
};
const dates = async (who: Browser, path: string) =>
  (await ok(who, "GET", `${path}/occurrences?from=2027-01-01&to=2027-02-01`)).items;

const tokenFor = async (who: Browser) =>
  new URL(
    (await ok(who, "POST", "/channels/telegram-link", { agreed: telegramText })).address,
  ).searchParams.get("start")!;

type Named = { thing: { name: string } };
type Shown = { method: string; text: string; buttons: [text: string, data: string][] };

/** The app with a bot, a worker and somebody who types and presses in Telegram. */
async function newWorld() {
  const world = { clock: "2027-01-13T01:00:00Z" };
  const now = () => new Date(world.clock);
  const { bot, calls } = standInBot();
  const app = await newApp({ now, bot });
  const worker = openPool(app.urls.app_worker, "test worker");
  afterAll(() => worker.end());
  const emails: Mail[] = [];
  const how: Sending = {
    sendMail: async (mail) => void emails.push(mail),
    bot,
    sendPush: async () => undefined,
    mailPerDay: 1000,
    publicUrl,
    tokenFor: await openSigner(worker),
    now,
  };
  /** What the bot said since the last look. */
  const said = (): Shown[] =>
    calls.splice(0).map(({ method, body }) => ({
      method,
      text: body.text ?? "",
      buttons: (body.reply_markup?.inline_keyboard ?? []).flat().map((one) => [one.text, one.callback_data]),
    }));
  let updates = 0;
  const post = async (update: object, secret = bot.secret) => {
    const answer = await app.app.request("/telegram", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": secret },
      body: JSON.stringify({ update_id: ++updates, ...update }),
    });
    return answer.status;
  };
  /** One Telegram account in its private chat. */
  const telegram = (id: number, first_name = "Sari", more: object = {}) => {
    const from = { id, is_bot: false, first_name, language_code: "id", ...more };
    const chat = { id, type: "private" };
    return {
      write: async (text: string) => {
        expect(await post({ message: { message_id: 1, from, chat, text } })).toBe(200);
        return said();
      },
      press: async (data: string, messageId = 1) => {
        const message = { message_id: messageId, chat };
        expect(await post({ callback_query: { id: "press", from, message, data } })).toBe(200);
        return said();
      },
    };
  };
  const person = async (name: string) => {
    const browser = await app.newBrowser().signIn(`${name.toLowerCase()}@example.com`);
    await ok(browser, "PATCH", "/me", { name });
    return browser;
  };
  const connected = async (who: Browser, id: number, name?: string) => {
    const account = telegram(id, name);
    await account.press(`link ${await tokenFor(who)}`);
    return account;
  };
  const work = async (clock = world.clock) => {
    world.clock = clock;
    expect(await planSummaries(worker, now())).toBe(0);
    await sendSummaries(worker, how);
    return said();
  };
  const admin = openPool(app.adminUrl, "test admin");
  afterAll(() => admin.end());
  const sql = async (text: string) => (await admin.query(text)).rows;
  const lastId = async () =>
    Number((await sql("select max(provider_id::int) as id from app.delivery"))[0].id);
  return {
    ...app,
    world,
    worker,
    bot,
    sendPush: async () => undefined,
    calls,
    said,
    how,
    emails,
    post,
    telegram,
    person,
    connected,
    work,
    lastId,
    sql,
  };
}

const channelOf = async (who: Browser) =>
  (await ok(who, "GET", "/channels")).items.find(({ kind }: { kind: string }) => kind === "telegram");

test("a link connects one Telegram account after a question, and works only once", async () => {
  const app = await newWorld();
  const { person, telegram, sql } = app;
  const sari = await person("sari");
  expect(await ok(sari, "GET", "/channels")).toMatchObject({
    items: [{ kind: "email" }],
    offers: ["telegram"],
  });
  const wrong = await sari.send("POST", "/api/v1/channels/telegram-link", { agreed: "something" });
  expect(wrong.status).toBe(400);
  const token = await tokenFor(sari);
  expect(token).toMatch(/^[\w-]{43}$/);

  const mine = telegram(7);
  const [question] = await mine.write(`/start ${token}`);
  expect(question).toMatchObject({
    text: expect.stringContaining("milik s…?"),
    buttons: [
      ["Ya, sambungkan", `link ${token}`],
      ["Bukan akunku", "link"],
    ],
  });
  expect(await channelOf(sari)).toBeUndefined();
  expect(await mine.press("link")).toMatchObject([{}, { method: "editMessageText", buttons: [] }]);
  expect(await channelOf(sari)).toBeUndefined();
  expect(await mine.press(`link ${token}`)).toMatchObject([
    { method: "answerCallbackQuery" },
    { method: "editMessageText", text: expect.stringMatching(/^Sudah tersambung/) },
  ]);
  expect(await channelOf(sari)).toMatchObject({ label: "Sari", status: "on" });
  // The same link in other hands.
  const [, old] = await telegram(8).press(`link ${token}`);
  expect(old!.text).toMatch(/^Link ini sudah tidak berlaku/);
  expect(await telegram(8).write(`/start ${token}`)).toMatchObject([{ text: old!.text }]);

  await app.finished();
  const mail = app.mails.findLast(({ to }) => to === "sari@example.com");
  expect(mail).toMatchObject({ subject: "Telegram tersambung ke akunmu" });
  expect(mail!.text).toContain("Telegram Sari baru saja");
  // A link that was still open ends together with the connection.
  const open = await tokenFor(sari);
  await mine.write("/stop");
  expect((await mine.press(`link ${open}`))[1]!.text).toMatch(/^Link ini sudah tidak berlaku/);
  expect(await channelOf(sari)).toBeUndefined();
  await mine.press(`link ${await tokenFor(sari)}`);
  const { id } = await channelOf(sari);
  expect((await sari.send("PATCH", `/api/v1/channels/${id}`, { on: false })).status).toBe(404);
  // An open phone is not enough.
  await sql("update auth.session set created_at = now() - interval '1 hour'");
  const again = await sari.send("POST", "/api/v1/channels/telegram-link", { agreed: telegramText });
  expect(again.body).toMatchObject({ code: "fresh_code_needed" });

  // Signing out everywhere ends a link that still waits.
  await sql("update auth.session set created_at = now()");
  const waiting = await tokenFor(sari);
  await ok(sari, "POST", "/devices/all-off");
  expect((await telegram(8).press(`link ${waiting}`))[1]!.text).toMatch(/^Link ini sudah tidak berlaku/);

  // An account that belongs to somebody else is never taken over.
  const bagas = await person("bagas");
  const [, taken] = await mine.press(`link ${await tokenFor(bagas)}`);
  expect(taken!.text).toMatch(/akun .* yang lain/);
  expect(await channelOf(bagas)).toBeUndefined();

  // Somebody who has not told us a name yet.
  await sql("update app.person set name = null");
  const late = await tokenFor(bagas);
  const [nameless] = await telegram(8).write(`/start ${late}`);
  expect(nameless!.text).toContain("yang baru saja membuat link ini?");
  await sql("update app.telegram_link set expires_at = now() - interval '1 second'");
  const [, gone] = await telegram(8).press(`link ${late}`);
  expect(gone!.text).toMatch(/^Link ini sudah tidak berlaku/);
});

test("only Telegram is heard, once for each update, and only in a private chat", async () => {
  const { post, said, telegram, app, sql } = await newWorld();
  const from = { id: 7, is_bot: false, first_name: "Sari", language_code: "en-GB" };
  const message = { message_id: 1, from, chat: { id: 7, type: "private" }, text: "Hi" };
  expect(await post({ message }, "wrong")).toBe(404);
  expect((await app.request("/telegram", { method: "POST" })).status).toBe(404);
  expect(said()).toEqual([]);
  expect(await post({ message, update_id: 500 })).toBe(200);
  expect(await post({ message, update_id: 500 })).toBe(200);
  expect(said()).toMatchObject([{ text: expect.stringMatching(/^Hi! This Telegram isn't connected/) }]);
  expect(await post({ message: { ...message, chat: { id: -9, type: "group" } } })).toBe(200);
  expect(await post({ something_new: {} })).toBe(200);
  expect(await post({ message: { odd: true } })).toBe(200);
  expect(said()).toEqual([]);
  // Many messages at once fill nothing.
  for (let i = 0; i < 45; i++) await telegram(9).write("spam");
  const rows = await sql("select count(*)::int as n from app.telegram_update");
  expect(rows[0].n).toBeLessThanOrEqual(43);
});

test("the message of a day has buttons, and one press marks a bill as done", async () => {
  const { person, connected, work, lastId, emails, sql } = await newWorld();
  const sari = await person("sari");
  const path = await home(sari);
  await bill(sari, path, "Listrik @toko");
  const mine = await connected(sari, 7);
  const [message, ...more] = await work();
  const [date] = await dates(sari, path);
  const press = (what: string) => `${what} ${date.id} ${date.version}`;
  expect(more).toEqual([]);
  expect(message).toEqual({
    method: "sendMessage",
    text: `1 hal perlu kamu urus\n\n• Listrik @ toko: Tagihan, jatuh tempo Rabu, 20 Januari\n\n${message!.text.split("\n\n")[2]}`,
    buttons: [
      ["Sudah beres", press("done")],
      ["Ingatkan besok", press("snooze")],
    ],
  });
  expect(message!.text).toContain(publicUrl);
  // The email says the same, and does not know of the other one.
  expect(emails).toHaveLength(1);

  await sql("update app.person_setting set last_active_at = now() - interval '50 days'");
  const id = await lastId();
  const [toast, after] = await mine.press(press("done"), id);
  expect(toast).toMatchObject({ method: "answerCallbackQuery", text: expect.stringContaining("Nominalnya") });
  expect(after!.text).toMatch(/^Tidak ada lagi .*\n\n✓ Listrik @ toko: Tagihan, beres\n/);
  expect(after!.buttons).toEqual([["Batalkan yang barusan", expect.stringMatching(/^undo /)]]);
  expect((await dates(sari, path))[0]).toMatchObject({
    status: "done",
    settledOn: "2027-01-13",
    paidUnknown: 1,
  });
  const rows = await sql(
    "select last_active_at > now() - interval '1 day' as is_here from app.person_setting",
  );
  expect(rows).toEqual([{ is_here: true }]);

  // A second press on the old button changes nothing.
  const [again, still] = await mine.press(press("done"), id);
  expect(again!.text).not.toContain("Nominalnya");
  expect(still!.buttons).toEqual(after!.buttons);
  expect((await dates(sari, path))[0]).toMatchObject({ status: "done", paidUnknown: 1 });

  const [undone, back] = await mine.press(after!.buttons[0]![1], id);
  expect(undone!.text).toBe("Sudah dibatalkan.");
  expect(back!.text).toMatch(/^1 hal perlu kamu urus/);
  const [open] = await dates(sari, path);
  expect(open).toMatchObject({ status: "open", paidUnknown: 0 });

  const [quiet, silent] = await mine.press(`snooze ${open.id} ${open.version}`, id);
  const [, twice] = await mine.press(`snooze ${open.id} ${open.version}`, id);
  expect(twice).toEqual(silent);
  expect(quiet!.text).toBe("Oke, besok diingatkan lagi.");
  expect(silent!.text).toContain("diingatkan lagi Kamis, 14 Januari");
  expect((await dates(sari, path))[0]).toMatchObject({ snoozedUntil: "2027-01-14" });
  expect(await work("2027-01-14T01:00:00Z")).toMatchObject([{ text: expect.stringMatching(/^1 hal/) }]);
});

test("an amount that somebody read from the bill is noted, and a usual one is not", async () => {
  const { person, connected, work, lastId } = await newWorld();
  const sari = await person("sari");
  const path = await home(sari);
  await bill(sari, path, "Listrik");
  const mine = await connected(sari, 7);
  const [before] = await dates(sari, path);
  const asked = await ok(sari, "PATCH", `${path}/occurrences/${before.id}`, {
    version: before.version,
    billedIdr: 200_000,
  });
  const payment = { amountIdr: 50_000, paidBy: null, partial: true };
  const body = { clientId: uuid(), version: asked.version, settledOn: "2027-01-13", payment };
  await ok(sari, "POST", `${path}/occurrences/${before.id}/done`, body);
  await work();
  const [open] = await dates(sari, path);
  await mine.press(`done ${open.id} ${open.version}`, await lastId());
  expect((await dates(sari, path))[0]).toMatchObject({ status: "done", paidIdr: 200_000, paidUnknown: 0 });
});

test("several bills are a list, and people at home take one from each other", async () => {
  const { person, connected, work, lastId, sql } = await newWorld();
  const [sari, bagas] = [await person("Sari"), await person("Bagas")];
  const path = await home(sari);
  const { id: bagasId } = await ok(bagas, "GET", "/me");
  await sql(`insert into app.membership (household_id, person_id, role, approved_at)
    values ('${path.split("/")[2]}', '${bagasId}', 'member', now())`);
  await bill(sari, path, "Listrik");
  await bill(sari, path, "Air");
  const mine = await connected(sari, 7);
  const [list] = await work();
  expect(list!.buttons).toEqual([
    ["1. Listrik", expect.stringMatching(/^open /)],
    ["2. Air", expect.stringMatching(/^open /)],
  ]);
  const id = await lastId();
  const [, opened] = await mine.press(list!.buttons[1]![1], id);
  expect(opened!.text).toContain("Yang ini: 2. Air: Tagihan, jatuh tempo Rabu, 20 Januari");
  expect(opened!.buttons.map(([text]) => text)).toEqual([
    "Sudah beres",
    "Saya urus",
    "Ingatkan besok",
    "Kembali ke daftar",
  ]);
  expect((await mine.press("list", id))[1]!.buttons).toEqual(list!.buttons);
  const [, claimed] = await mine.press(opened!.buttons[1]![1], id);
  expect(claimed!.text).toContain("Air: Tagihan, jatuh tempo Rabu, 20 Januari, kamu yang urus");
  const [listrik, air] = (await dates(sari, path)).toSorted((a: Named, b: Named) =>
    b.thing.name.localeCompare(a.thing.name),
  );
  expect(air.claimedBy).toEqual(expect.any(String));

  // Bagas was faster on the page, so the old button only shows how things are now.
  await ok(bagas, "PATCH", `${path}/occurrences/${listrik.id}`, { version: listrik.version, claimed: true });
  const [stale, now] = await mine.press(`claim ${listrik.id} ${listrik.version}`, id);
  expect(stale!.text).toMatch(/^Baru saja ada yang mengubah ini/);
  expect(now!.text).toContain("Listrik: Tagihan, jatuh tempo Rabu, 20 Januari, diurus Bagas");
});

test("dates of one thing are told apart, and a long list still fits", async () => {
  const { person, connected, work, lastId, sql } = await newWorld();
  const sari = await person("Sari");
  const path = await home(sari);
  const schedules = [
    { clientId: uuid(), title: "Pajak /stop", rule: { ...monthly, everyUnit: "year" } },
    { clientId: uuid(), title: "Cicilan", rule: { ...monthly, anchorDate: "2026-12-12" } },
  ];
  await ok(sari, "POST", `${path}/things`, { clientId: uuid(), kind: "vehicle", name: "Mobil", schedules });
  const mine = await connected(sari, 7);
  const [message] = await work();
  const names = message!.buttons.map(([text]) => text);
  expect(names[0]).toBe("1. Mobil: Pajak / stop");
  expect(new Set(names).size).toBe(names.length);
  expect(names.filter((name) => /^\d\. Mobil: Cicilan$/.test(name)).length).toBeGreaterThan(1);
  const [, opened] = await mine.press(message!.buttons[0]![1], await lastId());
  expect(opened!.text).toContain("Yang ini: 1. Mobil: Pajak / stop, jatuh tempo");

  const long = "a.".repeat(40);
  await sql(`update app.thing set name = '${long}'; update app.schedule set title = '${long}'`);
  for (let i = 0; i < 12; i++) await bill(sari, path, `${i}${long}`.slice(0, 80));
  await sql(
    `update app.schedule set title = '${long}'; update app.occurrence set snoozed_until = '2027-01-14'`,
  );
  const [full] = await work("2027-01-14T01:00:00Z");
  expect(full!.text.length).toBeLessThanOrEqual(4096);
  expect(full!.text).toMatch(/dan \d+ lagi/);
});

test("the same bill in two homes is told apart, and an old press offers no old way back", async () => {
  const { person, connected, work, lastId, sql } = await newWorld();
  const sari = await person("Sari");
  const paths = [await home(sari, "Rumah Bandung"), await home(sari, "Rumah Ibu")];
  for (const path of paths) await bill(sari, path, "Listrik");
  const mine = await connected(sari, 7);
  const [message] = await work();
  expect(message!.buttons.map(([text]) => text)).toEqual(["1. Listrik: Tagihan", "2. Listrik: Tagihan"]);
  const id = await lastId();
  const [, opened] = await mine.press(message!.buttons[1]![1], id);
  const [, which] = /Yang ini: 2\. Listrik di (Rumah \w+): /.exec(opened!.text)!;
  // A message that we never heard about still shows how things are after taking back.
  const [, done] = await mine.press(opened!.buttons[0]![1], 5);
  expect(done!.text).toContain("✓ Listrik");
  const [, undone] = await mine.press(done!.buttons[0]![1], 5);
  expect(undone!.text).toContain("• Listrik");
  const path = paths[which === "Rumah Ibu" ? 1 : 0]!;
  const [date] = await dates(sari, path);
  await mine.press(`done ${date.id} ${date.version}`, id);
  expect((await dates(sari, path))[0].status).toBe("done");
  await sql("set session_replication_role = replica; update app.event set at = at - interval '1 hour'");
  const [, late] = await mine.press(`done ${date.id} ${date.version}`, id);
  expect(late!.buttons.map(([text]) => text)).not.toContain("Batalkan yang barusan");

  // Homes whose names look the same leave nothing to tell the bills apart, so only the page can answer.
  await sql(
    "update app.household set name = 'Rumah' || case when name = 'Rumah Ibu' then U&' \\200B ' else '' end; update app.occurrence set status = 'open', settled_on = null",
  );
  await bill(sari, paths[0]!, "Air");
  const [, twins] = await mine.press("list", id);
  expect(twins!.text).toMatch(/1\. Listrik di Rumah: Tagihan.*\n2\. Listrik di Rumah: Tagihan/);
  expect(twins!.buttons).toEqual([]);
});

test("an old button does nothing for somebody who left, or for another account", async () => {
  const { person, connected, work, lastId, sql, telegram } = await newWorld();
  const [sari, bagas] = [await person("sari"), await person("bagas")];
  const path = await home(sari);
  await bill(sari, path, "Listrik");
  const { id: bagasId } = await ok(bagas, "GET", "/me");
  await sql(`insert into app.membership (household_id, person_id, role, approved_at)
    values ('${path.split("/")[2]}', '${bagasId}', 'member', now())`);
  const his = await connected(bagas, 8, "Bagas");
  await work();
  const id = await lastId();
  const [date] = await dates(sari, path);
  await sql(`update app.membership set left_at = now() where person_id = '${bagasId}'`);
  const done = `done ${date.id} ${date.version}`;
  const [refused, empty] = await his.press(done, id);
  expect(refused!.text).toMatch(/tidak ada/);
  expect(empty!.text).not.toContain("Listrik");
  expect(await telegram(9).press(done, id)).toMatchObject([{ text: "Telegram ini tidak tersambung lagi." }]);
  expect(await his.press(`open ${date.id}`, 1)).toMatchObject([{}, { buttons: [] }]);
  for (const odd of ["", "done", "done x y", "undo 1-1", `undo ${"9".repeat(20)}-1`, "link x y"])
    await his.press(odd, id);
  expect((await dates(sari, path))[0]).toMatchObject({ status: "open", version: date.version });
});

test("what only one person can see is never named", async () => {
  const { person, connected, work, sql } = await newWorld();
  const sari = await person("sari");
  const path = await home(sari);
  const { id } = await ok(sari, "GET", "/me");
  await sql(`update app.household set personal_of = '${id}' where id = '${path.split("/")[2]}'`);
  await bill(sari, path, "Kado Bagas");
  await connected(sari, 7);
  const [message] = await work();
  expect(message!.text).toContain("1 hal di ruang pribadimu");
  expect(message!.text).not.toContain("Kado");
  expect(message!.buttons).toEqual([]);
});

test("news arrives too, and ending it takes the agreement back", async () => {
  const { person, connected, work, sql, telegram } = await newWorld();
  const sari = await person("sari");
  const path = await home(sari);
  const { id } = await ok(sari, "GET", "/me");
  const mine = await connected(sari, 7);
  const news = `select app.notify('${id}', '{"code": "you_are_owner", "home": "${path.split("/")[2]}"}')`;
  await sql(news);
  expect(await work()).toMatchObject([
    { text: expect.stringMatching(/^Kamu sekarang juga pemilik Rumah\./) },
  ]);
  const agreed = () => sql("select withdrawn_at is null as is_on from app.consent");
  expect(await agreed()).toEqual([{ is_on: true }]);
  expect(await mine.write("halo")).toMatchObject([{ text: expect.stringContaining("/stop") }]);
  expect(await mine.write("/stop")).toMatchObject([{ text: expect.stringMatching(/^Sudah diputuskan/) }]);
  expect(await agreed()).toEqual([{ is_on: false }]);
  expect(await channelOf(sari)).toBeUndefined();

  await connected(sari, 7);
  const channel = await channelOf(sari);
  const bagas = await person("bagas");
  expect((await bagas.send("POST", `/api/v1/channels/${channel.id}/disconnect`)).status).toBe(404);
  await ok(sari, "POST", `/channels/${channel.id}/disconnect`);
  expect(await agreed()).toEqual([{ is_on: false }, { is_on: false }]);
  expect(await telegram(7).write("halo")).toMatchObject([
    { text: expect.stringMatching(/belum tersambung/) },
  ]);
  // The email is not a chat, and ends in its own way.
  const { items } = await ok(sari, "GET", "/channels");
  expect((await sari.send("POST", `/api/v1/channels/${items[0].id}/disconnect`)).status).toBe(404);
});

test("a blocked bot, a long queue and an answer that never came are not the same", async () => {
  const { person, connected, work, sql, bot, calls, worker, how, telegram } = await newWorld();
  const sari = await person("sari");
  await bill(sari, await home(sari), "Listrik");
  await connected(sari, 7);
  const fails: Error[] = [];
  const call = bot.call;
  bot.call = async (method, body) => {
    const sent = await call(method, body);
    const error = fails.shift();
    if (error) throw error;
    return sent;
  };
  const state = async () =>
    (
      await sql(`select d.status, d.attempts, extract(epoch from send_at - now())::int as wait from app.delivery d
        join app.channel c on c.id = d.channel_id where c.kind = 'telegram'`)
    )[0];
  const again = async () => {
    await sql("update app.delivery set send_at = now() where status <> 'sent'");
    await sendSummaries(worker, how);
  };
  fails.push(new TelegramError("429", false, 300));
  await work();
  expect(await state()).toMatchObject({ status: "retry", attempts: 0 });
  expect((await state()).wait).toBeGreaterThan(290);
  // It never left.
  fails.push(new TelegramError("ECONNREFUSED", false));
  await again();
  expect(await state()).toMatchObject({ status: "retry", attempts: 1 });
  // It may be there, so it is said once more and then never again.
  fails.push(new TelegramError("no_answer", true), new TelegramError("no_answer", true));
  await again();
  expect(await state()).toMatchObject({ status: "unknown", attempts: 2 });
  await again();
  expect(await state()).toMatchObject({ status: "failed", attempts: 3 });
  await again();
  expect(calls).toHaveLength(3); // and the first one, that `work` gave back
  expect(new Set(calls.splice(0).map(({ body }) => body.text)).size).toBe(1);
  expect(await messagesLeft(worker)).toBe(false);

  fails.push(new TelegramError("403", false));
  expect(await work("2027-01-19T01:00:00Z")).toHaveLength(1);
  expect(await channelOf(sari)).toMatchObject({ status: "broken" });
  await sql("delete from app.delivery where status = 'failed'");
  expect(await messagesLeft(worker)).toBe(true);
  expect(await work("2027-01-20T01:00:00Z")).toEqual([]);
  // Somebody who writes to it does not block it any more.
  await telegram(7).write("halo");
  expect(await channelOf(sari)).toMatchObject({ status: "on" });
});

test("a worker that dies twice with a message lets it go", async () => {
  const { person, connected, work, sql, bot, calls, worker, how } = await newWorld();
  const sari = await person("sari");
  await bill(sari, await home(sari), "Listrik");
  await connected(sari, 7);
  const call = bot.call;
  for (const times of [1, 2]) {
    // The first and the second worker stop in the middle.
    bot.call = async (method, body) => {
      await call(method, body);
      await sql("update app.delivery set attempts = attempts + 10 where status = 'sending'");
    };
    await (times === 1 ? work() : sendSummaries(worker, how));
    await sql(`update app.delivery set attempts = attempts - 10, lease_until = now() - interval '1 second'
      where status = 'sending'`);
  }
  await sendSummaries(worker, how);
  await sendSummaries(worker, how);
  expect(calls).toHaveLength(1); // and the first one, that `work` gave back
  const rows = await sql("select status from app.delivery where error_code = 'repeated'");
  expect(rows).toEqual([{ status: "failed" }]);
});

test("without a bot nobody is offered one, and old links and updates are cleared away", async () => {
  const { newBrowser, app } = await newApp();
  const sari = await newBrowser().signIn("sari@example.com");
  expect(await ok(sari, "GET", "/channels")).toMatchObject({ offers: [] });
  const link = await sari.send("POST", "/api/v1/channels/telegram-link", { agreed: telegramText });
  expect(link.status).toBe(404);
  expect((await app.request("/telegram", { method: "POST" })).status).toBe(404);

  const { person, telegram, sql, worker } = await newWorld();
  await tokenFor(await person("sari"));
  await telegram(7).write("halo");
  await tidy(worker);
  const left =
    "select (select count(*)::int from app.telegram_link) as links, (select count(*)::int from app.telegram_update) as updates";
  expect(await sql(left)).toEqual([{ links: 1, updates: 1 }]);
  await sql("update app.telegram_link set expires_at = now() - interval '1 minute'");
  await sql("update app.telegram_update set received_at = now() - interval '3 days'");
  await tidy(worker);
  expect(await sql(left)).toEqual([{ links: 0, updates: 0 }]);
});

test("the client speaks to Telegram, and its token stands in no error", async () => {
  const asked: { url: string; body: object }[] = [];
  let answer: [status: number, body: object] = [200, { ok: true, result: { username: "stand_in_bot" } }];
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (part) => (text += part));
    request.on("end", () => {
      asked.push({ url: request.url!, body: JSON.parse(text) });
      response.writeHead(answer[0], { "Content-Type": "application/json" }).end(JSON.stringify(answer[1]));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const token = `12345:${"x".repeat(35)}`;
  const bot = openBot({ TELEGRAM_BOT_TOKEN: token, TELEGRAM_API_URL: address })!;
  expect([await bot.name(), await bot.name()]).toEqual(["stand_in_bot", "stand_in_bot"]);
  await listen(bot, publicUrl);
  expect(asked).toMatchObject([
    { url: `/bot${token}/getMe` },
    { url: `/bot${token}/setWebhook`, body: { url: `${publicUrl}/telegram`, secret_token: bot.secret } },
  ]);
  expect(bot.secret).toMatch(/^[0-9a-f]{64}$/);

  const failed = async () => bot.call("sendMessage", {}).catch((error: unknown) => error);
  answer = [429, { ok: false, parameters: { retry_after: 12 } }];
  expect(await failed()).toMatchObject({ code: "429", seconds: 12, mayHaveArrived: false });
  answer = [403, { ok: false }];
  expect(await failed()).toMatchObject({ code: "403", mayHaveArrived: false });
  answer = [502, { ok: false }];
  expect(await failed()).toMatchObject({ code: "502", mayHaveArrived: true });
  await new Promise((closed) => server.close(closed));
  await failed(); // the connection that was open
  const gone = (await failed()) as TelegramError;
  expect(gone).toMatchObject({ code: "ECONNREFUSED", mayHaveArrived: false });
  expect(gone.cause).toBeUndefined();
  expect(`${gone.stack} ${JSON.stringify(gone)}`).not.toContain("xxxxx");
  expect(openBot({ TELEGRAM_BOT_TOKEN: undefined, TELEGRAM_API_URL: address })).toBeNull();
});
