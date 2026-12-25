import { serve } from "@hono/node-server";
import { signOfLife } from "./alarm.ts";
import { openBackground } from "./background.ts";
import { openPool } from "./db/pool.ts";
import { openFiles } from "./files/storage.ts";
import { createApp } from "./http/app.ts";
import { log } from "./log.ts";
import { openMail } from "./mail.ts";
import { readyCheck } from "./ready.ts";
import { start } from "./process.ts";
import { repeat } from "./repeat.ts";
import { readSettings } from "./settings.ts";
import { fromPublicAddress } from "./sign-in/ai-app.ts";
import { openLibrary, storedKey } from "./sign-in/library.ts";
import { sealWith } from "./sign-in/seal.ts";
import { siteOpens } from "./site.ts";
import { listen, openBot } from "./telegram/bot.ts";

await start("server", async () => {
  const settings = readSettings("server", process.env);
  const web = openPool(settings.DATABASE_WEB_URL, "web");
  const ai = openPool(settings.DATABASE_AI_URL, "ai");
  const auth = openPool(settings.DATABASE_AUTH_URL, "auth");
  const { PUBLIC_URL: publicUrl, AUTH_SECRET: secret, SIGN_UP_EMAILS: mayJoin = ["*"] } = settings;
  const { inBackground, finished } = openBackground();
  const bot = openBot(settings);
  const app = createApp({
    version: settings.APP_VERSION,
    isReady: readyCheck(web),
    publicUrl,
    web,
    ai,
    auth,
    storedKey: storedKey(secret),
    getDescription: fromPublicAddress,
    library: openLibrary(auth, { publicUrl, secret }),
    seal: sealWith(secret),
    sendMail: openMail(settings),
    bot,
    files: openFiles(settings),
    mailPerDay: settings.MAIL_PER_DAY,
    inBackground,
    mayJoin: (email) => mayJoin[0] === "*" || mayJoin.includes(email),
    secure: publicUrl.startsWith("https:"),
    ipHeader: settings.TRUSTED_IP_HEADER,
  });
  const server = serve({ fetch: app.fetch, port: settings.PORT }, () =>
    log("server started", { version: settings.APP_VERSION, env: settings.APP_ENV }),
  );
  const stopWatching = repeat("site", settings.SIGN_EVERY_SECONDS * 1000, async () => {
    if (await siteOpens(settings.PUBLIC_URL)) await signOfLife(settings, "site");
  });
  // Telegram only comes to an address that everybody can reach.
  const stopListening =
    bot && publicUrl.startsWith("https:")
      ? repeat("telegram", 60 * 60 * 1000, () => listen(bot, publicUrl))
      : null;
  return async () => {
    // Not waiting for the site check, because the server is killed after a few seconds.
    void stopWatching();
    void stopListening?.();
    await new Promise((resolve) => server.close(resolve));
    await finished();
    await Promise.all([web.end(), ai.end(), auth.end()]);
  };
});
