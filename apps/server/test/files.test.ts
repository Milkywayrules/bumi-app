import { setTimeout } from "node:timers/promises";
import { crc32 } from "node:zlib";
import { limits } from "@app/contract";
import type { Context } from "hono";
import { afterEach, expect, test, vi } from "vitest";
import { disposition } from "../src/commands/files.ts";
import { openPool } from "../src/db/pool.ts";
import { clean } from "../src/files/clean.ts";
import { openFiles } from "../src/files/storage.ts";
import { forgetUploads } from "../src/files/uploads.ts";
import { passOn } from "../src/http/bytes.ts";
import { type Browser, newApp, publicUrl } from "./client.ts";
import { film, noted as photos, plain } from "./photos.ts";
import { query } from "./postgres.ts";

vi.spyOn(process.stdout, "write").mockImplementation(() => true);
afterEach(() => void vi.unstubAllGlobals());

const { app, files, newBrowser, adminUrl, urls } = await newApp();
const uuid = () => crypto.randomUUID();
let people = 0;
const newPerson = () => newBrowser().signIn(`orang${++people}@example.com`);

const pdf = Buffer.from("%PDF-1.7\n%%EOF\n");
const wholeOf = (file: Buffer): Buffer | string => {
  const found = clean(file);
  return typeof found === "string" ? found : Buffer.concat(found.parts);
};

/** Somebody with a home and a bill that is paid. */
async function newHome() {
  const sari = await newPerson();
  const make = async (path: string, body: object) => (await sari.send("POST", path, body)).body;
  const home = `/api/v1/homes/${(await make("/api/v1/homes", { name: "Rumah", timeZone: "Asia/Jakarta" })).id}`;
  const thing = await make(`${home}/things`, {
    clientId: uuid(),
    kind: "utility",
    name: "Listrik",
    schedules: [],
  });
  const content = { kind: "payment", happenedOn: "2026-12-01", note: null, amountIdr: 1, paidBy: null };
  const entry = await make(`${home}/entries`, { clientId: uuid(), thingId: thing.id, content });
  const ofEntry = { type: "entry", id: entry.id };
  const announce = (file: Buffer, more: object = {}, who = sari) =>
    who.send("POST", `${home}/files`, {
      of: ofEntry,
      name: "Struk.jpg",
      mediaType: "image/jpeg",
      bytes: file.length,
      ...more,
    });
  const add = async (file: Buffer, more?: object) => {
    const { body } = await announce(file, more);
    return {
      path: `${home}/files/${body.id}/content`,
      sent: await upload(sari, `${home}/files/${body.id}/content`, file),
    };
  };
  return { sari, home, thing, entry, announce, add };
}

async function join(home: string, who: Browser) {
  const { id } = (await who.send("GET", "/api/v1/me")).body;
  await query(
    adminUrl,
    `insert into app.membership (household_id, person_id, role, approved_at) values ('${home.split("/")[4]}', '${id}', 'member', now())`,
  );
}

/** Bytes are not JSON, so this goes past the helper of the browser. */
async function raw(
  who: Browser,
  method: string,
  path: string,
  file?: Buffer,
  headers = {},
  body?: ReadableStream,
) {
  return app.request(path, {
    method,
    headers: {
      Origin: publicUrl,
      Cookie: [...who.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
      ...(file && { "Content-Length": String(file.length) }),
      ...headers,
    },
    ...(file && { body: new Uint8Array(file) }),
    ...(body && { body, duplex: "half" }),
  } as RequestInit);
}
const upload = async (who: Browser, path: string, file: Buffer, headers = {}) => {
  const answer = await raw(who, "POST", path, file, headers);
  // oxlint-disable-next-line typescript/no-explicit-any -- as in the helper of the browser
  return { status: answer.status, body: (await answer.json()) as any };
};
const newest = () => [...files.kept.values()].at(-1)!;

test("a photo of a receipt is stored without its notes, and opens for the people at home", async () => {
  const { sari, home, entry, add } = await newHome();
  const { path, sent } = await add(photos.jpeg);
  expect(sent).toMatchObject({ status: 200, body: { name: "Struk.jpg", mediaType: "image/jpeg" } });
  const stored = Buffer.from(await newest().arrayBuffer());
  expect(stored.includes("SECRET")).toBe(false);
  expect(sent.body.bytes).toBe(stored.length);

  const answer = await raw(sari, "GET", path);
  expect(Buffer.from(await answer.arrayBuffer())).toEqual(stored);
  expect(Object.fromEntries(answer.headers)).toMatchObject({
    "content-type": "image/jpeg",
    "content-disposition": `inline; filename="proof.jpeg"; filename*=UTF-8''Struk.jpg`,
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
    "cross-origin-resource-policy": "same-origin",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  });
  const [listed] = (await sari.send("GET", `${home}/entries`)).body.items;
  expect(listed).toMatchObject({ id: entry.id, files: [sent.body] });
});

test("nobody else opens it: a stranger, another family, a person who left", async () => {
  const { sari, home, add } = await newHome();
  const { path } = await add(photos.jpeg);
  expect((await raw(newBrowser(), "GET", path)).status).toBe(401);
  const other = await newHome();
  expect((await raw(other.sari, "GET", path)).status).toBe(404);
  expect((await raw(other.sari, "GET", path.replace(home, other.home))).status).toBe(404);
  const bagas = await newPerson();
  await join(home, bagas);
  expect((await raw(bagas, "GET", path)).status).toBe(200);
  await query(
    adminUrl,
    `update app.membership set left_at = now() where household_id = '${home.split("/")[4]}' and role = 'member'`,
  );
  expect((await raw(bagas, "GET", path)).status).toBe(404);
  // What is in the bin does not open either.
  await query(
    adminUrl,
    `update app.entry set deleted_at = now() where household_id = '${home.split("/")[4]}'`,
  );
  expect((await raw(sari, "GET", path)).status).toBe(404);
});

test("nobody sees a file before we have looked at it, and nobody else sends its bytes", async () => {
  const { sari, home, announce } = await newHome();
  const { id } = (await announce(photos.png)).body;
  const path = `${home}/files/${id}/content`;
  expect((await raw(sari, "GET", path)).status).toBe(404);
  expect((await sari.send("GET", `${home}/entries`)).body.items[0].files).toEqual([]);

  const bagas = await newPerson();
  await join(home, bagas);
  expect((await upload(bagas, path, photos.png)).status).toBe(404);
  expect((await upload(sari, path, photos.png, { Origin: "https://evil.example" })).body.code).toBe(
    "wrong_origin",
  );
  expect((await upload(sari, path, photos.png)).status).toBe(200);
  expect((await raw(bagas, "GET", path)).status).toBe(200);
});

test("a lost answer can be asked for again, and the checked file cannot be swapped", async () => {
  const { sari, add } = await newHome();
  const { path, sent } = await add(photos.jpeg);
  const before = await newest().arrayBuffer();
  expect(await upload(sari, path, photos.webp)).toEqual(sent);
  expect(await newest().arrayBuffer()).toEqual(before);
});

/** Sends the first bytes now and the rest when the test says so. */
function slowly(who: Browser, path: string, file: Buffer) {
  const rest = Promise.withResolvers<void>();
  const begun = Promise.withResolvers<void>();
  let step = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(to) {
        if (step++ === 0) return to.enqueue(new Uint8Array(file.subarray(0, 4)));
        begun.resolve();
        await rest.promise;
        to.enqueue(new Uint8Array(file.subarray(4)));
        to.close();
      },
    },
    { highWaterMark: 0 },
  );
  const answer = raw(who, "POST", path, undefined, { "Content-Length": String(file.length) }, body);
  return { answer, begun: begun.promise, finish: rest.resolve };
}

test("a slow second upload cannot replace a file that we have looked at", async () => {
  const { sari, home, announce } = await newHome();
  const { id } = (await announce(photos.jpeg)).body;
  const path = `${home}/files/${id}/content`;
  // The same file, written in capital letters.
  const slow = slowly(sari, path.replace(id, id.toUpperCase()), pdf);
  await slow.begun;
  const quick = upload(sari, path, photos.jpeg);
  // Long enough for the second one to get through, if nothing held it back.
  await setTimeout(300);
  slow.finish();
  expect((await slow.answer).status).toBe(200);
  // The second one waited, and gets what the first one brought.
  expect((await quick).body.mediaType).toBe("application/pdf");
  expect(Buffer.from(await newest().arrayBuffer())).toEqual(pdf);
});

test("a home that closes while a file comes in keeps the file out", async () => {
  const { sari, home, announce } = await newHome();
  const { id } = (await announce(pdf)).body;
  const slow = slowly(sari, `${home}/files/${id}/content`, pdf);
  await slow.begun;
  const before = files.kept.size;
  await query(
    adminUrl,
    `update app.household set deleted_at = now(), erase_after = now() + interval '30 days' where id = '${home.split("/")[4]}'`,
  );
  slow.finish();
  expect((await slow.answer).status).toBe(409);
  expect(files.kept.size).toBe(before);
});

test("a photo opens while two uploads are slow, and only four are open at once for one person", async () => {
  const { sari, home, announce, add } = await newHome();
  const { path } = await add(photos.jpeg);
  const slow = await Promise.all(
    [1, 2].map(async () => {
      const { id } = (await announce(pdf)).body;
      return slowly(sari, `${home}/files/${id}/content`, pdf);
    }),
  );
  await Promise.all(slow.map(({ begun }) => begun));
  const open = await Promise.all([1, 2, 3, 4].map(() => raw(sari, "GET", path)));
  let fifthCame = false;
  const fifth = raw(sari, "GET", path).then((answer) => ((fifthCame = true), answer));
  // Asking about a file needs no place.
  expect((await raw(sari, "HEAD", path)).headers.get("content-length")).toBeTruthy();
  await setTimeout(100);
  expect(fifthCame).toBe(false);
  await open[0]!.body!.cancel();
  await (await fifth).arrayBuffer();
  await Promise.all(open.slice(1).map((answer) => answer.arrayBuffer()));
  for (const { finish } of slow) finish();
  await Promise.all(slow.map(({ answer }) => answer));
});

test("only a photo or a PDF comes in, whatever it calls itself", async () => {
  const { sari, home, add, announce } = await newHome();
  const page = Buffer.from("<html><script>alert(1)</script></html>");
  expect((await add(page)).sent).toMatchObject({ status: 415, body: { code: "wrong_type" } });
  expect((await add(pdf)).sent.body).toMatchObject({ mediaType: "application/pdf" });
  const { id } = (await announce(pdf)).body;
  const path = `${home}/files/${id}/content`;
  expect((await upload(sari, path, photos.jpeg)).body.code).toBe("too_large"); // more than announced
  expect((await upload(sari, path, pdf, { "Content-Length": "" })).body.code).toBe("invalid");
  expect((await upload(sari, path, pdf.subarray(0, 9), { "Content-Length": "15" })).body.code).toBe(
    "invalid",
  );
  expect((await upload(sari, path, pdf, { "Content-Length": "9" })).body.code).toBe("too_large");
  const long = await announce(pdf, { bytes: limits.file.bytes + 1 });
  expect(long.body.fields).toEqual([{ path: "bytes", code: "too_big" }]);
});

test("a stranger's file is never read", async () => {
  let read = false;
  const body = new ReadableStream(
    { pull: (to) => ((read = true), to.enqueue(new Uint8Array(65_536))) },
    { highWaterMark: 0 },
  );
  const answer = await app.request(`/api/v1/homes/${uuid()}/files/${uuid()}/content`, {
    method: "POST",
    headers: { Origin: publicUrl, "Content-Length": "9999999" },
    body,
    duplex: "half",
  } as RequestInit);
  expect(answer.status).toBe(401);
  expect(read).toBe(false);
});

test("a thing has proofs of its own, and one thing holds only so many", async () => {
  const { sari, home, thing, announce, add } = await newHome();
  const of = { type: "thing", id: thing.id };
  const { sent } = await add(pdf, { of, name: "Garansi" });
  const list = await sari.send("GET", `${home}/files?thingId=${thing.id}`);
  expect(list.body.items).toEqual([sent.body]);
  // A file that was refused takes no place.
  expect((await add(Buffer.from("text"), { of })).sent.body.code).toBe("wrong_type");
  for (let i = 1; i < limits.proofs; i++) expect((await announce(pdf, { of })).status).toBe(200);
  expect((await announce(pdf, { of })).body).toMatchObject({ code: "full", params: { most: limits.proofs } });
  expect((await announce(pdf)).status).toBe(200);
  // Twenty are on their way now.
  expect((await announce(pdf)).body.code).toBe("too_many");
  await query(
    adminUrl,
    `update app.file set status = 'ready' where deleted_at is null;
     insert into app.file (household_id, name, media_type, bytes, uploaded_by, status, deleted_at)
     select household_id, 'x', media_type, ${limits.file.bytes}, uploaded_by, 'ready', now() from app.file, generate_series(1, 110)
     where id = '${sent.body.id}'`,
  );
  // What is in the bin takes room too.
  expect((await announce(pdf)).body.code).toBe("full");
});

test("what never arrived whole is cleared away after a day", async () => {
  const { sari, home, announce, add } = await newHome();
  const { sent } = await add(photos.jpeg);
  const old = (await announce(pdf)).body.id;
  const young = (await announce(pdf)).body.id;
  const admin = openPool(adminUrl, "test admin");
  const { rows } = await admin.query<{ storage_key: string }>(
    "update app.file set created_at = now() - interval '25 hours' where id = any($1) returning storage_key",
    [[old, sent.body.id]],
  );
  for (const row of rows) await files.put(row.storage_key, [pdf], "");
  expect((await upload(sari, `${home}/files/${old}/content`, pdf)).body.code).toBe("gone");
  const worker = openPool(urls.app_worker, "test worker");
  const before = files.kept.size;
  await forgetUploads(worker, files);
  await worker.end();
  expect(files.kept.size).toBe(before - 1);
  const left = await admin.query("select id from app.file where id = any($1) order by id", [
    [old, young, sent.body.id],
  ]);
  await admin.end();
  expect(left.rows).toEqual([{ id: sent.body.id }, { id: young }]);
});

test("no login of the server can move a proof", async () => {
  await expect(query(urls.app_web, "update app.file set entry_id = null")).rejects.toThrow(
    "permission denied",
  );
});

test.each(Object.entries(photos))(
  "a %s keeps its picture and which way up it is, and nothing else",
  (_, file) => {
    const whole = wholeOf(file) as Buffer;
    expect(file.includes("SECRET")).toBe(true);
    expect(whole.includes("SECRET")).toBe(false);
    // Our own note: one entry, 0x0112, a short, turned 6.
    expect(whole.includes(Buffer.from("4d4d002a000000080001011200030000000100060000", "hex"))).toBe(true);
    expect(wholeOf(whole)).toEqual(whole);
  },
);

test.each(Object.entries(photos))("a %s that breaks off is refused, wherever it ends", (_, file) => {
  const whole = wholeOf(file) as Buffer;
  for (let end = 0; end < whole.length; end++)
    expect(wholeOf(whole.subarray(0, end)), `${end}`).toBe("wrong_type");
});

test("a picture that unpacks to more than a phone can hold is refused", () => {
  const jpeg = wholeOf(photos.jpeg) as Buffer;
  const size = jpeg.indexOf(Buffer.from([0xff, 0xc0])) + 5;
  const resized = (high: number, wide: number) => {
    const other = Buffer.from(jpeg);
    other.writeUInt16BE(high, size);
    other.writeUInt16BE(wide, size + 2);
    return other;
  };
  expect(wholeOf(resized(6144, 8192))).toBeInstanceOf(Buffer);
  expect(wholeOf(resized(5101, 10_000))).toBe("too_large");
  expect(wholeOf(resized(0, 100))).toBe("wrong_type");

  const png = Buffer.from(wholeOf(photos.png) as Buffer);
  png.writeUInt32BE(60_000_000, 16);
  expect(wholeOf(png)).toBe("wrong_type"); // its sum is wrong now
  png.writeUInt32BE(crc32(png.subarray(12, 29)), 29);
  expect(wholeOf(png)).toBe("too_large");
});

test.each(Object.entries(plain))("%s stays as it is", (_, file) => {
  expect(wholeOf(file)).toEqual(file);
});

test("a film is refused, and so is a PNG with a piece that nobody knows but that it needs", () => {
  expect(wholeOf(film)).toBe("wrong_type");
  const unknown = Buffer.from("\0\0\0\0ABCD\0\0\0\0", "latin1");
  unknown.writeUInt32BE(crc32(unknown.subarray(4, 8)), 8);
  const start = photos.png.subarray(0, 33);
  expect(wholeOf(Buffer.concat([start, unknown, photos.png.subarray(33)]))).toBe("wrong_type");
});

const note = (hex: string) => {
  const body = Buffer.concat([
    Buffer.from("Exif\0\0", "latin1"),
    Buffer.from(hex.replaceAll(" ", ""), "hex"),
  ]);
  const jpeg = wholeOf(plain["a JPEG for printing"]) as Buffer;
  // With two bytes that only fill the space before the next piece.
  const head = Buffer.from([0xff, 0xff, 0xff, 0xe1, 0, body.length + 2]);
  return wholeOf(Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)])) as Buffer;
};
const turned = (turn: number) =>
  Buffer.from(`4d4d002a0000000800010112000300000001000${turn}`.slice(0, 38) + `0${turn}`, "hex");

test("the note about which way up a photo is can be written in several ways", () => {
  expect(note("49492a00 08000000 0100 1201 0300 01000000 08000000 00000000").includes(turned(8))).toBe(true);
  expect(note("4d4d002a 00000008 0001 0112 0004 00000001 00000003 00000000").includes(turned(3))).toBe(true);
  for (const broken of [
    "",
    "4d4d",
    "4d4d002a ffffffff 0001",
    "49492a00 08000000 ffff 1201 0300 01000000 09000000",
  ])
    expect(note(broken)).toEqual(plain["a JPEG for printing"]);
});

const many = (start: Buffer, one: Buffer) => {
  const file = Buffer.alloc(limits.file.bytes, one);
  start.copy(file);
  if (start.length === 12) file.writeUInt32LE(file.length - 8, 4);
  return file;
};

test("millions of empty pieces are refused at once, also when none of them would be kept", () => {
  const empty = Buffer.from("\0\0\0\0eXIf\0\0\0\0", "latin1");
  empty.writeUInt32BE(crc32(empty.subarray(4, 8)), 8);
  const hostile = [
    many(Buffer.from([0xff, 0xd8]), Buffer.from([0xff, 0xdb, 0, 2])),
    Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(9_999_990, "\xff\xe1\0\x08Exif\0\0", "latin1")]),
    Buffer.concat([photos.png.subarray(0, 33), Buffer.alloc(9_999_996, empty)]),
    many(Buffer.from("RIFF\0\0\0\0WEBP", "latin1"), Buffer.from("EXIF\0\0\0\0", "latin1")),
  ];
  const started = performance.now();
  for (const file of hostile) expect(wholeOf(file)).toBe("wrong_type");
  expect(performance.now() - started).toBeLessThan(1_000);
});

test("a reader who stops reading, and a storage that breaks off, give their place back", async () => {
  const c = { env: {} } as Context;
  const left: string[] = [];
  let cancelled = false;
  const endless = new ReadableStream<Uint8Array>({
    pull: (to) => to.enqueue(new Uint8Array(10)),
    cancel: () => void (cancelled = true),
  });
  await passOn(
    c,
    () => left.push("late"),
    async () => endless,
    20,
  );
  await expect.poll(() => [left, cancelled]).toEqual([["late"], true]);
  const never = new ReadableStream<Uint8Array>({ pull: () => new Promise(() => {}) });
  const reader = (
    await passOn(
      c,
      () => left.push("closed"),
      async () => never,
    )
  ).getReader();
  void reader.read();
  await reader.cancel();
  expect(JSON.stringify(vi.mocked(process.stdout.write).mock.calls)).not.toContain("a file broke off");

  const broken = new ReadableStream<Uint8Array>({
    pull: () => Promise.reject(new Error("connect ECONNREFUSED 10.0.0.1:443")),
  });
  const sent = await passOn(
    c,
    () => left.push("broken"),
    async () => broken,
  );
  expect(await new Response(sent).text()).toBe("");
  await expect(
    passOn(
      c,
      () => left.push("away"),
      () => Promise.reject(new Error("away")),
    ),
  ).rejects.toThrow("away");
  expect(left).toEqual(["late", "closed", "broken", "away"]);
  expect(JSON.stringify(vi.mocked(process.stdout.write).mock.calls)).not.toContain("10.0.0.1");
});

const coded = (name: string, type: Parameters<typeof disposition>[1] = "image/png") =>
  /filename\*=UTF-8''([!#$&+.^_`|~%\w-]+)$/.exec(disposition(name, type))?.[1];
test("a name stays readable, and never says that a file is something else", () => {
  expect(decodeURIComponent(coded(`Struk "PLN" (1)'*.png`)!)).toBe(`Struk "PLN" (1)'*.png`);
  expect(decodeURIComponent(coded("baris\u2028dua 🧾.PNG")!)).toBe("baris\u2028dua 🧾.PNG");
  expect(decodeURIComponent(coded("setengah \ud83e")!)).toBe("setengah \ufffd.png");
  expect(decodeURIComponent(coded("tagihan.exe", "application/pdf")!)).toBe("tagihan.exe.pdf");
  expect(disposition("a.pdf", "application/pdf")).toMatch(/^attachment; filename="proof.pdf"; /);
});

test("the storage gets signed requests, under one folder", async () => {
  const asked: [string, RequestInit][] = [];
  vi.stubGlobal("fetch", async (url: string, how: RequestInit) => {
    asked.push([String(url), how]);
    return new Response(how.method === "GET" ? "file" : null);
  });
  const storage = openFiles({
    APP_ENV: "staging",
    S3_ENDPOINT: "https://storage.example.com",
    S3_BUCKET: "app-files",
    S3_ACCESS_KEY_ID: "id",
    S3_SECRET_ACCESS_KEY: "typed-secret",
  });
  await storage.put("a1", [pdf], "application/pdf");
  expect(await new Response(await storage.get("a1")).text()).toBe("file");
  await storage.remove("a1");
  expect(asked.map(([url, { method }]) => `${method} ${url}`)).toEqual(
    ["PUT", "GET", "DELETE"].map((method) => `${method} https://storage.example.com/app-files/files/a1`),
  );
  for (const [, { headers }] of asked) {
    const sent = new Headers(headers).get("Authorization");
    expect(sent).toMatch(/^AWS4-HMAC-SHA256 Credential=id\//);
    expect(sent).not.toContain("typed-secret");
  }
  expect(() => openFiles({ APP_ENV: "production" })).toThrow("Only a local computer");
});
