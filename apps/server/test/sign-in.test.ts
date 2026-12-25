import { readFileSync } from "node:fs";
import { limits, me, problem } from "@app/contract";
import { afterEach, expect, test, vi } from "vitest";
import { openPool } from "../src/db/pool.ts";
import { networkOf } from "../src/sign-in/limit.ts";
import { openapiFile } from "../src/http/openapi.ts";
import { tidy } from "../src/tidy.ts";
import { newApp } from "./client.ts";
import { query } from "./postgres.ts";

const lines: string[] = [];
vi.spyOn(process.stdout, "write").mockImplementation((line) => (lines.push(String(line)), true));
afterEach(() => void (lines.length = 0));

const { app, seal, mails, finished, auth, adminUrl, urls, newBrowser } = await newApp();
const other = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");
const signInWith = (browser: ReturnType<typeof newBrowser>, code: string) =>
  browser.send("POST", "/api/v1/sign-in", { code });

test("a code by email signs a person in, and the second time it is the same person", async () => {
  const phone = newBrowser();
  expect((await phone.send("GET", "/api/v1/me")).status).toBe(401);
  const asked = await phone.askCode(" Sari@Example.com ");
  expect(asked).toMatchObject({ status: 204, body: null });
  expect(asked.headers.getSetCookie()[0]).toMatch(
    /^__Host-asked-code=[\w-]{43}; Max-Age=600; Path=\/; HttpOnly; Secure; SameSite=Strict$/,
  );
  const code = await phone.codeFor("sari@example.com");
  const done = await signInWith(phone, `${code.slice(0, 3)} ${code.slice(3)}`);
  expect(done.status).toBe(204);
  const session = done.headers.getSetCookie().find((cookie) => cookie.startsWith("__Host-session="));
  expect(session).toMatch(/; Max-Age=2592000; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
  const sari = me.parse((await phone.send("GET", "/api/v1/me")).body);
  expect(sari).toMatchObject({
    name: null,
    email: "sari@example.com",
    locale: "id",
    timeZone: "Asia/Jakarta",
    remindAt: "07:00",
    iconPack: "3d",
    logo: { color: "forest", face: "happy", roof: "sunda", style: "flat" },
    logoExtra: null,
    tour: null,
  });
  const laptop = await newBrowser().signIn("sari@example.com");
  expect((await laptop.send("GET", "/api/v1/me")).body.id).toBe(sari.id);
  expect(lines.join("")).not.toMatch(new RegExp(`sari|${code}`, "i"));
});

test("the email is in the language of the page, and names the code twice", async () => {
  const browser = newBrowser();
  await browser.send("POST", "/api/v1/sign-in/code", { email: "en@example.com", locale: "en" });
  await finished();
  const mail = mails.find(({ to }) => to === "en@example.com")!;
  const code = /\d{6}/.exec(mail.subject)![0];
  expect(mail.subject).toMatch(/is your code/);
  expect(mail.text).toContain(`Your code: ${code}`);
});

const enter = async (email: string, about: object) => {
  const browser = newBrowser();
  await browser.askCode(email);
  const code = await browser.codeFor(email);
  expect((await browser.send("POST", "/api/v1/sign-in", { code, ...about })).status).toBe(204);
  return (await browser.send("GET", "/api/v1/me")).body;
};

test("a new account starts with the language and the zone of the phone, and later ones change nothing", async () => {
  const there = { locale: "en", timeZone: "Asia/Jayapura" };
  expect(await enter("papua@example.com", there)).toMatchObject(there);
  expect(await enter("papua@example.com", { locale: "id", timeZone: "Asia/Jakarta" })).toMatchObject(there);
  // Some phones report a zone that nobody knows.
  expect(await enter("mana@example.com", { timeZone: "Etc/Unknown" })).toMatchObject({
    locale: "id",
    timeZone: "Asia/Jakarta",
  });
});

test("asking again ends the code before", async () => {
  const browser = newBrowser();
  await browser.askCode("lagi@example.com");
  const old = new Map(browser.cookies);
  const code = await browser.codeFor("lagi@example.com");
  await browser.askCode("lagi@example.com");
  browser.cookies = old;
  expect((await signInWith(browser, code)).body.code).toBe("gone");
});

test("two browsers that sign in first at the same moment become one person", async () => {
  const all = Array.from({ length: 8 }, newBrowser);
  const codes: string[] = [];
  for (const [i, browser] of all.entries()) {
    browser.network = `203.0.113.${i}`;
    await browser.askCode("kembar@example.com");
    codes.push(await browser.codeFor("kembar@example.com"));
  }
  const answers = await Promise.all(all.map((browser, i) => signInWith(browser, codes[i]!)));
  expect(answers.map(({ status }) => status)).toEqual(all.map(() => 204));
  const people = await Promise.all(all.map(async (b) => (await b.send("GET", "/api/v1/me")).body.id));
  expect(new Set(people).size).toBe(1);
});

test("a code works once, for three tries, and only in the browser that asked", async () => {
  const [mine, stranger] = [newBrowser(), newBrowser()];
  await mine.askCode("budi@example.com");
  const code = await mine.codeFor("budi@example.com");
  // Somebody else asks for the same address, and uses up their own tries.
  await stranger.askCode("budi@example.com");
  const theirs = await mine.codeFor("budi@example.com");
  if (theirs !== code) expect((await signInWith(stranger, code)).body.code).toBe("wrong_code");
  expect((await signInWith(mine, code)).status).toBe(204);
  expect((await signInWith(mine, code)).body).toMatchObject({ code: "gone", status: 410 });

  const third = newBrowser();
  await third.askCode("wayan@example.com");
  const right = await third.codeFor("wayan@example.com");
  const answers = await Promise.all(Array.from({ length: 5 }, () => signInWith(third, other(right))));
  expect(answers.map(({ body }) => body.code).toSorted()).toEqual([
    "gone",
    "gone",
    ...Array(3).fill("wrong_code"),
  ]);
  expect((await signInWith(third, right)).body.code).toBe("gone");
  expect(third.cookies.has("__Host-session")).toBe(false);
});

test("a code that is used twice at the same moment works once", async () => {
  const browser = newBrowser();
  await browser.askCode("dua@example.com");
  const code = await browser.codeFor("dua@example.com");
  const statuses = (await Promise.all([signInWith(browser, code), signInWith(browser, code)])).map(
    (a) => a.status,
  );
  expect(statuses.toSorted()).toEqual([204, 410]);
});

test("a code ends after ten minutes, and the worker clears it away", async () => {
  const browser = newBrowser();
  await browser.askCode("lama@example.com");
  const code = await browser.codeFor("lama@example.com");
  await query(adminUrl, "update auth.code set expires_at = now() - interval '1 second'");
  expect((await signInWith(browser, code)).body.code).toBe("gone");
  await browser.signIn("lama@example.com");
  await query(
    adminUrl,
    "update auth.session s set expires_at = now() - interval '1 second' from auth.\"user\" u where u.id = s.user_id and u.email = 'lama@example.com'",
  );
  expect((await browser.send("GET", "/api/v1/me")).status).toBe(401);
  const worker = openPool(urls.app_worker, "test");
  await tidy(worker);
  await worker.end();
  const { rows } = await auth.query(
    "select (select count(*) from auth.code where expires_at < now()) + (select count(*) from auth.session where expires_at < now()) as old",
  );
  expect(rows).toEqual([{ old: "0" }]);
});

test("a stranger is stopped, and the person whose address it is can still sign in", async () => {
  const stranger = newBrowser();
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) statuses.push((await stranger.askCode("putu@example.com")).status);
  expect(statuses).toEqual([204, 204, 204, 204, 204, 429]);
  const stopped = await stranger.askCode("putu@example.com");
  expect(problem.parse(stopped.body)).toMatchObject({
    code: "too_many",
    params: { seconds: expect.any(Number) },
  });
  expect(Number(stopped.headers.get("retry-after"))).toBeGreaterThan(0);
  // Also with patience: a quarter of an hour later, again and again.
  for (let round = 0; round < 6; round++) {
    const key = seal("code for address and network", "putu@example.com", stranger.network);
    await query(adminUrl, `delete from app.rate_limit where key = '${key}'`);
    for (let i = 0; i < 5; i++) statuses.push((await stranger.askCode("putu@example.com")).status);
  }
  expect(statuses.filter((status) => status === 204).length).toBeLessThanOrEqual(10);
  const putu = newBrowser();
  putu.network = "192.0.2.7";
  expect((await putu.askCode("putu@example.com")).status).toBe(204);
});

test("made-up networks do not lift the limit of one address", async () => {
  const liar = newBrowser();
  let sent = 0;
  for (let i = 0; i < 40; i++) {
    liar.network = `198.51.100.${i}`;
    if ((await liar.askCode("made@example.com")).status === 204) sent++;
  }
  expect(sent).toBe(30);
});

test("an address without an account gets the same answer, but no email when sign-up is closed", async () => {
  const closed = await newApp({ mayJoin: (email) => email === "sari@example.com" });
  const sari = closed.newBrowser();
  await sari.signIn("sari@example.com");
  const stranger = closed.newBrowser();
  const [known, unknown] = [await sari.askCode("sari@example.com"), await stranger.askCode("x@example.com")];
  expect({ ...unknown, headers: null }).toEqual({ ...known, headers: null });
  expect([...unknown.headers.keys()]).toEqual([...known.headers.keys()]);
  await expect.poll(() => lines.join("")).toContain("no account");
  expect(closed.mails.map(({ to }) => to)).toEqual(["sari@example.com"]);
  // A lucky guess: the code that was never sent, made here as the server makes it.
  const [cookie] = [...stranger.cookies.values()];
  await closed.auth.query("update auth.code set code = $1 where email = 'x@example.com'", [
    Buffer.from(closed.seal("code", cookie!, "x@example.com", "000000"), "hex"),
  ]);
  expect((await signInWith(stranger, "000000")).body.code).toBe("wrong_code");
  const { rowCount } = await closed.auth.query('select from auth."user"');
  expect(rowCount).toBe(1);
});

test("no email leaves after the last one of the day", async () => {
  const small = await newApp({ mailPerDay: 1 });
  await small.newBrowser().signIn("satu@example.com");
  await small.newBrowser().askCode("dua@example.com");
  await expect.poll(() => lines.join("")).toContain("no emails left");
  expect(small.mails).toEqual([]);
});

test("a person sees their browsers and signs out of one, of this one, or of all", async () => {
  const email = "nyoman@example.com";
  const [phone, laptop, tablet] = [
    await newBrowser().signIn(email),
    await newBrowser().signIn(email),
    await newBrowser().signIn(email),
  ];
  const devices = async (browser = phone) => (await browser.send("GET", "/api/v1/devices")).body.items;
  const list = await devices();
  expect(list).toHaveLength(3);
  expect(list.filter(({ isThis }: { isThis: boolean }) => isThis)).toMatchObject([
    { browser: "Test browser" },
  ]);
  expect(JSON.stringify(list)).not.toContain(
    decodeURIComponent(phone!.cookies.get("__Host-session")!).split(".")[0],
  );
  const [theirs] = await devices(laptop);
  const sari = await newBrowser().signIn("bukan-nyoman@example.com");
  expect((await sari.send("POST", `/api/v1/devices/${theirs.id}/off`)).status).toBe(404);

  const laptopId = (await devices(laptop)).find(({ isThis }: { isThis: boolean }) => isThis).id;
  expect((await phone!.send("POST", `/api/v1/devices/${laptopId}/off`)).status).toBe(204);
  expect((await laptop!.send("GET", "/api/v1/me")).status).toBe(401);

  const stolen = new Map(tablet!.cookies);
  expect((await tablet!.send("POST", "/api/v1/sign-out")).status).toBe(204);
  expect(tablet!.cookies.size).toBe(0);
  tablet!.cookies = stolen;
  expect((await tablet!.send("GET", "/api/v1/me")).status).toBe(401);

  await laptop!.signIn(email);
  expect((await phone!.send("POST", "/api/v1/devices/all-off")).status).toBe(204);
  for (const browser of [phone!, laptop!]) expect((await browser.send("GET", "/api/v1/me")).status).toBe(401);
  expect((await sari.send("GET", "/api/v1/me")).status).toBe(200);
});

test("signing in again ends the session that this browser had", async () => {
  const browser = await newBrowser().signIn("ketut@example.com");
  await browser.signIn("ketut@example.com");
  expect((await browser.send("GET", "/api/v1/devices")).body.items).toHaveLength(1);
});

test("a session that is used gets a new end, once a day", async () => {
  const browser = await newBrowser().signIn("rajin@example.com");
  const again = () => browser.send("GET", "/api/v1/me");
  expect((await again()).headers.getSetCookie()).toEqual([]);
  await query(
    adminUrl,
    "update auth.session s set expires_at = now() + interval '28 days' from auth.\"user\" u where u.id = s.user_id and u.email = 'rajin@example.com'",
  );
  expect((await again()).headers.getSetCookie()[0]).toMatch(/^__Host-session=.*Max-Age=2592000/);
  expect((await again()).headers.getSetCookie()).toEqual([]);
});

test("a changed cookie signs nobody in", async () => {
  const browser = await newBrowser().signIn("agus@example.com");
  const cookie = browser.cookies.get("__Host-session")!;
  browser.cookies.set(
    "__Host-session",
    `${cookie.slice(0, 5)}${cookie[5] === "a" ? "b" : "a"}${cookie.slice(6)}`,
  );
  expect((await browser.send("GET", "/api/v1/me")).status).toBe(401);
});

test("a person changes their name and settings, and nobody else's", async () => {
  const [ayu, dewi] = [
    await newBrowser().signIn("ayu@example.com"),
    await newBrowser().signIn("dewi@example.com"),
  ];
  const changed = await ayu.send("PATCH", "/api/v1/me", {
    name: "Ayu",
    remindAt: "06:30",
    iconPack: "sticker",
  });
  expect(changed).toMatchObject({
    status: 200,
    body: { name: "Ayu", remindAt: "06:30", iconPack: "sticker" },
  });
  expect((await ayu.send("PATCH", "/api/v1/me", {})).body).toEqual(changed.body);
  expect((await dewi.send("GET", "/api/v1/me")).body).toMatchObject({ name: null, iconPack: "3d" });
  const wrong = await ayu.send("PATCH", "/api/v1/me", { remindAt: "04:00", "nama-Budi": 1 });
  expect(wrong).toMatchObject({ status: 400, body: { code: "invalid" } });
  expect(wrong.body.fields).toEqual(
    expect.arrayContaining([
      { path: "remindAt", code: "wrong_format" },
      { path: "", code: "unknown_field" },
    ]),
  );
});

test("what somebody answered about the tour is kept for that person alone", async () => {
  const [ayu, dewi] = [
    await newBrowser().signIn("ayu@example.com"),
    await newBrowser().signIn("dewi@example.com"),
  ];
  const tour = { version: 1, status: "skipped", step: 2 };
  expect((await ayu.send("PATCH", "/api/v1/me", { tour })).body.tour).toEqual(tour);
  for (const wrong of [
    { status: "done" },
    { ...tour, step: 4 },
    { ...tour, status: "seen" },
    { ...tour, note: "a" },
  ])
    expect((await ayu.send("PATCH", "/api/v1/me", { tour: wrong })).status).toBe(400);
  expect((await ayu.send("GET", "/api/v1/me")).body.tour).toEqual(tour);
  expect((await dewi.send("GET", "/api/v1/me")).body.tour).toBe(null);
});

test("the logo changes for one person, and an extra only in the days around its event", async () => {
  let clock = "2026-12-24T03:00:00Z";
  const { newBrowser: open } = await newApp({ now: () => new Date(clock) });
  const [ayu, dewi] = [await open().signIn("ayu@example.com"), await open().signIn("dewi@example.com")];
  const change = (body: object) => ayu.send("PATCH", "/api/v1/me", body);
  const logo = { color: "grape", face: "wink", roof: "tongkonan", style: "flat" };
  expect((await change({ logo, logoExtra: "tree" })).body).toMatchObject({ logo, logoExtra: "tree" });
  expect((await dewi.send("GET", "/api/v1/me")).body).toMatchObject({
    logo: { color: "forest" },
    logoExtra: null,
  });
  for (const wrong of [
    { logoExtra: "ketupat" },
    { logo: { ...logo, roof: "istana" } },
    { logo: { roof: "bali" } },
  ])
    expect((await change(wrong)).status).toBe(400);
  // Still Saturday the 26th in Jakarta, and then no more.
  clock = "2026-12-26T16:59:00Z";
  expect((await change({})).body.logoExtra).toBe("tree");
  clock = "2026-12-26T17:00:00Z";
  expect((await change({})).body).toMatchObject({ logo, logoExtra: null });
  clock = "2026-12-31T03:00:00Z";
  expect((await change({ logoExtra: "fireworks" })).body.logoExtra).toBe("fireworks");
  clock = "2027-01-02T03:00:00Z";
  expect((await change({})).body.logoExtra).toBe("fireworks");
  expect((await change({ logoExtra: null })).body.logoExtra).toBe(null);
});

test("the worker clears an extra away once its event is over everywhere", async () => {
  const people = [];
  for (const [email, ago] of [
    ["natal@example.com", 2],
    ["tahun-baru@example.com", 1],
  ] as const) {
    const browser = newBrowser();
    await browser.signIn(email);
    const { id } = (await browser.send("GET", "/api/v1/me")).body;
    await query(
      adminUrl,
      `update app.person_setting set logo_extra = 'tree', logo_extra_until = current_date - ${ago} where person_id = '${id}'`,
    );
    people.push(id);
  }
  const worker = openPool(urls.app_worker, "test");
  await tidy(worker);
  const { rows } = await worker.query(
    `select logo_extra as extra from app.person_setting where person_id in ('${people.join("','")}') order by logo_extra_until nulls first`,
  );
  await worker.end();
  expect(rows).toEqual([{ extra: null }, { extra: "tree" }]);
});

test("only our own page may change something, and only with JSON", async () => {
  const browser = await newBrowser().signIn("page@example.com");
  for (const Origin of ["https://evil.example", "null", "https://example.com.evil.example"])
    expect((await browser.send("PATCH", "/api/v1/me", { name: "x" }, { Origin })).body.code).toBe(
      "wrong_origin",
    );
  const noOrigin = await app.request("/api/v1/sign-out", { method: "POST" });
  expect(noOrigin.status).toBe(403);
  const form = { "Content-Type": "text/plain" };
  expect((await browser.send("PATCH", "/api/v1/me", { name: "x" }, form)).body.code).toBe("wrong_type");
  const huge = { name: "x".repeat(limits.bodyBytes) };
  expect((await browser.send("PATCH", "/api/v1/me", huge)).body.code).toBe("too_large");
});

test("these are all the addresses, and of the sign-in library only the two for programs are open", async () => {
  const { paths } = JSON.parse(readFileSync(openapiFile, "utf8")) as { paths: Record<string, object> };
  const all = Object.entries(paths).flatMap(([path, methods]) =>
    Object.keys(methods).map((m) => `${m} ${path}`),
  );
  const served = app.routes
    .filter(({ path }) => path !== "/*")
    .map(({ method, path }) => `${method.toLowerCase()} ${path.replaceAll(/:(\w+)/g, "{$1}")}`);
  // Programs know these two from OAuth, and the library answers them.
  const oauth = ["get /api/auth/oauth2/authorize", "post /api/auth/oauth2/token"];
  // Where an AI app calls, and where it reads how to be let in.
  const forAiApps = [
    "all /mcp",
    "get /.well-known/oauth-authorization-server/api/auth",
    "get /.well-known/oauth-protected-resource",
    "get /.well-known/oauth-protected-resource/mcp",
  ];
  expect([...new Set(served)].toSorted()).toEqual([...all, ...oauth, ...forAiApps].toSorted());
  const browser = newBrowser();
  const closed = [
    "get-session",
    "sign-in/email",
    "ok",
    "admin/oauth2/create-client",
    "admin/oauth2/resources",
  ];
  for (const one of ["register", "consent", "continue", "introspect", "revoke", "userinfo", "create-client"])
    closed.push(`oauth2/${one}`);
  for (const path of ["/get-session", ...closed.map((one) => `/api/auth/${one}`)]) {
    expect((await browser.send("GET", path)).status, path).toBe(404);
    expect((await browser.send("POST", path, {})).status, path).toBe(404);
  }
  // Every address that is not for signing in, or behind a signed link, asks who you are, before it looks at anything else.
  for (const [path, methods] of Object.entries(paths)) {
    if (["/api/health", "/api/v1/mail/unsubscribe"].includes(path) || path.startsWith("/api/v1/sign-in"))
      continue;
    for (const method of Object.keys(methods))
      expect((await browser.send(method.toUpperCase(), path, method === "get" ? undefined : {})).status).toBe(
        401,
      );
  }
});

test("the web login cannot read who is signed in, and the worker only what it needs", async () => {
  const web = openPool(urls.app_web, "test");
  const worker = openPool(urls.app_worker, "test");
  await expect(web.query('select from auth."user"')).rejects.toMatchObject({ code: "42501" });
  await expect(worker.query("select token from auth.session")).rejects.toMatchObject({ code: "42501" });
  await expect(worker.query("select code from auth.code")).rejects.toMatchObject({ code: "42501" });
  expect((await worker.query('select id, email from auth."user" limit 1')).rowCount).toBe(1);
  await Promise.all([web.end(), worker.end()]);
});

test("an IPv6 home counts as one network", () => {
  expect(networkOf("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1");
  expect(networkOf("2001:db8::1")).toBe("2001:db8:0");
  expect(networkOf("::ffff:192.0.2.1")).toBe("192.0.2.1");
  expect(networkOf(undefined)).toBe("unknown");
});
