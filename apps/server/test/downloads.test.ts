import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { afterAll, expect, test, vi } from "vitest";
import { openPool } from "../src/db/pool.ts";
import { openDownloads } from "../src/downloads/make.ts";
import { zip } from "../src/downloads/zip.ts";
import { openFiles } from "../src/files/storage.ts";
import { type Browser, newApp } from "./client.ts";

vi.spyOn(process.stdout, "write").mockImplementation(() => true);
const { app, files, newBrowser, adminUrl, urls } = await newApp({
  now: () => new Date("2027-01-10T03:00:00Z"),
});
const admin = new Pool({ connectionString: adminUrl });
const worker = openPool(urls.app_worker, "test worker");
const { make, clear } = openDownloads(worker, files);
const folder = await mkdtemp(join(tmpdir(), "test-"));
afterAll(async () => {
  await worker.end();
  await admin.end();
  await rm(folder, { recursive: true, force: true });
});
const uuid = () => crypto.randomUUID();
const ok = async (who: Browser, method: string, path: string, body?: unknown) => {
  const answer = await who.send(method, `/api/v1${path}`, body);
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer.body)}`);
  return answer.body;
};
const codeOf = async (who: Browser, method: string, path: string) =>
  (await who.send(method, `/api/v1${path}`)).body?.code as string | undefined;
const listOf = async (who: Browser) => (await ok(who, "GET", "/downloads")).items;

/** A real program opens it, because our own reading would forgive our own mistakes. */
async function unpack(bytes: Uint8Array) {
  const file = join(folder, `${uuid()}.zip`);
  await writeFile(file, bytes);
  const run = (code: string) =>
    execFileSync("python3", ["-I", "-c", code, file], { encoding: "utf8", maxBuffer: 1e8 });
  return JSON.parse(
    run(
      "import sys, json, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps({i.filename: z.read(i).decode('utf-8', 'replace') for i in z.infolist()}))",
    ),
  ) as Record<string, string>;
}
async function fetchFile(who: Browser, id: string) {
  const cookie = [...who.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  const answer = await app.request(`/api/v1/downloads/${id}/file`, { headers: { Cookie: cookie } });
  return { answer, bytes: new Uint8Array(await answer.arrayBuffer()) };
}

let people = 0;
async function start() {
  const signIn = async (name: string) => {
    const browser = await newBrowser().signIn(`salin${++people}@example.com`);
    await ok(browser, "PATCH", "/me", { name });
    return browser;
  };
  const [sari, bagas] = [await signIn("Sari"), await signIn("Bagas")];
  const bagasId: string = (await ok(bagas, "GET", "/me")).id;
  const sariId: string = (await ok(sari, "GET", "/me")).id;
  const home = await ok(sari, "POST", "/homes", { name: "Rumah <Sari>", timeZone: "Asia/Jakarta" });
  await admin.query(
    "insert into app.membership (household_id, person_id, role, approved_at) values ($1, $2, 'member', now())",
    [home.id, bagasId],
  );
  const path = `/homes/${home.id}`;
  const thing = await ok(sari, "POST", `${path}/things`, {
    clientId: uuid(),
    kind: "utility",
    name: "Listrik",
    note: "<script>alert(1)</script>",
    schedules: [
      {
        clientId: uuid(),
        title: "Tagihan",
        rule: { mode: "fixed", anchorDate: "2027-01-20", everyN: 1, everyUnit: "month" },
        expectedIdr: 486_000,
      },
    ],
  });
  const [date] = (await ok(sari, "GET", `${path}/occurrences?from=2027-01-01&to=2027-01-31`)).items;
  const { entry } = await ok(sari, "POST", `${path}/occurrences/${date.id}/done`, {
    clientId: uuid(),
    version: date.version,
    settledOn: "2027-01-09",
    payment: { amountIdr: 481_500, paidBy: bagasId },
  });
  const proof = async (name: string, text: string) => {
    const { rows } = await admin.query<{ key: string }>(
      `insert into app.file (household_id, entry_id, name, media_type, bytes, status, uploaded_by)
       values ($1, $2, $3, 'application/pdf', $4, 'ready', $5) returning storage_key as key`,
      [home.id, entry.id, name, text.length, sariId],
    );
    await files.put(rows[0]!.key, [Buffer.from(text)], "application/pdf");
    return rows[0]!.key;
  };
  return { sari, bagas, bagasId, home, path, thing, entry, proof };
}

test("a copy holds everything of the home, and a page that anybody can read", async () => {
  const { sari, bagas, path, home, proof } = await start();
  await proof("../nota.pdf", "%PDF-satu");
  const lost = await proof("hilang.pdf", "%PDF-dua");
  await proof("struk.pdf", "%PDF-tiga");
  await files.remove(lost);
  await ok(sari, "POST", "/private-space", { timeZone: "Asia/Jakarta" });
  const asked = await ok(sari, "POST", `${path}/downloads`);
  expect(asked).toMatchObject({ home: "Rumah <Sari>", status: "waiting", bytes: null });
  // A second press is the same one.
  expect(await ok(sari, "POST", `${path}/downloads`)).toEqual(asked);
  await make();
  const [ready] = await listOf(sari);
  expect(ready).toMatchObject({ id: asked.id, status: "ready" });
  expect(await listOf(bagas)).toEqual([]);

  const { address } = await ok(sari, "GET", `/downloads/${asked.id}/link`);
  expect(address).toBe(`/api/v1/downloads/${asked.id}/file`);
  const { answer, bytes } = await fetchFile(sari, asked.id);
  expect(answer.headers.get("Content-Length")).toBe(String(bytes.length));
  expect(ready.bytes).toBe(bytes.length);
  expect(answer.headers.get("Content-Disposition")).toContain("Rumah%20%3CSari%3E%20");
  const all = await unpack(bytes);
  expect(Object.keys(all)).toEqual([
    "index.html",
    "data.json",
    "bukti/2027-01-09 Listrik.pdf",
    "bukti/2027-01-09 Listrik 2.pdf",
  ]);
  expect(all["bukti/2027-01-09 Listrik 2.pdf"]).toBe("%PDF-tiga");
  const page = all["index.html"]!;
  for (const text of ["Rp", "481.500", "9 Januari 2027", "Dibayar Bagas", "Tiap bulan", "hilang.pdf (berkas"])
    expect(page).toContain(text);
  expect(page).toContain('href="bukti/2027-01-09%20Listrik%202.pdf"');
  expect(page).not.toContain("<script>");
  expect(page).toContain("Rumah &#60;Sari&#62;");
  const data = JSON.parse(all["data.json"]!);
  expect(data).toMatchObject({ household: { id: home.id }, things: [{ name: "Listrik" }] });
  // Where a proof is stored is nobody's business.
  expect(all["data.json"]).not.toContain("storage_key");

  // The next one takes its place.
  const next = await ok(sari, "POST", `${path}/downloads`);
  await make();
  await clear();
  expect((await listOf(sari)).map(({ id }: { id: string }) => id)).toEqual([next.id]);
  const { rows } = await admin.query<{ key: string }>(
    "select storage_key as key from app.export where household_id = $1",
    [home.id],
  );
  expect(rows).toHaveLength(1);
  expect(files.kept.has(rows[0]!.key)).toBe(true);
});

test("whoever leaves finds the copy of that moment, and nobody else opens it", async () => {
  const { sari, bagas, bagasId, path, thing } = await start();
  // Asked for, and gone before the worker came: only what leaving froze stays.
  await ok(bagas, "POST", `${path}/downloads`);
  await ok(bagas, "POST", `${path}/members/${bagasId}/leave`);
  await ok(sari, "PATCH", `${path}/things/${thing.id}`, { version: 1, name: "Listrik baru" });
  await make();
  const items = await listOf(bagas);
  expect(items).toMatchObject([{ home: "Rumah <Sari>", status: "ready" }]);
  const { bytes } = await fetchFile(bagas, items[0].id);
  const all = await unpack(bytes);
  expect(all["index.html"]).toContain("Listrik");
  expect(JSON.stringify(all)).not.toContain("Listrik baru");
  expect(await codeOf(sari, "GET", `/downloads/${items[0].id}/link`)).toBe("not_found");
  expect((await fetchFile(sari, items[0].id)).answer.status).toBe(404);
  expect(await codeOf(bagas, "POST", `${path}/downloads`)).toBe("not_found");

  // After its time the file goes, and then the row.
  await admin.query("update app.export set expires_at = now() where id = $1", [items[0].id]);
  expect(await listOf(bagas)).toEqual([]);
  expect((await fetchFile(bagas, items[0].id)).answer.status).toBe(404);
  const { rows } = await admin.query("select storage_key as key from app.export where id = $1", [
    items[0].id,
  ]);
  await clear();
  expect(files.kept.has(rows[0].key)).toBe(false);
  expect((await admin.query("select from app.export where id = $1", [items[0].id])).rows).toEqual([]);
});

test("a download asks who is there, and a home that is closing still gives one", async () => {
  const { sari, home, path } = await start();
  await admin.query(
    "update app.household set deleted_at = now(), erase_after = now() + interval '30 days' where id = $1",
    [home.id],
  );
  const { id } = await ok(sari, "POST", `${path}/downloads`);
  expect(await codeOf(sari, "GET", `/downloads/${id}/link`)).toBe("not_found"); // not ready yet
  await make();
  await admin.query("update auth.session set created_at = now() - interval '1 hour'");
  expect(await codeOf(sari, "GET", `/downloads/${id}/link`)).toBe("fresh_code_needed");
  expect((await fetchFile(sari, id)).answer.status).toBe(401);
  // A backup that was restored can name a file that is gone.
  await admin.query("update auth.session set created_at = now()");
  files.kept.clear();
  expect((await fetchFile(sari, id)).answer.status).toBe(410);
});

test("nobody asks for copies without end", async () => {
  const { sari, path } = await start();
  for (let i = 0; i < 10; i++) {
    await ok(sari, "POST", `${path}/downloads`);
    await admin.query("update app.export set expires_at = now() where status = 'waiting'");
  }
  expect(await codeOf(sari, "POST", `${path}/downloads`)).toBe("too_many");
});

test("a large file goes to the storage while it is made, with its size said first", async () => {
  const seen: { length?: string | undefined; bytes: Buffer }[] = [];
  const bucket = createServer((request, answer) => {
    const parts: Buffer[] = [];
    request.on("data", (part: Buffer) => parts.push(part));
    request.on("end", () => {
      seen.push({ length: request.headers["content-length"], bytes: Buffer.concat(parts) });
      answer.end();
    });
  }).listen(0, "127.0.0.1");
  await new Promise((done) => bucket.once("listening", done));
  const storage = openFiles({
    APP_ENV: "local",
    S3_ENDPOINT: `http://127.0.0.1:${(bucket.address() as AddressInfo).port}`,
    S3_BUCKET: "test",
    S3_ACCESS_KEY_ID: "id",
    S3_SECRET_ACCESS_KEY: "secret",
  });
  const content = Buffer.alloc(3_000_000, "nota ");
  const parts = ["a.txt", "b é.txt"].map((name) => ({
    name,
    bytes: content.length,
    open: () => Promise.resolve(content),
  }));
  const { bytes, stream } = zip(parts, new Date("2027-01-10T03:00:00Z"));
  await storage.putStream("x", stream, bytes, "application/zip");
  expect(seen).toHaveLength(1);
  expect(seen[0]!.length).toBe(String(bytes));
  expect(seen[0]!.bytes).toHaveLength(bytes);
  expect(Object.keys(await unpack(seen[0]!.bytes))).toEqual(["a.txt", "b é.txt"]);
  // A file that is not what we noted never becomes a broken copy.
  const wrong = zip([{ name: "a", bytes: 5, open: () => Promise.resolve(Buffer.from("x")) }], new Date());
  await expect(storage.putStream("y", wrong.stream, wrong.bytes, "application/zip")).rejects.toThrow();
  bucket.close();
});
