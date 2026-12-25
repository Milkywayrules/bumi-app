import { openBackground } from "../src/background.ts";
import { openPool } from "../src/db/pool.ts";
import type { LoginUrls } from "../src/db/roles.ts";
import { inMemory } from "../src/files/storage.ts";
import { createApp, type Needs } from "../src/http/app.ts";
import type { Mail } from "../src/mail.ts";
import type { Bot, Button } from "../src/telegram/bot.ts";
import { openLibrary, storedKey } from "../src/sign-in/library.ts";
import { sealWith } from "../src/sign-in/seal.ts";

const secret = "only for tests, only for tests, only for tests";

/** Telegram without Telegram: it keeps what the bot says. */
export function standInBot() {
  type Call = {
    method: string;
    body: { chat_id?: string; text?: string; reply_markup?: { inline_keyboard: Button[][] } };
  };
  const calls: Call[] = [];
  const bot: Bot = {
    secret: "a secret that only Telegram knows",
    name: async () => "stand_in_bot",
    call: async (method, body) => {
      calls.push({ method, body });
      return { message_id: 1000 + calls.length };
    },
  };
  return { bot, calls };
}

/** The whole app on a ready database, with the emails it would send. */
export function buildApp(urls: LoginUrls, publicUrl: string, changed: Partial<Needs> = {}) {
  const web = openPool(urls.app_web, "test web");
  const ai = openPool(urls.app_ai, "test ai");
  const auth = openPool(urls.app_auth, "test auth");
  const mails: Mail[] = [];
  const files = inMemory();
  const { inBackground, finished } = openBackground();
  const seal = sealWith(secret);
  const app = createApp({
    version: "1.2.3",
    isReady: async () => true,
    publicUrl,
    web,
    ai,
    auth,
    storedKey: storedKey(secret),
    getDescription: async () => Response.error(),
    library: openLibrary(auth, { publicUrl, secret }),
    seal,
    sendMail: async (mail) => void mails.push(mail),
    mailPerDay: 1000,
    files,
    bot: null,
    inBackground,
    mayJoin: () => true,
    secure: publicUrl.startsWith("https:"),
    ipHeader: "x-real-ip",
    ...changed,
  });
  const close = async () => void (await Promise.all([web.end(), ai.end(), auth.end()]));
  return { app, seal, files, mails, finished, web, auth, close };
}
