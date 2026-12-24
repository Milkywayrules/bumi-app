import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { log } from "../log.ts";
import type { Settings } from "../settings.ts";
import { copyDatabase } from "./copy.ts";
import { restoreWorks } from "./restore.ts";
import { unseal } from "./seal.ts";
import { type Kind, keyOf, nameOf, type Storage } from "./storage.ts";

const hour = 60 * 60_000;
const week = 7 * 24 * hour;

/**
 * Makes a copy when the newest is an hour old, and tests one when the last good test is a week old.
 * The bucket itself says what is there, so a restart forgets nothing.
 * The answer says whether everything is as it should be.
 */
export async function backupRound(
  settings: Settings<"ops">,
  storage: Storage,
  now = new Date(),
): Promise<boolean> {
  const younger = async (kind: Kind, age: number) => {
    const since = new Date(now.getTime() - age);
    return (await storage.newest(kind, since)) !== undefined;
  };
  if (await younger("hourly", hour)) return younger("weekly", week + 3 * hour);

  const folder = await mkdtemp(join(tmpdir(), "backup-"));
  const [sealed, back, dump] = [join(folder, "sealed"), join(folder, "back"), join(folder, "dump")];
  try {
    const key = Buffer.from(settings.BACKUP_KEY, "hex");
    const copied = await copyDatabase(settings.DATABASE_BACKUP_URL, sealed, key, nameOf(now));
    await storage.put(keyOf("hourly", now), sealed);
    log("backup stored", { tables: copied.counts.length });
    if (await younger("weekly", week)) return true;

    // Downloaded again, because the test is about what the storage holds.
    await storage.get(keyOf("hourly", now), back);
    await unseal(back, dump, key, nameOf(now));
    if (!(await restoreWorks(dump, copied))) {
      log("the restored backup has other rows");
      return false;
    }
    await storage.put(keyOf("weekly", now), back);
    log("backup restored in a test");
    return true;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
