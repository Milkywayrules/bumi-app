import { openBackground } from "../src/background.ts";
import { openPool } from "../src/db/pool.ts";
import type { LoginUrls } from "../src/db/roles.ts";
import { inMemory } from "../src/files/storage.ts";
import { createApp, type Needs } from "../src/http/app.ts";
import type { Mail } from "../src/mail.ts";
import { openLibrary } from "../src/sign-in/library.ts";
import { sealWith } from "../src/sign-in/seal.ts";

const secret = "only for tests, only for tests, only for tests";

/** The whole app on a ready database, with the emails it would send. */
export function buildApp(urls: LoginUrls, publicUrl: string, changed: Partial<Needs> = {}) {
  const web = openPool(urls.app_web, "test web");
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
    auth,
    library: openLibrary(auth, { publicUrl, secret }),
    seal,
    sendMail: async (mail) => void mails.push(mail),
    mailPerDay: 1000,
    files,
    inBackground,
    mayJoin: () => true,
    secure: publicUrl.startsWith("https:"),
    ipHeader: "x-real-ip",
    ...changed,
  });
  const close = async () => void (await Promise.all([web.end(), auth.end()]));
  return { app, seal, files, mails, finished, web, auth, close };
}
