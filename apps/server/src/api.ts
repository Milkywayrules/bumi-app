import { serve } from "@hono/node-server";
import { signOfLife } from "./alarm.ts";
import { openPool } from "./db/pool.ts";
import { createApp } from "./http/app.ts";
import { log } from "./log.ts";
import { readyCheck } from "./ready.ts";
import { start } from "./process.ts";
import { repeat } from "./repeat.ts";
import { readSettings } from "./settings.ts";
import { siteOpens } from "./site.ts";

await start("server", async () => {
  const settings = readSettings("server", process.env);
  const web = openPool(settings.DATABASE_WEB_URL, "web");
  const app = createApp({ version: settings.APP_VERSION, isReady: readyCheck(web) });
  const server = serve({ fetch: app.fetch, port: settings.PORT }, () =>
    log("server started", { version: settings.APP_VERSION, env: settings.APP_ENV }),
  );
  const stopWatching = repeat("site", settings.SIGN_EVERY_SECONDS * 1000, async () => {
    if (await siteOpens(settings.PUBLIC_URL)) await signOfLife(settings, "site");
  });
  return async () => {
    // Not waiting for the site check, because the server is killed after a few seconds.
    void stopWatching();
    await new Promise((resolve) => server.close(resolve));
    await web.end();
  };
});
