import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer, type RequestListener } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { brand } from "@app/contract";
import { afterAll, beforeEach, expect, test, vi } from "vitest";

// What the tool does with its keys when something goes wrong. The server here answers as each test wants.
const answers: Record<string, RequestListener> = {};
const server = createServer((request, answer) => {
  const found = answers[request.url ?? ""];
  if (found) found(request, answer);
  else answer.writeHead(404).end();
});
await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const root = mkdtempSync(join(tmpdir(), "keys-"));
afterAll(() => {
  server.close();
  rmSync(root, { recursive: true });
});

const token = "/api/auth/oauth2/token";
const json =
  (body: unknown, status = 200): RequestListener =>
  (_, answer) =>
    void answer.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
const old = { server: address, connectionId: "old", key: "old-key", renewKey: "old-renewal" };

let config = "";
let file = "";
let count = 0;
beforeEach(() => {
  for (const key of Object.keys(answers)) delete answers[key];
  config = join(root, String(++count));
  file = join(config, brand.command, "connection.json");
  mkdirSync(join(config, brand.command), { recursive: true });
  // A stand-in for the program that opens a browser. It writes down what it was asked to open.
  const opener = join(config, "xdg-open");
  writeFileSync(opener, `#!/bin/sh\necho "$1" > "${config}/opened"\n`);
  chmodSync(opener, 0o755);
});
const kept = () => JSON.parse(readFileSync(file, "utf8"));

function start(...words: string[]) {
  const main = new URL("../src/main.ts", import.meta.url).pathname;
  const child = spawn(process.execPath, [main, ...words], {
    env: { PATH: `${config}${delimiter}${process.env["PATH"]}`, XDG_CONFIG_HOME: config, LANG: "en" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let text = "";
  for (const one of [child.stdout, child.stderr])
    one.setEncoding("utf8").on("data", (more) => (text += more));
  return new Promise<{ code: number | null; text: string }>((done) =>
    child.once("close", (code) => done({ code, text })),
  );
}
async function opened(): Promise<string> {
  await vi.waitFor(() => expect(existsSync(join(config, "opened"))).toBe(true), 10_000);
  return vi.waitFor(() => {
    const link = readFileSync(join(config, "opened"), "utf8").trim();
    expect(link).not.toBe("");
    return link;
  });
}

// Mac and Windows open a browser with a program that no test can replace this way.
test.skipIf(process.platform !== "linux")(
  "the browser starts with an address that works once, and login ends with an idle connection open",
  async () => {
    writeFileSync(file, JSON.stringify(old));
    chmodSync(join(config, brand.command), 0o777);
    answers[token] = json({ access_token: "new-key", refresh_token: "new-renewal" });
    answers["/api/v1/connection"] = json({ id: "new", canWrite: true, home: { id: "h", name: "Rumah" } });
    answers["/api/v1/connections/old/off"] = json({}, 500);
    const ended = start("login", "--server", address);
    const link = await opened();
    expect(link).not.toMatch(/state|challenge/);
    const answer = await fetch(link, { redirect: "manual" });
    const asked = new URL(answer.headers.get("Location")!).searchParams;
    const returnTo = asked.get("redirect_uri")!;
    const idle = connect(Number(new URL(returnTo).port), "127.0.0.1").on("error", () => {});
    await new Promise((ready) => idle.once("connect", ready));
    await fetch(`${returnTo}?code=abc&state=${asked.get("state")}`);
    const { code, text } = await ended;
    expect(code).toBe(0);
    expect(text).toContain("The connection from before couldn't be switched off");
    expect(kept()).toEqual({ server: address, connectionId: "new", key: "new-key", renewKey: "new-renewal" });
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(join(config, brand.command)).mode & 0o777).toBe(0o700);
  },
);

test.skipIf(process.platform !== "linux")("login stops when that address is opened twice", async () => {
  const ended = start("login", "--server", address);
  const link = await opened();
  await fetch(link, { redirect: "manual" });
  await fetch(link, { redirect: "manual" }).catch(() => undefined);
  expect(await ended).toMatchObject({ code: 1, text: expect.stringContaining("opened twice") });
  expect(existsSync(file)).toBe(false);
});

test.each<[string, RequestListener]>([
  ["a damaged answer", (_, answer) => void answer.end('{"access_token":"secret-key",')],
  ["a proxy that says no", (_, answer) => void answer.writeHead(403).end("<html>secret-key</html>")],
])("%s keeps the keys, and says nothing of them", async (_, renewal) => {
  writeFileSync(file, JSON.stringify(old));
  answers["/api/v1/connection"] = json({}, 401);
  answers[token] = renewal;
  const { code, text } = await start("status");
  expect(code).toBe(1);
  expect(text).toContain("can't be reached");
  expect(text).not.toContain("secret-key");
  expect(kept()).toEqual(old);
});

test("a slow renewal does not bring back a connection that was replaced", async () => {
  writeFileSync(file, JSON.stringify(old));
  const now = { ...old, connectionId: "new", key: "new-key" };
  answers["/api/v1/connection"] = json({}, 401);
  answers[token] = (request, answer) => {
    writeFileSync(file, JSON.stringify(now));
    json({ access_token: "late", refresh_token: "late" })(request, answer);
  };
  await start("status");
  expect(kept()).toEqual(now);
});
