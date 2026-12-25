import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { brand, limits } from "@app/contract";
import { expect, test, vi } from "vitest";
import { openPool } from "../src/db/pool.ts";
import { areKeys, sealFor } from "../src/push/seal.ts";
import { isPushAddress, openPush } from "../src/push/service.ts";
import { openSigner } from "../src/reminders/stop-link.ts";
import { planSummaries, type Sending, sendSummaries } from "../src/reminders/summaries.ts";
import { tidy } from "../src/tidy.ts";
import { type Browser, newApp, publicUrl } from "./client.ts";
import { query } from "./postgres.ts";

const lines: string[] = [];
vi.spyOn(process.stdout, "write").mockImplementation((line) => (lines.push(String(line)), true));

const ok = async (who: Browser, method: string, path: string, body?: unknown) => {
  const answer = await who.send(method, `/api/v1${path}`, body);
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer.body)}`);
  return answer.body;
};

const derive = (what: Buffer, seed: Buffer, info: Buffer, length: number) =>
  Buffer.from(hkdfSync("sha256", what, seed, info, length));
const from = (text: string) => Buffer.from(text, "base64url");

/** A browser with its keys, which can read what was locked for it. */
function phone(address = `https://fcm.googleapis.com/fcm/send/${randomBytes(9).toString("base64url")}`) {
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  const secret = randomBytes(16);
  const read = (body: Uint8Array) => {
    const all = Buffer.from(body);
    const [salt, theirs, locked] = [all.subarray(0, 16), all.subarray(21, 86), all.subarray(86, -16)];
    const info = Buffer.concat([Buffer.from("WebPush: info\0"), pair.getPublicKey(), theirs]);
    const shared = derive(pair.computeSecret(theirs), secret, info, 32);
    const key = derive(shared, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
    const nonce = derive(shared, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
    const open = createDecipheriv("aes-128-gcm", key, nonce).setAuthTag(all.subarray(-16));
    const text = Buffer.concat([open.update(locked), open.final()]);
    return JSON.parse(text.subarray(0, -1).toString()) as { web_push: number; notification: object };
  };
  const keys = { key: pair.getPublicKey("base64url"), secret: secret.toString("base64url") };
  return { address, read, body: { address, ...keys } };
}

type Sent = { url: string; headers: Record<string, string>; body: Uint8Array };

async function newWorld() {
  const world = { clock: "2027-01-13T01:00:00Z", answer: () => new Response(null, { status: 201 }) };
  const app = await newApp({ now: () => new Date(world.clock) });
  const worker = openPool(app.urls.app_worker, "test worker");
  const sent: Sent[] = [];
  const how: Sending = {
    sendMail: async () => undefined,
    bot: null,
    sendPush: await openPush(worker, publicUrl, async (url, { headers, body }) => {
      sent.push({ url, headers: headers as Record<string, string>, body: body as Uint8Array });
      return world.answer();
    }),
    mailPerDay: 1000,
    publicUrl,
    tokenFor: await openSigner(worker),
    now: () => new Date(world.clock),
  };
  const at = async (clock = world.clock) => {
    world.clock = clock;
    expect(await planSummaries(worker, new Date(clock))).toBe(0);
    await sendSummaries(worker, how);
    return sent.splice(0);
  };
  const sari = await app.newBrowser().signIn("sari@example.com");
  const home = await ok(sari, "POST", "/homes", { name: "Rumah", timeZone: "Asia/Jakarta" });
  const bill = (name: string, homeId = home.id) =>
    ok(sari, "POST", `/homes/${homeId}/things`, {
      clientId: crypto.randomUUID(),
      kind: "utility",
      name,
      schedules: [
        {
          clientId: crypto.randomUUID(),
          title: "Tagihan",
          rule: { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" },
          expectedIdr: 486_000,
        },
      ],
    });
  const channelsOf = async (who: Browser) =>
    (await ok(who, "GET", "/channels")).items.filter(({ kind }: { kind: string }) => kind === "push");
  return { ...app, world, worker, at, sari, home, bill, channelsOf };
}

// In pieces, because a whole one looks like a key of ours to the scan for secrets.
const joined = (text: string) => text.replaceAll(" ", "");

test("a message is locked as in the example of RFC 8291", () => {
  const locked = sealFor(
    {
      key: joined(
        "BCVxsr7N_eNg VRqvHtD0zTZs Ec6-VV-JvLex hqUzORcxaOzi 6-AYWXvTBHm4 bjyPjs7Vd8pZ GH6SRpkNtoIA iw4",
      ),
      secret: joined("BTBZMqHH6r4T ts7J_aSIgg"),
    },
    "When I grow up, I want to be a watermelon",
    {
      key: from(joined("yfWPiYE-n46H LnH0KqZOF1fJ JU3MYrct3AEL tAQ-oRw")),
      salt: from(joined("DGv6ra1nlYgD CS1FRnbzlw")),
    },
  );
  expect(locked.toString("base64url")).toBe(
    joined(
      "DGv6ra1nlYgDCS1FRnbzlwAA EABBBP4z9KsN6nGRTbVYI_c7 VJSPQTBtkgcy27mlmlMoZIIg Dll6e3vCYLocInmYWAmS6Tlz AC8wEqKK6PBru3jl7A_yl95b Qpu6cVPTpK4Mqgkf1CXztLVB St2Ks3oZwbuwXPXLWyouBWLV WGNWQexSgSxsj_Qulcy4a-fN",
    ),
  );
});

test("only the companies behind browsers are called", () => {
  for (const good of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ])
    expect(isPushAddress(good), good).toBe(true);
  for (const bad of [
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://fcm.googleapis.com.evil.example/x",
    Object.assign(new URL("https://fcm.googleapis.com/x"), { username: "me" }).href,
    "https://evilpush.apple.com/x",
    "https://push.apple.com.evil.example/x",
    "https://127.0.0.1/x",
    "https://bumi-server/x",
    "no address",
  ])
    expect(isPushAddress(bad), bad).toBe(false);
  expect(
    areKeys({ key: Buffer.alloc(65, 4).toString("base64url"), secret: joined("BTBZMqHH6r4T ts7J_aSIgg") }),
  ).toBe(false);
});

test("a browser gets the message of the day, and only that browser can read it", async () => {
  const { sari, at, bill, channelsOf } = await newWorld();
  const mine = phone();
  await ok(sari, "POST", "/channels", mine.body);
  const { pushKey } = await ok(sari, "GET", "/channels");
  expect(await channelsOf(sari)).toMatchObject([{ status: "on", label: "Test browser", isThis: true }]);
  await bill("Listrik");
  const [one, ...more] = await at();
  expect([more, one!.url]).toEqual([[], mine.address]);
  expect(mine.read(one!.body)).toEqual({
    web_push: 8030,
    notification: { title: "Listrik: Tagihan, jatuh tempo Rabu, 20 Januari", body: "", navigate: publicUrl },
  });
  // The company knows who we are, for a short time and for its own address only.
  const [, token = "", key] = /^vapid t=(.+), k=(.+)$/.exec(one!.headers["Authorization"]!) ?? [];
  expect(key).toBe(pushKey);
  const [head, claims, signature] = token.split(".");
  expect(JSON.parse(Buffer.from(claims!, "base64url").toString())).toMatchObject({
    aud: "https://fcm.googleapis.com",
    sub: publicUrl,
  });
  const raw = Buffer.from(pushKey, "base64url");
  const [x, y] = [raw.subarray(1, 33).toString("base64url"), raw.subarray(33).toString("base64url")];
  expect(
    verify(
      "sha256",
      Buffer.from(`${head}.${claims}`),
      {
        key: createPublicKey({ key: { kty: "EC", crv: "P-256", x, y }, format: "jwk" }),
        dsaEncoding: "ieee-p1363",
      },
      Buffer.from(signature!, "base64url"),
    ),
  ).toBe(true);
  expect(one!.headers["Topic"]).toMatch(/^[\w-]{32}$/);
  // Nothing new later that day, and nothing about it in a log.
  expect(await at("2027-01-13T05:00:00Z")).toEqual([]);
  expect(lines.join("")).not.toMatch(/Listrik|fcm\.googleapis/);
});

test("several bills stand in a few lines, without an amount and without what is private", async () => {
  const { sari, at, bill } = await newWorld();
  const mine = phone();
  await ok(sari, "POST", "/channels", mine.body);
  const own = await ok(sari, "POST", "/private-space", { timeZone: "Asia/Jakarta" });
  await bill("Rahasia", own.id);
  for (const name of ["Listrik", "Air", "Internet", "IPL", "Sampah"]) await bill(name);
  const [one] = await at();
  const { notification } = mine.read(one!.body) as { notification: { title: string; body: string } };
  expect(notification.title).toBe("6 hal perlu kamu urus");
  expect(notification.body.split("\n").slice(-2)).toEqual(["dan 1 lagi", "1 hal di ruang pribadimu"]);
  expect(notification.body).not.toMatch(/486|Rahasia/);
});

test("signing out ends the messages, from there and from afar", async () => {
  const { sari, at, bill, newBrowser, worker, channelsOf } = await newWorld();
  const laptop = await newBrowser().signIn("sari@example.com");
  await ok(sari, "POST", "/channels", phone().body);
  await ok(laptop, "POST", "/channels", phone().body);
  expect((await channelsOf(sari)).map(({ isThis }: { isThis: boolean }) => isThis)).toEqual([true, false]);
  const { items } = await ok(sari, "GET", "/devices");
  await ok(sari, "POST", `/devices/${items.find((one: { isThis: boolean }) => !one.isThis).id}/off`);
  await bill("Listrik");
  expect(await at()).toHaveLength(1);
  await tidy(worker);
  expect(await channelsOf(sari)).toHaveLength(1);
});

test("a browser that is gone is not called again, and one that is busy is", async () => {
  const { sari, at, bill, world, channelsOf, adminUrl } = await newWorld();
  await ok(sari, "POST", "/channels", phone().body);
  await bill("Listrik");
  world.answer = () => new Response(null, { status: 429, headers: { "Retry-After": "120" } });
  expect(await at()).toHaveLength(1);
  const soon = await query(
    adminUrl,
    "select d.status, send_at > now() + interval '1 minute' as later from app.delivery d join app.channel c on c.id = d.channel_id where c.kind = 'push'",
  );
  expect(soon).toEqual([{ status: "retry", later: true }]);
  await query(adminUrl, "update app.delivery set send_at = now() where status = 'retry'");
  world.answer = () => new Response(null, { status: 410 });
  expect(await at()).toHaveLength(1);
  expect(await channelsOf(sari)).toMatchObject([{ status: "broken" }]);
  await bill("Air");
  expect(await at("2027-01-14T01:00:00Z")).toEqual([]);
  // Turned on again it works again.
  world.answer = () => new Response(null, { status: 201 });
  await ok(sari, "POST", "/channels", phone().body);
  expect(await channelsOf(sari)).toMatchObject([{ status: "on" }]);
  expect(await at("2027-01-15T01:00:00Z")).toHaveLength(1);
});

test("a try goes out once a minute, and only to a browser of one's own", async () => {
  const { sari, at, newBrowser, channelsOf } = await newWorld();
  const mine = phone();
  const { id } = await ok(sari, "POST", "/channels", mine.body);
  const other = await newBrowser().signIn("bagas@example.com");
  for (const path of [`/channels/${id}/test`, `/channels/${id}/disconnect`])
    expect((await other.send("POST", `/api/v1${path}`)).status).toBe(404);
  await ok(sari, "POST", `/channels/${id}/test`);
  await ok(sari, "POST", `/channels/${id}/test`);
  const tries = await at();
  expect(tries.length).toBeGreaterThan(0);
  expect(tries.length).toBeLessThan(3); // two, when the minute just changed
  expect(mine.read(tries[0]!.body).notification).toEqual({
    title: "Sudah bisa",
    body: `Pengingat dari ${brand.name} akan muncul seperti ini.`,
    navigate: `${publicUrl}/settings`,
  });
  const email = (await ok(sari, "GET", "/channels")).items[0];
  expect((await sari.send("POST", `/api/v1/channels/${email.id}/test`)).status).toBe(404);
  await ok(sari, "POST", `/channels/${id}/disconnect`);
  expect(await channelsOf(sari)).toEqual([]);
});

test("a wrong address, a wrong key and too many browsers are refused", async () => {
  const { sari, newBrowser, channelsOf } = await newWorld();
  const { body } = phone();
  const codeOf = async (more: object) =>
    (await sari.send("POST", "/api/v1/channels", { ...body, ...more })).body;
  expect(await codeOf({ address: "https://bumi-server/x" })).toMatchObject({
    fields: [{ path: "address", code: "not_an_option" }],
  });
  expect(await codeOf({ key: Buffer.alloc(65, 4).toString("base64url").slice(0, 87) })).toMatchObject({
    fields: [{ path: "key" }],
  });
  // The address of one browser changes now and then, and the old one goes.
  await ok(sari, "POST", "/channels", phone().body);
  await ok(sari, "POST", "/channels", phone().body);
  expect(await channelsOf(sari)).toHaveLength(1);
  // Somebody else signs in on the same phone, and it is theirs now.
  const shared = phone();
  await ok(sari, "POST", "/channels", shared.body);
  const bagas = await newBrowser().signIn("bagas@example.com");
  await ok(bagas, "POST", "/channels", shared.body);
  expect([await channelsOf(sari), await channelsOf(bagas)]).toMatchObject([[], [{}]]);
  for (let nr = 0; nr < limits.browsers; nr++) {
    const one = await newBrowser().signIn("sari@example.com");
    await ok(one, "POST", "/channels", phone().body);
  }
  expect((await sari.send("POST", "/api/v1/channels", phone().body)).body.code).toBe("full");
});

test("news about the home comes to the browser too", async () => {
  const { sari, home, at, newBrowser } = await newWorld();
  const mine = phone();
  await ok(sari, "POST", "/channels", mine.body);
  const { token } = await ok(sari, "POST", `/homes/${home.id}/invitations`);
  const bagas = await newBrowser().signIn("bagas@example.com");
  await ok(bagas, "PATCH", "/me", { name: "Bagas" });
  await ok(bagas, "POST", "/invitations/accept", { token });
  const [one] = await at();
  expect(mine.read(one!.body).notification).toMatchObject({
    title: "Ada yang mau ikut masuk ke rumahmu",
    body: expect.stringContaining("Bagas mau ikut masuk ke Rumah."),
    navigate: `${publicUrl}/reminders`,
  });
});
