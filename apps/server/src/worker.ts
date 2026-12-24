import { signOfLife } from "./alarm.ts";
import { migrate } from "./db/migrate.ts";
import { openPool } from "./db/pool.ts";
import { log } from "./log.ts";
import { start } from "./process.ts";
import { messagesLeft } from "./reminders.ts";
import { repeat } from "./repeat.ts";
import { readSettings } from "./settings.ts";
import { tidy } from "./tidy.ts";

await start("worker", async () => {
  const settings = readSettings("worker", process.env);
  const added = await migrate(settings.DATABASE_ADMIN_URL, {
    app_web: settings.DATABASE_WEB_URL,
    app_ai: settings.DATABASE_AI_URL,
    app_auth: settings.DATABASE_AUTH_URL,
    app_worker: settings.DATABASE_WORKER_URL,
    app_backup: settings.DATABASE_BACKUP_URL,
  });
  log("worker started", {
    version: settings.APP_VERSION,
    env: settings.APP_ENV,
    migrations: added.length,
  });

  const pool = openPool(settings.DATABASE_WORKER_URL, "worker");
  const signEvery = settings.SIGN_EVERY_SECONDS * 1000;
  let lastSign = -Infinity;
  const stop = repeat("reminders", Math.min(30_000, signEvery), async () => {
    if (performance.now() - lastSign < signEvery) return;
    if (await messagesLeft(pool)) {
      await signOfLife(settings, "reminders");
      lastSign = performance.now();
    } else {
      log("messages are late");
    }
  });
  const stopTidying = repeat("tidy", 60 * 60 * 1000, () => tidy(pool));
  return async () => {
    await Promise.all([stop(), stopTidying()]);
    await pool.end();
  };
});
