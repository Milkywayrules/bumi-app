import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brand } from "@app/contract";
import { getRequestListener } from "@hono/node-server";
import { afterAll, expect, test, vi } from "vitest";
import type { createApp } from "../src/http/app.ts";
import { buildApp } from "./app.ts";
import { Browser } from "./client.ts";
import { newDatabase } from "./database.ts";
import { query } from "./postgres.ts";

// The tool as people run it, with a real server and a stand-in for the browser of its person.
vi.spyOn(process.stdout, "write").mockImplementation(() => true);

let app: ReturnType<typeof createApp> | undefined;
const server = createServer((request, answer) => void getRequestListener(app!.fetch)(request, answer));
await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const { adminUrl, urls } = await newDatabase();
const parts = buildApp(urls, address);
app = parts.app;
const folder = mkdtempSync(join(tmpdir(), "cli-"));
afterAll(async () => {
  server.close();
  await parts.close();
  rmSync(folder, { recursive: true });
});

const main = new URL("../../../packages/cli/src/main.ts", import.meta.url).pathname;
const day = (days: number) =>
  new Date(Date.now() + days * 86_400_000 + 7 * 3_600_000).toISOString().slice(0, 10);

/** One computer has one connection, so each test has its own. */
let computers = 0;
function newComputer(language = "id_ID.UTF-8") {
  const config = join(folder, String(++computers));
  const start = (...words: string[]) => {
    const child = spawn(process.execPath, [main, ...words], {
      env: { PATH: process.env["PATH"], XDG_CONFIG_HOME: config, LANG: language },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const said = { stdout: "", stderr: "" };
    for (const one of ["stdout", "stderr"] as const)
      child[one].setEncoding("utf8").on("data", (text: string) => void (said[one] += text));
    const ended = new Promise<{ code: number | null; stdout: string; stderr: string }>((done) =>
      child.once("close", (code) => done({ code, ...said })),
    );
    return { said, ended };
  };
  const run = (...words: string[]) => start(...words).ended;
  /** The answer that another program would read. It fails with what the tool said. */
  const json = async (...words: string[]) => {
    const { code, stdout, stderr } = await run(...words, "--json");
    if (code !== 0) throw new Error(`${words.join(" ")}: ${code} ${stderr}`);
    return JSON.parse(stdout);
  };
  const login = async (browser: Browser, homeId: string, canWrite = true) => {
    const { said, ended } = start("login", "--server", address, "--no-browser");
    await vi.waitFor(() => expect(said.stderr).toContain("resource="), 10_000);
    const [link] = /http\S+/.exec(said.stderr)!;
    const page = await browser.send("GET", link!.slice(address.length), undefined, { Origin: address });
    const request = new URL(page.headers.get("Location")!, address).search.slice(1);
    const { body } = await browser.send(
      "POST",
      "/api/v1/connections",
      { request, homeId, canWrite },
      { Origin: address },
    );
    // Somebody else on this computer who does not know the state gets nowhere.
    const wrong = new URL(body.url);
    wrong.searchParams.set("state", "x");
    expect((await fetch(wrong)).status).toBe(404);
    expect(await (await fetch(body.url)).text()).toMatch(/terminal/);
    return ended;
  };
  return { start, run, json, login, file: join(config, brand.command, "connection.json") };
}

let people = 0;
async function newHome() {
  const browser = new Browser(app!, parts.mails);
  const send = browser.send.bind(browser);
  browser.send = (method, path, body, headers) => send(method, path, body, { Origin: address, ...headers });
  const sari = await browser.signIn(`terminal${++people}@example.com`);
  await sari.send("PATCH", "/api/v1/me", { name: "Sari" });
  const { body } = await sari.send("POST", "/api/v1/homes", { name: "Rumah Sari", timeZone: "Asia/Jakarta" });
  return { sari, homeId: body.id as string };
}

test("somebody connects a computer, pays a bill from it, and disconnects it", async () => {
  const { sari, homeId } = await newHome();
  const { run, json, login, file } = newComputer();
  expect(await run("due")).toMatchObject({ code: 3, stdout: "", stderr: expect.stringContaining("login") });
  const first = await login(sari, homeId);
  expect(first).toMatchObject({
    code: 0,
    stdout: "",
    stderr: expect.stringContaining("Tersambung ke Rumah Sari"),
  });
  // Only this user can read the key, and it is nowhere in what the tool says.
  expect(statSync(file).mode & 0o777).toBe(0o600);
  const { key, renewKey } = JSON.parse(readFileSync(file, "utf8"));
  expect(first.stderr).not.toContain(key);
  expect(first.stderr).not.toContain(renewKey);
  expect(await json("status")).toMatchObject({ canWrite: true, home: { id: homeId } });

  const added = await json(
    "add",
    "Listrik",
    "--template",
    "electricity",
    "--date",
    day(-3),
    "--amount",
    "350000",
  );
  expect(added).toMatchObject({
    kind: "utility",
    schedules: [{ rule: { mode: "fixed", everyUnit: "month" } }],
  });
  await json("add", "Kompor", "--kind", "appliance");
  const due = await run("due");
  expect(due.code).toBe(0);
  expect(due.stdout).toMatch(/Sudah lewat:\n {2}\S+ {2}Listrik .* telat 3 hari .*350\.000/);
  expect(due.stderr).toBe("");

  expect((await run("done", "listrik", "--part")).stderr).toContain("--amount");
  const paid = await run("done", "listrik", "--amount", "348500", "--note", "lewat bank");
  expect(paid).toMatchObject({
    code: 0,
    stdout: "",
    stderr: expect.stringMatching(/^Listrik tanggal \S+, .*\d{4} beres\. Berikutnya /),
  });
  await json("log", "kompor", "--kind", "service", "--amount", "75000");
  expect(await json("costs", "--by", "thing")).toEqual({
    items: [
      { month: null, thing: { id: added.id, name: "Listrik" }, paidIdr: 348_500, unknown: 0 },
      expect.objectContaining({ paidIdr: 75_000 }),
    ],
  });
  expect((await run("costs")).stdout).toMatch(/^\d{4}-\d\d {2}\D*423\.500/);
  expect((await run("thing", "listrik")).stdout).toMatch(/Tiap bulan[\s\S]*Dibayar .*348\.500 .*lewat bank/);
  expect((await run("things")).stdout).toMatch(/Kompor +appliance +[\da-f]{6}\n/);
  expect((await run("history")).stdout).toMatch(/Sari menandai Listrik lunas .*lewat program/);

  expect(await run("logout")).toMatchObject({ code: 0, stderr: "Komputer ini sudah diputuskan.\n" });
  expect((await sari.send("GET", "/api/v1/connections")).body.items).toEqual([]);
  expect((await run("due")).code).toBe(3);
});

test("a key that ran out is renewed, also by several commands at once", async () => {
  const { sari, homeId } = await newHome();
  const { run, login, file } = newComputer("en_US.UTF-8");
  await login(sari, homeId);
  const before = JSON.parse(readFileSync(file, "utf8"));
  await query(adminUrl, "update auth.oauth_access_token set expires_at = now()");
  const all = await Promise.all([run("status"), run("due"), run("things"), run("status")]);
  expect(all.map(({ code }) => code)).toEqual([0, 0, 0, 0]);
  expect(all[0].stdout).toBe(
    "Connected to Rumah Sari. This computer can look at everything there and change it.\n",
  );
  expect(JSON.parse(readFileSync(file, "utf8")).renewKey).not.toBe(before.renewKey);

  const { body } = await sari.send("GET", "/api/v1/connections");
  await sari.send("POST", `/api/v1/connections/${body.items[0].id}/off`);
  expect(await run("status")).toMatchObject({ code: 3, stdout: "" });
});

test("each kind of mistake has its own code, and says what to do", async () => {
  const { sari, homeId } = await newHome();
  const { run, json, login } = newComputer();
  expect((await run("login", "--server", "http://example.com")).code).toBe(2);
  expect((await run("login")).stderr).toContain("--server");
  await login(sari, homeId);
  for (const name of ["Air rumah", "Air kontrakan"])
    await json("add", name, "--date", day(5), "--every", "1m");
  const many = await run("done", "air");
  expect(many).toMatchObject({ code: 2, stdout: "" });
  const [, code] = /Air kontrakan .*([\da-f]{6})/.exec(many.stderr)!;
  expect((await run("done", code!)).stderr).toMatch(/^Air kontrakan tanggal .* beres\./);
  expect((await run("done", "tidak ada")).code).toBe(4);
  expect((await run("done", "air rumah", "--amount", "350.000")).code).toBe(2);
  expect((await run("add", "Oli", "--kind", "vehicle", "--date", day(1))).stderr).toContain("--title");
  expect((await run("add", "Pajak", "--every", "1y")).stderr).toContain("--date");
  expect((await run("log", "air rumah", "--litres", "3")).code).toBe(2);
});

test("a vehicle gets its rules one by one, and asks for the kilometres", async () => {
  const { sari, homeId } = await newHome();
  const { run, json, login } = newComputer();
  await login(sari, homeId);
  await json("add", "Avanza", "--kind", "vehicle");
  const oil = await json(
    "add",
    "Ganti oli",
    "--to",
    "avanza",
    "--template",
    "car-oil",
    "--date",
    day(-30),
    "--at-km",
    "40000",
  );
  expect(oil.rule).toMatchObject({ mode: "from_completion", everyN: 6, everyKm: 10_000, anchorKm: 40_000 });
  await json("add", "Cuci", "--to", "avanza", "--date", day(2));
  expect((await run("done", "avanza")).code).toBe(2);
  const asks = await run("done", "ganti oli");
  expect(asks.code).toBe(2);
  expect(asks.stderr).toContain("--km: ");
  expect((await run("done", "ganti oli", "--km", "49000")).stderr).toMatch(
    /^Avanza, Ganti oli tanggal .* beres\. Berikutnya /,
  );
  await json("log", "avanza", "--kind", "fuel", "--litres", "32.5", "--amount", "325000", "--full");
});

test("a name cannot play tricks with the terminal", async () => {
  const { sari, homeId } = await newHome();
  const { run, json, login } = newComputer();
  await login(sari, homeId, false);
  const name = "Air\u001b[2J\u009b1A\u202eku\u{e0049}\u200b\ufe01";
  const { status } = await sari.send("POST", `/api/v1/homes/${homeId}/things`, {
    clientId: crypto.randomUUID(),
    kind: "utility",
    name,
  });
  expect(status).toBe(200);
  // oxlint-disable-next-line no-control-regex -- these are what the test is about
  const tricks = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u202e\u{e0049}]|\ufe01/u;
  expect((await run("things")).stdout).not.toMatch(tricks);
  expect((await run("things", "--json")).stdout).not.toMatch(tricks);
  expect((await json("things")).items[0].name).toBe(name);
  const nothing = await run("done", "air");
  expect(nothing).toMatchObject({ code: 4, stderr: expect.stringContaining("ku: tidak ada") });
  expect(nothing.stderr).not.toMatch(tricks);
  expect((await run("log", "air", "--amount", "1")).stderr).toContain("cuma boleh melihat");
});

test("done never closes something else than what was named, or the next bill by surprise", async () => {
  const { sari, homeId } = await newHome();
  const { run, json, login } = newComputer();
  await login(sari, homeId);
  await json("add", "Listrik", "--date", day(-1));
  await json("add", "Listrik kontrakan", "--date", day(3), "--every", "1m");
  await json("add", "Avanza", "--kind", "vehicle");
  await json("add", "Cuci", "--to", "avanza", "--date", day(1));
  await json("add", "Mesin cuci", "--kind", "appliance", "--title", "Servis", "--date", day(20));
  const open = async () => {
    const { late, soon } = await json("due");
    return [...late, ...soon].map((date) => `${date.thing.name}, ${date.schedule.title}`);
  };
  expect((await run("done", "listrik", "--amount", "100000")).code).toBe(0);
  const left = await open();
  expect(left).toEqual(["Avanza, Cuci", "Listrik kontrakan, Tagihan", "Mesin cuci, Servis"]);
  // Its own bill is paid already, so the name does not lead to the other one.
  expect((await run("done", "listrik", "--amount", "100000")).code).toBe(4);
  const both = await run("done", "cuci");
  expect(both).toMatchObject({ code: 2, stdout: "" });
  expect(both.stderr).toMatch(/Avanza {2}Cuci[\s\S]*Mesin cuci {2}Servis/);
  expect(await open()).toEqual(left);

  expect((await run("done", "kontrakan")).code).toBe(0);
  const again = await run("done", "kontrakan");
  expect(again).toMatchObject({ code: 2, stderr: expect.stringContaining("baru saja ditandai beres") });
  const [code] = /[\da-f]{6}$/.exec(again.stderr.trim())!;
  expect((await run("done", code)).code).toBe(0);
  // Also with a day in the past, which says nothing about when somebody typed it.
  await json("add", "Air", "--date", day(-20), "--every", "1m");
  const late = ["done", "air", "--amount", "90000", "--on", day(-18)];
  expect([(await run(...late)).code, (await run(...late)).code]).toEqual([0, 2]);
  // Water is often bought before the guessed day.
  await json("add", "Galon", "--mode", "estimated", "--every", "7d", "--date", day(-7));
  expect((await run("done", "galon", "--on", day(-2))).code).toBe(0);
  expect([(await run("done", "galon")).code, (await run("done", "galon")).code]).toEqual([0, 2]);
  // Weekly work can be a day early.
  await json("add", "Kebun", "--every", "7d", "--date", day(-6));
  expect((await run("done", "kebun", "--on", day(-6))).code).toBe(0);
  expect([(await run("done", "kebun")).code, (await run("done", "kebun")).code]).toEqual([0, 2]);
  // The code of the schedule, as "thing" shows it, means its oldest open date.
  const [, schedule] = /Cuci .*([\da-f]{6})/.exec((await run("thing", "avanza")).stdout)!;
  expect((await run("done", schedule!)).stderr).toMatch(/^Avanza, Cuci tanggal /);
});

test("an option that cannot be kept stops the command", async () => {
  const { sari, homeId } = await newHome();
  const { run, json, login } = newComputer();
  await login(sari, homeId);
  await json("add", "Avanza", "--kind", "vehicle");
  const kilometres = ["--every", "6m", "--every-km", "10000", "--at-km", "40000"];
  const oil = await json("add", "Oli", "--to", "avanza", "--date", day(-30), ...kilometres);
  expect(oil.rule).toMatchObject({ mode: "from_completion", everyN: 6, everyKm: 10_000, anchorKm: 40_000 });
  const before = await json("thing", "avanza");
  for (const wrong of [
    ["add", "Busi", "--to", "avanza", "--date", day(1), "--mode", "once", "--every", "1y"],
    ["add", "Busi", "--to", "avanza", "--date", day(1), "--mode", "fixed", "--every-km", "5000"],
    ["add", "Busi", "--to", "avanza", "--date", day(1), "--title", "Ganti busi"],
    ["add", "Beat", "--kind", "vehicle", "--at-km", "40000", "--title", "Servis"],
    ["log", "avanza"],
    ["log", "avanza", "--amount", "5", "--on", day(2)],
  ])
    expect(await run(...wrong), wrong.join(" ")).toMatchObject({ code: 2, stdout: "" });
  expect(await json("thing", "avanza")).toEqual(before);
  expect((await json("things")).items).toHaveLength(1);
  expect((await json("log", "avanza", "--note", "ban diganti")).content.kind).toBe("note");
  const guess = await run("add", "Rem", "--to", "avanza", "--template", "car-oil", "--date", day(-9));
  expect(guess).toMatchObject({ code: 0, stderr: expect.stringContaining("--at-km") });
  await json("add", "SIM", "--template", "driving-licence", "--date", day(4));
  expect((await run("done", "sim")).code).toBe(0);
  expect(await run("done", "sim")).toMatchObject({ code: 2, stderr: expect.stringContaining("Isi dulu") });
});

test("the tool asks to delete, and prints where its person decides", async () => {
  const { sari, homeId } = await newHome();
  const { run, json, login } = newComputer();
  await login(sari, homeId);
  await json("add", "Listrik", "--date", day(3), "--every", "1m");
  await json("log", "listrik", "--amount", "5000");
  const waits = async (link: string) => {
    const [, home, id] = /\/deletion\/([^/]+)\/(\S+)\n$/.exec(link)!;
    expect(home).toBe(homeId);
    return (await sari.send("GET", `/api/v1/homes/${homeId}/deletion-requests/${id}`)).body;
  };
  const whole = await run("request-delete", "listrik", "--reason", "pindah rumah");
  expect(whole).toMatchObject({ code: 0, stderr: expect.stringContaining("Belum ada yang dihapus") });
  expect(await waits(whole.stdout)).toMatchObject({ reason: "pindah rumah", items: [{ type: "things" }] });
  const one = await run("request-delete", "listrik", "--schedule", "tagihan");
  expect(await waits(one.stdout)).toMatchObject({ items: [{ type: "schedules" }] });
  const [, code] = /5\.000 .*([\da-f]{6})\n/.exec((await run("thing", "listrik")).stdout)!;
  const { url } = await json("request-delete", "listrik", "--entry", code!);
  expect(await waits(`${url}\n`)).toMatchObject({ items: [{ type: "entries", entry: { amountIdr: 5000 } }] });
  for (const nothing of ["000000", ""])
    expect((await run("request-delete", "listrik", "--entry", nothing)).code).toBe(4);
  const long = await run("request-delete", "listrik", "--reason", "x".repeat(301));
  expect(long).toMatchObject({ code: 2, stderr: expect.stringContaining("--reason: ") });
  expect((await run("request-delete", "listrik", "--entry", code!, "--schedule", "x")).code).toBe(2);
  expect((await json("things")).items).toHaveLength(1);
});
