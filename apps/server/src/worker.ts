import { signOfLife } from "./alarm.ts";
import { migrate } from "./db/migrate.ts";
import { openPool } from "./db/pool.ts";
import { openDownloads } from "./downloads/make.ts";
import { emptyBins, eraseAccounts, eraseHomes } from "./erase.ts";
import { openFiles } from "./files/storage.ts";
import { forgetUploads } from "./files/uploads.ts";
import { log } from "./log.ts";
import { openMail } from "./mail.ts";
import { enoughEmailLeft } from "./mail-of-today.ts";
import { start } from "./process.ts";
import { openPush } from "./push/service.ts";
import { planEverySchedule } from "./reminders/dates.ts";
import { messagesLeft } from "./reminders/late.ts";
import { openSigner } from "./reminders/stop-link.ts";
import { planSummaries, sendSummaries, sendToBrowsers } from "./reminders/summaries.ts";
import { repeat } from "./repeat.ts";
import { readSettings } from "./settings.ts";
import { openBot } from "./telegram/bot.ts";
import { tidy } from "./tidy.ts";

const hour = 60 * 60 * 1000;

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
  const sending = {
    sendMail: openMail(settings),
    bot: openBot(settings),
    sendPush: await openPush(pool, settings.PUBLIC_URL),
    mailPerDay: settings.MAIL_PER_DAY,
    publicUrl: settings.PUBLIC_URL,
    tokenFor: await openSigner(pool),
    now: () => new Date(),
  };
  const files = openFiles(settings);
  const downloads = openDownloads(pool, files);
  const signEvery = settings.SIGN_EVERY_SECONDS * 1000;
  let lastSign = -Infinity;
  let datesWork = true;
  const stops = [
    // Every hour, so that a new day is planned soon in every time zone.
    repeat("dates", hour, async (stopped) => {
      try {
        datesWork = await planEverySchedule(pool, new Date(), stopped);
      } catch (error) {
        // It failed as a whole, and the alarm has to ring for that too.
        datesWork = false;
        throw error;
      }
    }),
    repeat("reminders", Math.min(30_000, signEvery), async (stopped) => {
      const failed = await planSummaries(pool, new Date(), stopped);
      await sendSummaries(pool, sending, stopped);
      if (performance.now() - lastSign < signEvery) return;
      if (datesWork && failed === 0 && (await messagesLeft(pool))) {
        await signOfLife(settings, "reminders");
        lastSign = performance.now();
      } else {
        log("messages are late or dates are missing");
      }
    }),
    repeat("browser messages", 30_000, (stopped) => sendToBrowsers(pool, sending, stopped)),
    repeat("mail", Math.min(hour, signEvery * 12), async () => {
      if (await enoughEmailLeft(pool, settings.MAIL_PER_DAY)) await signOfLife(settings, "mail");
      else log("most emails of today are gone");
    }),
    repeat("downloads", 30_000, downloads.make),
    repeat("old downloads", hour, downloads.clear),
    repeat("tidy", hour, () => tidy(pool)),
    repeat("claims", hour, async () => {
      await pool.query("select app.finish_claims()");
      await pool.query("select app.remind_of_claims()");
    }),
    // Each hour one step further: the private space first, and then the account.
    repeat("closed homes", hour, (stopped) => eraseHomes(pool, files, stopped)),
    repeat("ended accounts", hour, (stopped) => eraseAccounts(pool, files, stopped)),
    repeat("bin", hour, (stopped) => emptyBins(pool, files, stopped)),
    repeat("uploads", hour, (stopped) => forgetUploads(pool, files, stopped)),
  ];
  return async () => {
    await Promise.all(stops.map((stop) => stop()));
    await pool.end();
  };
});
