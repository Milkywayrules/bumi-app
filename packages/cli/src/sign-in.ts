import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createInterface } from "node:readline";
import { Api, askForKeys } from "./api.ts";
import { say } from "./print.ts";
import { exitCodes, Stop } from "./stop.ts";
import { keep, kept } from "./store.ts";
import { t } from "./words.ts";

/** Without encryption only on this computer. Anywhere else somebody on the way could read the key. */
export function serverFrom(typed: string): string {
  const url = URL.canParse(typed) ? new URL(typed) : null;
  const isHere = url !== null && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (!url || !(url.protocol === "https:" || (url.protocol === "http:" && isHere)))
    throw new Stop("wrongUse", t("wrongServer"));
  return url.origin;
}

/** Without a shell, so that nothing in the address is ever read as a command. */
function openBrowser(address: string): void {
  const [program, ...before] =
    process.platform === "darwin"
      ? ["open"]
      : process.platform === "win32"
        ? [
            `${process.env["SystemRoot"] ?? "C:\\Windows"}\\System32\\rundll32.exe`,
            "url.dll,FileProtocolHandler",
          ]
        : ["xdg-open"];
  const browser = spawn(program!, [...before, address], { stdio: "ignore", detached: true });
  browser.on("error", () => {}); // the link stands in the terminal as well
  browser.unref();
}

/** The code that lets this computer in, or null when the person said no. */
type Said = { code: string | null };

/** What the browser brings back. Anybody on this computer can call this address, but nobody else knows the state. */
function read(address: string, returnTo: string, state: string): Said | null {
  if (!URL.canParse(address, returnTo)) return null;
  const { origin, pathname, searchParams } = new URL(address, returnTo);
  if (origin + pathname !== returnTo || searchParams.get("state") !== state) return null;
  const code = searchParams.get("code");
  return code || searchParams.has("error") ? { code } : null;
}

/**
 * Sends the person to the page where they say yes, and waits for the answer on this computer. When their
 * browser is on another computer, they can paste the address where it ended.
 */
async function askPerson(server: string, withBrowser: boolean) {
  const [verifier, state] = [randomBytes(32), randomBytes(16)].map((bytes) => bytes.toString("base64url"));
  const waiting = createServer();
  await new Promise<void>((ready, wrong) =>
    waiting.once("error", wrong).listen(0, "127.0.0.1", () => ready()),
  );
  const returnTo = `http://127.0.0.1:${(waiting.address() as AddressInfo).port}/return`;
  const address = `${server}/api/auth/oauth2/authorize?${new URLSearchParams({
    response_type: "code",
    client_id: "cli",
    redirect_uri: returnTo,
    scope: "read write offline_access",
    state: state!,
    code_challenge: createHash("sha256").update(verifier!).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${server}/api`,
  })}`;

  // Everybody on this computer can read with which address a program was started. So the browser gets one that
  // leads to the link only once, and a second visit ends the login. Somebody who is quicker than the browser and
  // also answers before it arrives is not stopped. What they gain is that this computer opens a home of theirs.
  const first = `/${randomBytes(16).toString("base64url")}`;
  let isOpened = false;

  const isPerson = process.stdin.isTTY === true;
  const typed = isPerson ? createInterface({ input: process.stdin }) : null;
  let timer: NodeJS.Timeout | undefined;
  try {
    const said = await new Promise<Said>((done, wrong) => {
      waiting.on("request", (request, answer) => {
        if (request.url === first && request.method === "GET" && !isOpened) {
          isOpened = true;
          answer
            .writeHead(302, {
              Location: address,
              "Cache-Control": "no-store",
              "Referrer-Policy": "no-referrer",
            })
            .end();
          return;
        }
        const isSecond = request.url === first && request.method === "GET";
        if (isSecond) wrong(new Stop("failed", t("openedTwice")));
        const found = read(request.url ?? "", returnTo, state!);
        answer.writeHead(found ? 200 : 404, {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
          Connection: "close",
        });
        answer.end(found ? t(found.code ? "pageDone" : "pageRefused") : isSecond ? t("openedTwice") : "");
        if (found) answer.once("close", () => done(found));
      });
      typed?.on("line", (line) => {
        const found = read(line.trim(), returnTo, state!);
        if (found) done(found);
        else if (line.trim()) say(t("wrongAddress"));
      });
      timer = setTimeout(() => wrong(new Stop("failed", t("tooLate"))), 10 * 60_000);
      say(`${t("opening")}\n\n${address}\n`);
      if (isPerson) say(t("paste"));
      if (withBrowser) openBrowser(new URL(first, returnTo).href);
    });
    return { ...said, verifier: verifier!, returnTo };
  } finally {
    clearTimeout(timer);
    typed?.close();
    waiting.close();
    waiting.closeAllConnections(); // browsers keep some open that they never use
  }
}

export async function signIn(server: string, withBrowser: boolean) {
  const { code, verifier, returnTo } = await askPerson(server, withBrowser);
  if (code === null) throw new Stop("failed", t("refused"));
  const keys = await askForKeys(server, {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: returnTo,
  });
  if (!keys) throw new Stop("failed", t("tooLate"));
  const before = kept();
  const me = await new Api({ server, connectionId: "", ...keys }).me().catch((error: unknown) => {
    say(t("newStays")); // without its id nobody can switch it off from here
    throw error;
  });
  // Nobody could end the one before from here later. It comes first, because it can write its own new keys.
  if (before)
    await new Api(before).ask("POST", `/connections/${before.connectionId}/off`).catch((error: unknown) => {
      if (!(error instanceof Stop)) throw error;
      if (error.code !== exitCodes.signInAgain) say(t("oldStays"));
    });
  keep({ server, connectionId: me.id, ...keys });
  return me;
}
