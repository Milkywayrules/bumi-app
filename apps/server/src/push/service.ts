import { createPrivateKey, generateKeyPairSync } from "node:crypto";
import type { Pool } from "pg";
import { type BrowserKeys, passFor, sealFor } from "./seal.ts";

/** One browser of one person. `session` is where they were signed in when they turned it on. */
export type PushAddress = BrowserKeys & { url: string; session: string };
export type PushMessage = { title: string; body: string; url: string };

/** For how long the company may keep a message for a phone that is off. Apple may keep only the newest. */
const keptSeconds = 3 * 24 * 60 * 60;

/**
 * The companies behind the browsers: Google, Mozilla, Apple and Microsoft. The last two use many hosts, and
 * Apple asks for this ending: https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
 */
const hosts = ["fcm.googleapis.com", "updates.push.services.mozilla.com"];
const endings = [".push.apple.com", ".notify.windows.com"];

/** The address comes from a browser, so without this it could be one inside our own network. */
export function isPushAddress(text: string): boolean {
  if (!URL.canParse(text)) return false;
  const { href, protocol, username, password, port, hostname } = new URL(text);
  return (
    // Written in one way only, so that everything that reads it later reads the same.
    href === text &&
    protocol === "https:" &&
    username + password + port === "" &&
    (hosts.includes(hostname) || endings.some((ending) => hostname.endsWith(ending)))
  );
}

export class PushError extends Error {
  override name = "PushError";
  code: string;
  /** How long the company wants us to wait. */
  seconds: number | null;
  constructor(code: string, seconds: number | null = null) {
    super("A browser message was not taken");
    this.code = code;
    this.seconds = seconds;
  }
}

/** Sends one message. With the same `id` it takes the place of the one before on the screen, so a repeat shows once. */
export type SendPush = (to: PushAddress, message: PushMessage, id: string) => Promise<void>;

const keyName = "push";

/** Makes our key at the first start. The page needs the public half, and only the worker reads the other. */
async function ourKey(pool: Pool) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const { x, y } = publicKey.export({ format: "jwk" });
  // The form that browsers want: a 4, and then the two halves.
  const shown = Buffer.concat([Buffer.from([4]), Buffer.from(x!, "base64url"), Buffer.from(y!, "base64url")]);
  await pool.query(
    "insert into app.server_key (name, public, private) values ($1, $2, $3) on conflict do nothing",
    [keyName, shown.toString("base64url"), privateKey.export({ type: "pkcs8", format: "pem" })],
  );
  const { rows } = await pool.query<{ public: string; private: string }>(
    "select public, private from app.server_key where name = $1",
    [keyName],
  );
  return { shown: rows[0]!.public, secret: createPrivateKey(rows[0]!.private) };
}

export async function openPush(
  pool: Pool,
  publicUrl: string,
  ask: (url: string, how: RequestInit) => Promise<Response> = fetch,
): Promise<SendPush> {
  const { shown, secret } = await ourKey(pool);
  // Apple wants no new pass more often than once an hour. This one is good for twelve.
  const passes = new Map<string, { pass: string; until: number }>();
  const passTo = (origin: string) => {
    const now = Date.now();
    const old = passes.get(origin);
    if (old && now < old.until) return old.pass;
    if (passes.size >= 100) passes.clear();
    const pass = passFor(origin, publicUrl, secret, new Date(now));
    passes.set(origin, { pass, until: now + 6 * 60 * 60 * 1000 });
    return pass;
  };
  return async (to, { title, body, url }, id) => {
    // Asked again here, because the list can be shorter now than when it was saved.
    if (!isPushAddress(to.url)) throw new PushError("410");
    // Safari shows this form by itself. For the others our own script reads it.
    const text = JSON.stringify({ web_push: 8030, notification: { title, body, navigate: url, tag: id } });
    let answer: Response;
    try {
      answer = await ask(to.url, {
        method: "POST",
        headers: {
          Authorization: `vapid t=${passTo(new URL(to.url).origin)}, k=${shown}`,
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: String(keptSeconds),
          // It is what somebody waits for in the morning, so a sleeping phone may show it too.
          Urgency: "high",
        },
        body: new Uint8Array(sealFor(to, text)),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      await answer.body?.cancel();
    } catch {
      // The error of `fetch` is not passed on, because it could name the address.
      throw new PushError("no_answer");
    }
    if (answer.ok) return;
    const wait = Number(answer.headers.get("Retry-After"));
    throw new PushError(String(answer.status), wait > 0 ? Math.min(wait, 60 * 60) : null);
  };
}

/** What the page needs to ask the browser. Null until the worker has started once. */
export function openPushKey(web: Pool): () => Promise<string | null> {
  let key: string | undefined;
  return async () => {
    if (!key) {
      const { rows } = await web.query<{ public: string }>(
        "select public from app.server_key where name = $1",
        [keyName],
      );
      key = rows[0]?.public;
    }
    return key ?? null;
  };
}
