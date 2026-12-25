import { expect, test, vi } from "vitest";
import { limits } from "@app/contract";
import { openPool } from "../src/db/pool.ts";
import { type Mail, MailError } from "../src/mail.ts";
import { enoughEmailLeft, takeEmail } from "../src/mail-of-today.ts";
import { planEverySchedule } from "../src/reminders/dates.ts";
import { messagesLeft } from "../src/reminders/late.ts";
import { openSigner } from "../src/reminders/stop-link.ts";
import { planSummaries, type Sending, sendSummaries } from "../src/reminders/summaries.ts";
import { tidy } from "../src/tidy.ts";
import { type Browser, newApp, publicUrl } from "./client.ts";
import { query } from "./postgres.ts";

const lines: string[] = [];
vi.spyOn(process.stdout, "write").mockImplementation((line) => (lines.push(String(line)), true));

const uuid = () => crypto.randomUUID();
const monthly = { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" };
const yearly = (anchorDate: string) => ({ ...monthly, anchorDate, everyUnit: "year" });

const ok = async (who: Browser, method: string, path: string, body?: unknown) => {
  const answer = await who.send(method, `/api/v1${path}`, body);
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer.body)}`);
  return answer.body;
};

const home = async (who: Browser, name = "Rumah") =>
  `/homes/${(await ok(who, "POST", "/homes", { name, timeZone: "Asia/Jakarta" })).id}`;
const bill = async (who: Browser, path: string, name: string, more: object = {}, rule: object = monthly) => {
  const schedules = [{ clientId: uuid(), title: "Tagihan", rule, ...more }];
  return ok(who, "POST", `${path}/things`, { clientId: uuid(), kind: "utility", name, schedules });
};
const messages = async (who: Browser) => (await ok(who, "GET", "/messages")).items;

/** An app with a worker, and a clock that both follow. */
async function newWorld(mailPerDay = 1000) {
  const world = { clock: "2027-01-13T00:30:00Z" };
  const app = await newApp({ now: () => new Date(world.clock) });
  const worker = openPool(app.urls.app_worker, "test worker");
  const sent: Mail[] = [];
  const how: Sending = {
    sendMail: async (mail) => void sent.push(mail),
    bot: null,
    sendPush: async () => undefined,
    mailPerDay,
    publicUrl,
    tokenFor: await openSigner(worker),
    now: () => new Date(world.clock),
  };
  const at = async (clock: string) => {
    world.clock = clock;
    expect(await planSummaries(worker, new Date(clock))).toBe(0);
    await sendSummaries(worker, how);
    return sent.splice(0).map(({ to, subject, text }) => ({ to, subject, text: text.split("\n\n")[0] }));
  };
  const person = async (name: string) => {
    const browser = await app.newBrowser().signIn(`${name}@example.com`);
    const { id } = (await browser.send("GET", "/api/v1/me")).body;
    return { browser, id: id as string };
  };
  const join = (path: string, id: string) =>
    query(
      app.adminUrl,
      `insert into app.membership (household_id, person_id, role, approved_at) values ('${path.split("/")[2]}', '${id}', 'member', now())`,
    );
  const sql = (text: string) => query(app.adminUrl, text);
  return { ...app, world, worker, sent, how, at, person, join, sql };
}

test("each person gets one message a day, at their hour and in their language", async () => {
  const { at, person, join } = await newWorld();
  const [sari, john] = [await person("sari"), await person("john")];
  await ok(john.browser, "PATCH", "/me", { locale: "en", remindAt: "08:15" });
  const path = await home(sari.browser);
  await join(path, john.id);
  await bill(sari.browser, path, "Listrik");
  await bill(sari.browser, path, "Air");

  expect(await at("2027-01-12T23:59:00Z")).toEqual([]);
  expect(await at("2027-01-13T00:00:00Z")).toEqual([
    {
      to: "sari@example.com",
      subject: "2 hal perlu kamu urus",
      text: "- Listrik: Tagihan, jatuh tempo Rabu, 20 Januari\n- Air: Tagihan, jatuh tempo Rabu, 20 Januari",
    },
  ]);
  expect(await at("2027-01-13T01:14:00Z")).toEqual([]);
  expect(await at("2027-01-13T01:15:00Z")).toMatchObject([
    { to: "john@example.com", subject: "2 things need you" },
  ]);
  expect(await at("2027-01-13T05:00:00Z")).toEqual([]);
  // Nothing new on the days between.
  expect(await at("2027-01-14T05:00:00Z")).toEqual([]);

  const [message, ...more] = await messages(sari.browser);
  expect([more, message]).toMatchObject([[], { day: "2027-01-13", readAt: null }]);
  expect(message.dates).toMatchObject([
    { thing: { name: "Listrik" }, title: "Tagihan", day: "2027-01-20", status: "open" },
    { thing: { name: "Air" } },
  ]);
  await ok(sari.browser, "POST", `/messages/${message.id}/read`);
  expect((await messages(sari.browser))[0]!.readAt).toEqual(expect.any(String));
  // A message of somebody else does not exist.
  expect((await john.browser.send("POST", `/api/v1/messages/${message.id}/read`)).status).toBe(404);
});

test("a token probably runs out and a warranty ends, and neither is a bill that is due", async () => {
  const { at, person } = await newWorld();
  const { browser } = await person("sari");
  const path = await home(browser);
  const token = { mode: "estimated", anchorDate: "2026-12-17", everyN: 30 };
  await bill(browser, path, "Token", { template: "electricity-token", remindDays: [-3, 0, 7] }, token);
  const warranty = { mode: "once", anchorDate: "2027-01-20" };
  await bill(browser, path, "Kulkas", { title: "Garansi", template: "warranty", remindDays: [-7] }, warranty);
  expect(await at("2027-01-13T01:00:00Z")).toMatchObject([
    {
      text: "- Token: Tagihan, kira-kira habis Sabtu, 16 Januari\n- Kulkas: Garansi, berakhir Rabu, 20 Januari",
    },
  ]);
  expect(await at("2027-01-16T01:00:00Z")).toMatchObject([
    { text: "- Token: Tagihan, kira-kira habis hari ini" },
  ]);
  expect(await at("2027-01-23T01:00:00Z")).toMatchObject([
    { text: "- Token: Tagihan, mungkin sudah habis sejak Sabtu, 16 Januari" },
  ]);
  // The page needs both to say the same as the email.
  expect((await messages(browser)).at(-1).dates).toMatchObject([
    { mode: "estimated", template: "electricity-token" },
    { mode: "once", template: "warranty" },
  ]);
});

test("what is paid, snoozed or closed asks for nothing, and a date that moves asks again", async () => {
  const { at, person, how } = await newWorld();
  const { browser } = await person("sari");
  const path = await home(browser);
  const dateOf = async (name: string) => {
    const { items } = await ok(browser, "GET", `${path}/occurrences?from=2027-01-01&to=2027-02-01`);
    return items.find((date: { thing: { name: string } }) => date.thing.name === name);
  };
  for (const name of ["Listrik", "Air", "Internet", "Sampah"]) await bill(browser, path, name);
  const change = async (name: string, body: object) => {
    const { id, version } = await dateOf(name);
    return ok(browser, "PATCH", `${path}/occurrences/${id}`, { version, ...body });
  };
  const pay = async (name: string) => {
    const { id, version } = await dateOf(name);
    const done = { clientId: uuid(), version, settledOn: "2027-01-12" };
    return ok(browser, "POST", `${path}/occurrences/${id}/done`, done);
  };
  await pay("Listrik");
  await change("Air", { snoozedUntil: "2027-01-15" });
  expect(await at("2027-01-13T01:00:00Z")).toMatchObject([
    { text: expect.stringMatching(/^- Internet: .*\n- Sampah: .*$/) },
  ]);
  expect(await at("2027-01-15T01:00:00Z")).toMatchObject([{ text: expect.stringMatching(/^- Air: .*$/) }]);
  await change("Internet", { movedTo: "2027-01-23" });
  expect(await at("2027-01-16T01:00:00Z")).toEqual([
    {
      to: "sari@example.com",
      subject: "1 hal perlu kamu urus",
      text: "- Internet: Tagihan, jatuh tempo Sabtu, 23 Januari",
    },
  ]);
  // Paid between the plan and the sending.
  for (const name of ["Air", "Sampah"]) await pay(name).catch(() => undefined);
  const sendMail = vi.fn(how.sendMail);
  how.sendMail = sendMail;
  const day = "2027-01-22T01:00:00Z";
  expect(await at(day)).toMatchObject([
    { text: expect.stringMatching(/^- Internet: Tagihan, jatuh tempo besok$/) },
  ]);
  expect(sendMail).toHaveBeenCalledTimes(1);
});

test("a server that was away for days sends one message with everything", async () => {
  const { at, person, how, worker, world } = await newWorld();
  const { browser } = await person("sari");
  await bill(browser, await home(browser), "Listrik");
  // The first email stays behind, because the email company is away.
  const { sendMail } = how;
  how.sendMail = () => Promise.reject(new MailError(500));
  expect(await at("2027-01-13T01:00:00Z")).toEqual([]);
  how.sendMail = sendMail;
  world.clock = "2027-01-22T01:00:00Z";
  expect(await at(world.clock)).toEqual([
    {
      to: "sari@example.com",
      subject: "1 hal perlu kamu urus",
      text: "- Listrik: Tagihan, sudah lewat sejak Rabu, 20 Januari",
    },
  ]);
  expect(await messagesLeft(worker)).toBe(true);
  expect(await messages(browser)).toHaveLength(2);
  expect(await at("2027-01-23T01:00:00Z")).toEqual([]);
});

test("the person in charge is told, or whoever took it, and the backup shortly before", async () => {
  const { at, person, join } = await newWorld();
  const [sari, bagas, mia] = [await person("sari"), await person("bagas"), await person("mia")];
  const path = await home(sari.browser);
  for (const { id } of [bagas, mia]) await join(path, id);
  await bill(sari.browser, path, "Listrik", { assigneeId: bagas.id, backupId: mia.id });
  const to = async (clock: string) => (await at(clock)).map((mail) => mail.to.split("@")[0]).toSorted();
  expect(await to("2027-01-13T01:00:00Z")).toEqual(["bagas"]);
  expect(await to("2027-01-19T01:00:00Z")).toEqual(["bagas", "mia"]);
  const [date] = (await ok(sari.browser, "GET", `${path}/occurrences?from=2027-01-01&to=2027-01-31`)).items;
  await ok(sari.browser, "PATCH", `${path}/occurrences/${date.id}`, { version: 1, claimed: true });
  expect(await to("2027-01-20T01:00:00Z")).toEqual(["sari"]);
});

test("a bill does not go silent because whoever takes care of it muted the home", async () => {
  const { at, person, join, sql } = await newWorld();
  const [sari, bagas] = [await person("sari"), await person("bagas")];
  const path = await home(sari.browser);
  await join(path, bagas.id);
  await bill(sari.browser, path, "Listrik", { assigneeId: bagas.id });
  await bill(sari.browser, path, "Air");
  const mute = (muted: boolean) =>
    sql(`update app.membership set muted = ${muted} where person_id = '${bagas.id}'`);
  const { items } = await ok(sari.browser, "GET", `${path}/occurrences?from=2027-01-01&to=2027-01-31`);
  const water = items.find(({ thing }: { thing: { name: string } }) => thing.name === "Air");
  await ok(bagas.browser, "PATCH", `${path}/occurrences/${water.id}`, { version: 1, claimed: true });
  await mute(true);
  const [mail, ...others] = await at("2027-01-13T01:00:00Z");
  expect(others).toEqual([]);
  expect(mail).toMatchObject({ to: "sari@example.com" });
  expect(mail!.text).toContain("Listrik");
  expect(mail!.text).toContain("Air");
  await mute(false);
  expect((await at("2027-01-19T01:00:00Z")).map(({ to }) => to)).toEqual(["bagas@example.com"]);
});

test("somebody who left, muted the home or ended the emails gets none", async () => {
  const { at, person, join, sql } = await newWorld();
  const [sari, bagas, mia] = [await person("sari"), await person("bagas"), await person("mia")];
  const path = await home(sari.browser);
  for (const { id } of [bagas, mia]) await join(path, id);
  await bill(sari.browser, path, "Listrik");
  const [email] = (await ok(sari.browser, "GET", "/channels")).items;
  expect(email).toMatchObject({ kind: "email", label: null, status: "on", isThis: false });
  await ok(sari.browser, "PATCH", `/channels/${email.id}`, { on: false });
  expect((await bagas.browser.send("PATCH", `/api/v1/channels/${email.id}`, { on: true })).status).toBe(404);
  await sql(`update app.membership set muted = true where person_id = '${bagas.id}'`);
  await sql(
    `update app.membership set left_at = now() where person_id = '${mia.id}'; delete from app.delivery where kind = 'notice'`,
  );
  expect(await at("2027-01-13T01:00:00Z")).toEqual([]);
  expect(await messages(sari.browser)).toHaveLength(1);
  expect([await messages(bagas.browser), await messages(mia.browser)]).toEqual([[], []]);
});

test("a person who leaves no longer sees what the old messages were about", async () => {
  const { at, person, join, sql } = await newWorld();
  const [sari, bagas] = [await person("sari"), await person("bagas")];
  const path = await home(sari.browser);
  await join(path, bagas.id);
  await bill(sari.browser, path, "Listrik");
  await at("2027-01-13T01:00:00Z");
  expect((await messages(bagas.browser))[0].dates).toHaveLength(1);
  await sql(`update app.membership set left_at = now() where person_id = '${bagas.id}'`);
  expect((await messages(bagas.browser))[0].dates).toEqual([]);
});

test("an email about the private space has no names, and one about two homes says which", async () => {
  const { at, person, sql } = await newWorld();
  const { browser, id } = await person("sari");
  const mine = await home(browser, "Diam-diam");
  await sql(`update app.household set personal_of = '${id}' where id = '${mine.split("/")[2]}'`);
  await bill(browser, mine, "Rahasia");
  await bill(browser, await home(browser, "Rumah\n\nIbu"), "Air");
  await bill(browser, await home(browser, "Kontrakan"), "Listrik");
  const [mail] = await at("2027-01-13T01:00:00Z");
  expect(mail!.text!.split("\n").toSorted()).toEqual([
    "- 1 hal di ruang pribadimu",
    "- Air di Rumah Ibu: Tagihan, jatuh tempo Rabu, 20 Januari",
    "- Listrik di Kontrakan: Tagihan, jatuh tempo Rabu, 20 Januari",
  ]);
});

test("a worker that dies while it sends repeats the same words with the same key", async () => {
  const { person, how, worker, sent, sql, world } = await newWorld();
  const { browser } = await person("sari");
  const path = await home(browser);
  const thing = await bill(browser, path, "Listrik");
  const now = new Date(world.clock);
  await planSummaries(worker, now);
  let mail: Mail | undefined;
  const dying = Promise.withResolvers<void>();
  void sendSummaries(worker, {
    ...how,
    sendMail: (first) => ((mail = first), dying.resolve(), new Promise(() => {})),
  });
  await dying.promise;

  // Nobody else takes it for two minutes. Meanwhile the name changes, and the words must not.
  await Promise.all([sendSummaries(worker, how), planSummaries(worker, now)]);
  expect(sent).toEqual([]);
  await ok(browser, "PATCH", `${path}/things/${thing.id}`, { version: 1, name: "Token" });
  await sql("update app.delivery set lease_until = now() - interval '1 second' where status = 'sending'");
  await Promise.all([sendSummaries(worker, how), sendSummaries(worker, how)]);
  expect(sent).toEqual([mail]);
  await sendSummaries(worker, how);
  expect(sent).toHaveLength(1);
});

test("two workers at once make and send one message", async () => {
  const { person, how, worker, sent, world } = await newWorld();
  const { browser } = await person("sari");
  await bill(browser, await home(browser), "Listrik");
  const now = new Date(world.clock);
  await Promise.all([1, 2, 3].map(() => planSummaries(worker, now)));
  await Promise.all([1, 2, 3].map(() => sendSummaries(worker, how)));
  expect(sent).toHaveLength(1);
  expect(await messages(browser)).toHaveLength(1);
});

test("a refused email is tried again later, and an address that is wrong is not", async () => {
  const { person, how, worker, world, sql } = await newWorld();
  const { browser } = await person("sari");
  await bill(browser, await home(browser), "Listrik");
  await planSummaries(worker, new Date(world.clock));
  let tries = 0;
  const refuses = (status: number) => ({
    ...how,
    sendMail: () => (tries++, Promise.reject(new MailError(status))),
  });
  await sendSummaries(worker, refuses(500));
  await sendSummaries(worker, refuses(500));
  expect(tries).toBe(1);
  await sql("update app.delivery set send_at = now()");
  await sendSummaries(worker, refuses(422));
  await sql("update app.delivery set send_at = now()");
  await sendSummaries(worker, how);
  expect(tries).toBe(2);

  await sql("update app.delivery set status = 'retry', attempts = 4 where channel_id is not null");
  await sendSummaries(worker, refuses(500));
  expect(await messagesLeft(worker)).toBe(false);
});

test("a message that cannot be written does not hold back the others", async () => {
  const { person, how, worker, sent, world, sql } = await newWorld();
  const [sari, bagas] = [await person("sari"), await person("bagas")];
  for (const { browser } of [sari, bagas]) await bill(browser, await home(browser), "Listrik");
  await planSummaries(worker, new Date(world.clock));
  const tokenFor = (personId: string) => {
    if (personId === sari.id) throw new Error("broken");
    return "token";
  };
  await sendSummaries(worker, { ...how, tokenFor });
  expect(sent.map(({ to }) => to)).toEqual(["bagas@example.com"]);
  // The mistake is ours, so somebody has to hear of it.
  expect(await messagesLeft(worker)).toBe(true);
  await sql("update app.delivery set id = '01900000-0000-7000-8000-000000000001' where status = 'retry'"); // as if it was made long ago
  expect(await messagesLeft(worker)).toBe(false);
});

test("codes and reminders each keep a part of the emails of a day", async () => {
  const { person, how, worker, sent, world, web, newBrowser, sql } = await newWorld(10);
  const { browser } = await person("sari");
  await bill(browser, await home(browser), "Listrik");
  await planSummaries(worker, new Date(world.clock));
  // One code left already.
  for (let i = 1; i < 6; i++) expect(await takeEmail(web, "code", 10)).toBe(true);
  expect(await takeEmail(web, "code", 10)).toBe(false);
  await sendSummaries(worker, how);
  expect(sent).toHaveLength(1);

  await sql("delete from app.rate_limit where key like 'mail%'");
  expect(await enoughEmailLeft(worker, 10)).toBe(true);
  for (let i = 0; i < 6; i++) expect(await takeEmail(worker, "reminder", 10)).toBe(true);
  expect(await takeEmail(worker, "reminder", 10)).toBe(false);
  expect(await enoughEmailLeft(worker, 10)).toBe(false);
  await newBrowser().signIn("bagas@example.com");
});

test("an email company that is away does not use up the emails of the day", async () => {
  const { person, how, worker, sent, world, sql } = await newWorld(2);
  const { browser } = await person("sari");
  await sql("delete from app.rate_limit where key like 'mail%'");
  await bill(browser, await home(browser), "Listrik");
  await planSummaries(worker, new Date(world.clock));
  for (let i = 0; i < 3; i++) {
    await sendSummaries(worker, { ...how, sendMail: () => Promise.reject(new MailError(500)) });
    await sql("update app.delivery set send_at = now()");
  }
  await sendSummaries(worker, how);
  expect(sent).toHaveLength(1);
});

test("nothing leaves after somebody left the home, or on another day", async () => {
  const { person, how, worker, sent, world, sql, join } = await newWorld();
  const [sari, bagas] = [await person("sari"), await person("bagas")];
  const path = await home(sari.browser);
  await join(path, bagas.id);
  await bill(sari.browser, path, "Listrik");
  await planSummaries(worker, new Date(world.clock));
  await sendSummaries(worker, { ...how, sendMail: () => Promise.reject(new MailError(500)) });
  await sql(`update app.membership set left_at = now() where person_id = '${bagas.id}';
    delete from app.delivery where kind = 'notice';
    update app.delivery set send_at = now()`);
  world.clock = "2027-01-14T00:30:00Z";
  await sendSummaries(worker, how);
  expect(sent).toEqual([]);
});

test("somebody who left before the second try gets nothing, and the others do", async () => {
  const { person, how, worker, sent, world, sql, join } = await newWorld();
  const [sari, bagas] = [await person("sari"), await person("bagas")];
  const path = await home(sari.browser);
  await join(path, bagas.id);
  await bill(sari.browser, path, "Listrik");
  await planSummaries(worker, new Date(world.clock));
  await sendSummaries(worker, { ...how, sendMail: () => Promise.reject(new MailError(500)) });
  await sql(`update app.membership set left_at = now() where person_id = '${bagas.id}';
    delete from app.delivery where kind = 'notice';
    update app.delivery set send_at = now()`);
  await sendSummaries(worker, how);
  expect(sent.map(({ to }) => to)).toEqual(["sari@example.com"]);
});

test("what is paid, sold or closed between the plan and the email is not in it", async () => {
  const { person, how, worker, sent, world, sql } = await newWorld();
  const { browser } = await person("sari");
  const [path, closing] = [await home(browser), await home(browser)];
  const things = [];
  for (const name of ["Listrik", "Air", "Motor"]) things.push(await bill(browser, path, name));
  await bill(browser, closing, "Kontrakan");
  await planSummaries(worker, new Date(world.clock));
  const { items } = await ok(browser, "GET", `${path}/occurrences?from=2027-01-01&to=2027-01-31`);
  const done = { clientId: uuid(), version: 1, settledOn: "2027-01-12" };
  await ok(browser, "POST", `${path}/occurrences/${items[0].id}/done`, done);
  await ok(browser, "POST", `${path}/things/${things[2].id}/archive`, { version: 1, archived: true });
  await sql(`update app.household set deleted_at = now(), erase_after = now() + interval '30 days'
    where id = '${closing.split("/")[2]}'`);
  await sendSummaries(worker, how);
  expect(sent.map(({ text }) => text.split("\n\n")[0])).toEqual([
    "- Air: Tagihan, jatuh tempo Rabu, 20 Januari",
  ]);
});

test("the message of a new day waits for the one that is in the air", async () => {
  const { person, how, worker, sent, world } = await newWorld();
  const { browser } = await person("sari");
  await bill(browser, await home(browser), "Listrik", { remindDays: [-7, -6] });
  await planSummaries(worker, new Date(world.clock));
  const inTheAir = Promise.withResolvers<void>();
  const arrives = Promise.withResolvers<void>();
  let first = 0;
  const sendMail = () => (first++, inTheAir.resolve(), arrives.promise);
  const slow = sendSummaries(worker, { ...how, sendMail });
  await inTheAir.promise;
  world.clock = "2027-01-14T00:30:00Z";
  await planSummaries(worker, new Date(world.clock));
  await sendSummaries(worker, how);
  expect(sent).toEqual([]);
  arrives.resolve();
  await slow;
  await sendSummaries(worker, how);
  // One for each day, whoever of the two sends the second.
  expect(first + sent.length).toBe(2);
});

test("somebody who waits to be let in is told nothing", async () => {
  const { at, person, sql } = await newWorld();
  const [sari, bagas] = [await person("sari"), await person("bagas")];
  const path = await home(sari.browser);
  await sql(`insert into app.membership (household_id, person_id, role)
    values ('${path.split("/")[2]}', '${bagas.id}', 'member')`);
  await bill(sari.browser, path, "Listrik");
  expect((await at("2027-01-13T01:00:00Z")).map(({ to }) => to)).toEqual(["sari@example.com"]);
  expect(await messages(bagas.browser)).toEqual([]);
});

test("when every email is refused, the alarm rings", async () => {
  const { person, how, worker, world, sql } = await newWorld();
  const { browser } = await person("sari");
  await bill(browser, await home(browser), "Listrik");
  await planSummaries(worker, new Date(world.clock));
  await sendSummaries(worker, { ...how, sendMail: () => Promise.reject(new MailError(422)) });
  expect(await messagesLeft(worker)).toBe(false);
  await sql(`insert into app.delivery (person_id, channel_id, kind, slot, status)
    select person_id, id, 'day', '2027-01-12', 'sent' from app.channel`);
  expect(await messagesLeft(worker)).toBe(true);
});

test("a name cannot bring a link or a line of its own into our email", async () => {
  const { at, person } = await newWorld();
  const { browser } = await person("sari");
  await bill(browser, await home(browser), "Buka https://evil.example/a\n\nSalam \u202eibu");
  const [mail] = await at("2027-01-13T01:00:00Z");
  expect(mail!.text).toBe("- Buka https evil. example/a Salam ibu: Tagihan, jatuh tempo Rabu, 20 Januari");
});

test("no way to write a dot makes a web address, and numbers stay as they are", async () => {
  const { at, person } = await newWorld();
  const { browser } = await person("sari");
  await bill(
    browser,
    await home(browser),
    "kafe\u0301.example a。example b．example 1.example x.\u217dom Rp 1.500.000 (dll.)...",
  );
  const [mail] = await at("2027-01-13T01:00:00Z");
  expect(mail!.text).toContain(
    "- kafe\u0301. example a. example b. example 1. example x. \u217dom Rp 1.500.000 (dll.)...:",
  );
});

test("a name with letters written as numbers brings no address either", async () => {
  const { at, person } = await newWorld();
  const { browser } = await person("sari");
  const name = "www.%65xample.%63om/a www.1%2Eexample%2Ecom www.\uff0563om Diskon 50% (20%)";
  await bill(browser, await home(browser), name);
  const [mail] = await at("2027-01-13T01:00:00Z");
  expect(mail!.text).toContain(
    "- www.% 65xample.% 63om/a www.1% 2Eexample% 2Ecom www.% 63om Diskon 50% (20%):",
  );
});

test("first comes what can still be paid in time, then what has no day, then what is late", async () => {
  const { at, person, sql } = await newWorld();
  const { browser } = await person("sari");
  const path = await home(browser);
  const days = { Lama: "2026-12-20", Telat: "2027-01-05", Nanti: "2027-01-20", Besok: "2027-01-14" };
  for (const [name, day] of Object.entries(days)) await bill(browser, path, name, {}, yearly(day));
  await bill(browser, path, "Kosong", {}, yearly("2027-03-01"));
  // Written down at one in the morning of the 6th in Jakarta, which is still the 5th in London.
  await sql(`update app.occurrence set due_on = null, needs_date = true, created_at = '2027-01-05T18:00:00Z'
    where due_on = '2027-03-01'`);
  const names = async (clock: string) =>
    [...(await at(clock))[0]!.text!.matchAll(/^- (\w+):/gm)].map(([, name]) => name);
  expect(await names("2027-01-12T01:00:00Z")).not.toContain("Kosong");
  await sql("delete from app.delivery");
  expect(await names("2027-01-13T01:00:00Z")).toEqual(["Besok", "Nanti", "Kosong", "Telat", "Lama"]);
});

test("the link in the email ends the emails without a sign-in, and does nothing else", async () => {
  const { at, app, person, sent, how, worker, world } = await newWorld();
  const [sari, bagas] = [await person("sari"), await person("bagas")];
  await bill(sari.browser, await home(sari.browser), "Listrik");
  await planSummaries(worker, new Date(world.clock));
  await sendSummaries(worker, how);
  const [mail] = sent.splice(0);
  const token = /stop-email#(\S+)$/.exec(mail!.text)![1]!;
  expect(mail!.stopUrl).toBe(`${publicUrl}/api/v1/mail/unsubscribe?token=${token}`);
  const stop = (value: string) =>
    // As a mail program does it: no page, no cookie, a form.
    app.request(`/api/v1/mail/unsubscribe?token=${encodeURIComponent(value)}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "List-Unsubscribe=One-Click",
    });
  const [personId, channelId, signature] = token.split(".");
  for (const wrong of [
    "",
    "x",
    `${bagas.id}.${channelId}.${signature}`,
    `${personId}.${channelId}.`,
    `${token}.x`,
  ])
    expect((await stop(wrong)).status, wrong).toBe(410);
  const status = async () => (await ok(sari.browser, "GET", "/channels")).items[0].status;
  expect(await status()).toBe("on");
  expect((await app.request(`/api/v1/mail/unsubscribe?token=${token}`)).status).toBe(404);
  expect([(await stop(token)).status, (await stop(token)).status, await status()]).toEqual([204, 204, "off"]);
  expect(await at("2027-01-19T01:00:00Z")).toEqual([]);
});

test("a phone that travels gets one message for a day", async () => {
  const { at, person } = await newWorld();
  const { browser } = await person("sari");
  const path = await home(browser);
  await bill(browser, path, "Listrik", { remindDays: [-8, -7, -6] });
  await ok(browser, "PATCH", "/me", { timeZone: "Asia/Jayapura" });
  expect(await at("2027-01-12T22:30:00Z")).toHaveLength(1);
  // In Los Angeles it is still the day before.
  await ok(browser, "PATCH", "/me", { timeZone: "America/Los_Angeles" });
  expect(await at("2027-01-12T23:00:00Z")).toEqual([]);
  expect(await at("2027-01-13T16:00:00Z")).toEqual([]);
  expect(await at("2027-01-14T16:00:00Z")).toHaveLength(1);
});

test("every schedule gets its dates, and a broken one does not stop the others", async () => {
  const { person, worker, sql } = await newWorld();
  const { browser } = await person("sari");
  const path = await home(browser);
  const broken = await bill(browser, path, "Rusak");
  await bill(browser, path, "Listrik");
  const deleted = await bill(browser, path, "Lama");
  await ok(browser, "POST", `${path}/things/${deleted.id}/delete`, { version: 1 });
  await sql(`
    create function app.break_it() returns trigger language plpgsql as $$ begin
      if new.schedule_id = '${broken.schedules[0].id}' then raise exception 'broken'; end if; return new; end $$;
    create trigger break_it before insert on app.occurrence for each row execute function app.break_it()`);
  lines.length = 0;
  const now = new Date("2027-04-10T00:00:00Z");
  expect(await planEverySchedule(worker, now)).toBe(false);
  for (let i = 0; i < 9; i++) await bill(browser, path, `Lain ${i}`);
  expect(await planEverySchedule(worker, now)).toBe(true);
  const { items } = await ok(browser, "GET", `${path}/occurrences?from=2027-01-01&to=2027-12-31`);
  const daysOf = (name: string) =>
    items
      .filter((date: { thing: { name: string } }) => date.thing.name === name)
      .map(({ day }: { day: string }) => day);
  expect(daysOf("Listrik")).toEqual([1, 2, 3, 4, 5].map((month) => `2027-0${month}-20`));
  expect(daysOf("Rusak")).toEqual(["2027-01-20", "2027-02-20"]);
  expect(lines.join("")).toContain("a schedule cannot be planned");
  expect(lines.join("")).not.toContain("Rusak");
});

test("a home with very many late dates still gets a message", async () => {
  const { at, person } = await newWorld();
  const { browser } = await person("sari");
  const path = await home(browser);
  const daily = { mode: "fixed", anchorDate: "2026-06-01", everyN: 1, everyUnit: "day" };
  for (let i = 0; i < 4; i++) await bill(browser, path, `Harian ${i}`, {}, daily);
  await bill(browser, path, "Listrik");
  const [mail] = await at("2027-01-13T01:00:00Z");
  // What is new or still to do comes first.
  expect(mail!.text).toMatch(/^- Listrik: Tagihan, jatuh tempo Rabu, 20 Januari\n/);
  expect(mail!.text!.split("\n")).toHaveLength(21);
  expect(mail!.text).toMatch(/\n- dan \d+ lagi$/);
  expect((await messages(browser))[0].dates).toHaveLength(limits.pageSizeMax);
});

test("old messages are cleared away, except about a date that is still open", async () => {
  const { at, person, worker, sql } = await newWorld();
  const { browser } = await person("sari");
  await bill(browser, await home(browser), "Listrik");
  await at("2027-01-13T01:00:00Z");
  await sql(`
    insert into app.delivery (id, person_id, kind, slot, status, sent_at)
      select uuidv7(interval '-2 years'), id, 'day', '2025-01-01', 'sent', now() from app.person;
    insert into app.delivery (id, person_id, kind, slot, status, sent_at)
      select uuidv7(interval '-2 years'), id, 'day', '2025-01-02', 'sent', now() from app.person;
    insert into app.delivery_item (delivery_id, occurrence_id, remind_on)
      select d.id, (select id from app.occurrence limit 1), '2025-01-02' from app.delivery d where slot = '2025-01-02'`);
  await tidy(worker);
  expect((await messages(browser)).map(({ day }: { day: string }) => day)).toEqual([
    "2027-01-13",
    "2025-01-02",
  ]);
});

test("news about a home comes by email at once, when it is still true", async () => {
  const { at, person, sql } = await newWorld();
  const [sari, john] = [await person("sari"), await person("john")];
  await ok(sari.browser, "PATCH", "/me", { name: "Sari" });
  await ok(john.browser, "PATCH", "/me", { locale: "en", name: "John evil.example" });
  const path = await home(sari.browser, "Rumah Sari");
  const night = "2027-01-13T18:00:00Z";
  const invite = async () => {
    const { token } = await ok(sari.browser, "POST", `${path}/invitations`);
    await ok(john.browser, "POST", "/invitations/accept", { token });
  };
  await invite();
  expect(await at(night)).toEqual([
    {
      to: "sari@example.com",
      subject: "Ada yang mau ikut masuk ke rumahmu",
      text: "John evil. example mau ikut masuk ke Rumah Sari. Kalau kamu kenal orangnya, izinkan di aplikasi. Kalau tidak, tolak saja.",
    },
  ]);
  const member = `${path}/members/${john.id}`;
  await ok(sari.browser, "POST", `${member}/approve`);
  expect(await at(night)).toMatchObject([{ to: "john@example.com", subject: "You are in" }]);
  await sql("update auth.session set fresh_until = now() + interval '1 hour'");
  await ok(sari.browser, "PATCH", member, { role: "owner" });
  expect(await at(night)).toMatchObject([{ to: "john@example.com", subject: "You are now an owner" }]);
  await ok(john.browser, "POST", `${member}/leave`);

  // Asked and let in before the email left: only the second one is still news.
  await sql("delete from app.delivery");
  await invite();
  await ok(sari.browser, "POST", `${member}/approve`);
  expect(await at(night)).toMatchObject([{ to: "john@example.com", subject: "You are in" }]);
  await ok(sari.browser, "POST", `${member}/leave`);
  // A name from after that day is not theirs to read.
  await sql("update app.household set name = 'Rumah Baru'");
  const [gone] = await at(night);
  expect(gone?.text).toContain("You were removed from Rumah Sari.");
});

test("when the emails for news are used up, reminders still leave and the news waits", async () => {
  const { person, how, worker, sent, world, join, sql } = await newWorld(10);
  const [sari, bagas] = [await person("sari"), await person("bagas")];
  const path = await home(sari.browser);
  await sql("delete from app.rate_limit where key like 'mail%'");
  const news = (code: string) =>
    sql(`select app.notify('${sari.id}', '{"code": "${code}", "home": "${path.split("/")[2]}"}')`);
  await news("welcome_home");
  expect(await takeEmail(worker, "news", 10)).toBe(true);
  await join(path, bagas.id);
  await bill(sari.browser, path, "Listrik");
  await planSummaries(worker, new Date(world.clock));
  await sendSummaries(worker, how);
  expect(sent.splice(0).map(({ subject }) => subject)).toEqual(Array(2).fill("1 hal perlu kamu urus"));
  // It waits on purpose, so nobody has to get up for it.
  await sql(
    "update app.delivery set id = '01900000-0000-7000-8000-000000000001' where kind = 'notice' and channel_id is not null",
  );
  expect(await messagesLeft(worker)).toBe(true);
  await sql("delete from app.rate_limit where key like 'mail%'; update app.delivery set send_at = now()");
  await sendSummaries(worker, how);
  expect(sent.splice(0).map(({ subject }) => subject)).toEqual(["Kamu sudah boleh masuk"]);

  // And the other way around.
  await sql("delete from app.rate_limit where key like 'mail%'; delete from app.delivery");
  for (let i = 0; i < 6; i++) expect(await takeEmail(worker, "reminder", 10)).toBe(true);
  await planSummaries(worker, new Date(world.clock));
  await news("welcome_home");
  await sendSummaries(worker, how);
  expect(sent.map(({ subject }) => subject)).toEqual(["Kamu sudah boleh masuk"]);
});
