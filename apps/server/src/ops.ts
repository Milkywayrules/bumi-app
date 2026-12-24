import { signOfLife } from "./alarm.ts";
import { copyJournal } from "./backup/journal.ts";
import { startBackups } from "./backup/round.ts";
import { openStorage } from "./backup/storage.ts";
import { log } from "./log.ts";
import { start } from "./process.ts";
import { repeat } from "./repeat.ts";
import { readSettings } from "./settings.ts";

await start("ops", async () => {
  const settings = readSettings("ops", process.env);
  const storage = openStorage(settings);
  log("ops started", { version: settings.APP_VERSION, env: settings.APP_ENV });
  const makeBackup = startBackups(settings, storage);
  let journalWorks = true;
  const stops = [
    // Often, because nothing is erased before this, and after a loss the last minutes would be missing.
    repeat("journal", Math.min(60_000, settings.SIGN_EVERY_SECONDS * 1000), async () => {
      journalWorks = false;
      await copyJournal(settings, storage);
      journalWorks = true;
    }),
    repeat("backup", settings.SIGN_EVERY_SECONDS * 1000, async () => {
      if ((await makeBackup()) && journalWorks) await signOfLife(settings, "backup");
    }),
  ];
  return async () => void (await Promise.all(stops.map((stop) => stop())));
});
