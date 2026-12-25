import { afterAll } from "vitest";
import type { createApp, Needs } from "../src/http/app.ts";
import type { Mail } from "../src/mail.ts";
import { buildApp } from "./app.ts";
import { newDatabase } from "./database.ts";
import { query } from "./postgres.ts";

export const publicUrl = "https://example.com";

/** The whole app on a database of its own. */
export async function newApp(changed: Partial<Needs> = {}) {
  const { adminUrl, urls } = await newDatabase();
  const { close, ...parts } = buildApp(urls, publicUrl, changed);
  afterAll(close);
  const newBrowser = () => new Browser(parts.app, parts.mails);
  let people = 0;
  /** Somebody who is signed in for the first time. */
  const newPerson = () => newBrowser().signIn(`orang${++people}@example.com`);
  /** The same, for a test that shows a name or needs an id. */
  async function signUp(name: string): Promise<Someone> {
    const email = `${name.toLowerCase()}${++people}@example.com`;
    const browser = await newBrowser().signIn(email);
    await ok(browser, "PATCH", "/me", { name });
    return { browser, email, id: await idOf(browser) };
  }
  /** Somebody lives there from now on, without an invitation. First they ask, or the history would miss it. */
  async function letIn(homeId: string, personId: string, role = "member"): Promise<void> {
    const who = [homeId, personId];
    await query(adminUrl, "insert into app.membership (household_id, person_id, role) values ($1, $2, $3)", [
      ...who,
      role,
    ]);
    await query(
      adminUrl,
      "update app.membership set approved_at = now() where household_id = $1 and person_id = $2",
      who,
    );
  }
  return { ...parts, urls, adminUrl, newBrowser, newPerson, signUp, letIn };
}

export type Someone = { browser: Browser; id: string; email: string };
type Who = Browser | Pick<Someone, "browser">;

export const uuid = () => crypto.randomUUID();

const ask = (who: Who, method: string, path: string, body?: unknown) =>
  (who instanceof Browser ? who : who.browser).send(method, `/api/v1${path}`, body);

/** Sends what has to work, and gives back the answer. */
export async function ok(...asked: Parameters<typeof ask>) {
  const { status, body } = await ask(...asked);
  if (status >= 300) throw new Error(`${asked[1]} ${asked[2]}: ${JSON.stringify(body)}`);
  return body;
}

/** Why the server says no, or undefined when it does not. */
export const codeOf = async (...asked: Parameters<typeof ask>): Promise<string | undefined> =>
  (await ask(...asked)).body?.code;

export const idOf = async (who: Who): Promise<string> => (await ok(who, "GET", "/me")).id;

let browsers = 0;
/** Keeps cookies as a browser does. */
export class Browser {
  cookies = new Map<string, string>();
  /** One of its own, because a test may use up the limit of its network. */
  network = `10.0.${browsers >> 8}.${browsers++ & 255}`;
  #app: ReturnType<typeof createApp>;
  #mails: Mail[];
  constructor(app: ReturnType<typeof createApp>, mails: Mail[]) {
    this.#app = app;
    this.#mails = mails;
  }

  async send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const answer = await this.#app.request(path, {
      method,
      headers: {
        Origin: publicUrl,
        "User-Agent": "Test browser",
        "X-Real-IP": this.network,
        Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const cookie of answer.headers.getSetCookie()) {
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
      if (/max-age=0/i.test(cookie)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const text = await answer.text();
    return { status: answer.status, headers: answer.headers, body: text ? JSON.parse(text) : null };
  }

  askCode(email: string) {
    return this.send("POST", "/api/v1/sign-in/code", { email, locale: "id" });
  }

  /** The code in the newest email to this address. The email leaves after the answer. */
  async codeFor(email: string): Promise<string> {
    for (let i = 0; i < 100; i++) {
      const mail = this.#mails.findLast(({ to }) => to === email);
      if (mail) {
        this.#mails.splice(this.#mails.indexOf(mail), 1);
        return /\d{6}/.exec(mail.text)![0];
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("No email came");
  }

  async signIn(email: string) {
    await this.askCode(email);
    const answer = await this.send("POST", "/api/v1/sign-in", { code: await this.codeFor(email) });
    if (answer.status !== 204) throw new Error(`Signing in gave ${answer.status}`);
    return this;
  }
}
