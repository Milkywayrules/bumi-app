// Brings a backup back for a real restore: node src/fetch-backup.ts <newest | hourly/… | weekly/…> <file>
// Beside it comes <file>.sql, which repeats what happened since then. deploy/README.md has the steps around it.
import { rm } from "node:fs/promises";
import { writeRepeat } from "./backup/journal.ts";
import { keyOf, openStorage, timeOf } from "./backup/storage.ts";
import { unseal } from "./backup/seal.ts";
import { log } from "./log.ts";
import { start, StartError } from "./process.ts";
import { readSettings } from "./settings.ts";

await start("fetch-backup", async () => {
  const settings = readSettings("ops", process.env);
  const storage = openStorage(settings);
  const [wanted = "", file] = process.argv.slice(2);
  const eightDays = new Date(Date.now() - 8 * 24 * 60 * 60_000);
  const time = wanted === "newest" ? await storage.newest("hourly", eightDays) : timeOf(wanted);
  if (!time || !file) throw new StartError("Say which backup and into which file, or there is no backup");
  const key = wanted === "newest" ? keyOf("hourly", time) : wanted;
  const sealed = `${file}.sealed`;
  try {
    await storage.get(key, sealed, Number.POSITIVE_INFINITY);
    await unseal(sealed, file, Buffer.from(settings.BACKUP_KEY, "hex"), key);
  } finally {
    await rm(sealed, { force: true });
  }
  const repeated = await writeRepeat(settings, storage, time, `${file}.sql`);
  log("backup fetched", { key, ...repeated });
  return async () => {};
});
