import { afterAll } from "vitest";
import { openBackground } from "../src/background.ts";
import { openPool } from "../src/db/pool.ts";
import { inMemory } from "../src/files/storage.ts";
import { createApp, type Needs } from "../src/http/app.ts";
import type { Mail } from "../src/mail.ts";
import { openLibrary } from "../src/sign-in/library.ts";
import { sealWith } from "../src/sign-in/seal.ts";
import { newDatabase } from "./database.ts";

export const publicUrl = "https://example.com";
const secret = "only for tests, only for tests, only for tests";

/** The whole app on a real database, with the emails it would send. */
export async function newApp(changed: Partial<Needs> = {}) {
  const { adminUrl, urls } = await newDatabase();
  const web = openPool(urls.app_web, "test web");
  const auth = openPool(urls.app_auth, "test auth");
  afterAll(() => Promise.all([web.end(), auth.end()]));
  const mails: Mail[] = [];
  const files = inMemory();
  const { inBackground, finished } = openBackground();
  const seal = sealWith(secret);
  const app = createApp({
    version: "1.2.3",
    isReady: async () => true,
    publicUrl,
    web,
    auth,
    library: openLibrary(auth, { publicUrl, secret }),
    seal,
    sendMail: async (mail) => void mails.push(mail),
    mailPerDay: 1000,
    files,
    inBackground,
    mayJoin: () => true,
    secure: true,
    ipHeader: "x-real-ip",
    ...changed,
  });
  return {
    app,
    seal,
    files,
    mails,
    finished,
    web,
    auth,
    urls,
    adminUrl,
    newBrowser: () => new Browser(app, mails),
  };
}

/** Keeps cookies as a browser does. */
export class Browser {
  cookies = new Map<string, string>();
  network = `10.0.0.${Math.floor(Math.random() * 250)}`;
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
