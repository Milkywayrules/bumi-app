import { signOfLife } from "./alarm.ts";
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
  return repeat("backup", settings.SIGN_EVERY_SECONDS * 1000, async () => {
    if (await makeBackup()) await signOfLife(settings, "backup");
  });
});
