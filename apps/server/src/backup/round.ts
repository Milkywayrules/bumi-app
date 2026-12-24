import { createReadStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { errorKind, log } from "../log.ts";
import type { Settings } from "../settings.ts";
import { copyDatabase } from "./copy.ts";
import { restoreWorks } from "./restore.ts";
import { seal, unseal } from "./seal.ts";
import { type Kind, keyOf, type Storage } from "./storage.ts";

const hour = 60 * 60_000;
const week = 7 * 24 * hour;
// The weekly test waits for the next hourly copy, and may fail once or twice.
const goodFor = { hourly: hour, weekly: week + 3 * hour };
const biggest = 2 * 1024 ** 3; // far more than our database, and little enough for the disk of the server

/**
 * Makes a copy when the newest is an hour old, and tests one when the last good test is a week old.
 * The answer of a round says whether everything is as it should be.
 */
export function startBackups(settings: Settings<"ops">, storage: Storage, work = join(tmpdir(), "backups")) {
  const key = Buffer.from(settings.BACKUP_KEY, "hex");
  const [sealed, dump] = [join(work, "sealed"), join(work, "dump")];
  const last = new Map<Kind, number>();

  /**
   * Only after a start we ask the storage what is there, and we believe a copy only when our key opens it.
   * Otherwise anybody with the key of the storage could keep us from making copies.
   */
  async function newest(kind: Kind, now: Date): Promise<number> {
    if (!last.has(kind)) {
      const time = await storage.newest(kind, new Date(now.getTime() - goodFor.weekly), now);
      last.set(kind, time && (await opens(kind, time)) ? time.getTime() : 0);
    }
    return last.get(kind)!;
  }

  async function opens(kind: Kind, time: Date): Promise<boolean> {
    try {
      await storage.get(keyOf(kind, time), sealed, biggest);
      await unseal(sealed, dump, key, keyOf(kind, time));
      return true;
    } catch (error) {
      log("a backup does not open", { kind, ...errorKind(error) });
      return false;
    }
  }

  async function round(now: Date): Promise<boolean> {
    const younger = async (kind: Kind, than: number) => {
      const age = now.getTime() - (await newest(kind, now));
      return age >= 0 && age < than; // below zero, the clock was wrong when we made it
    };
    if (await younger("hourly", goodFor.hourly)) return younger("weekly", goodFor.weekly);

    const copied = await copyDatabase(settings.DATABASE_BACKUP_URL, sealed, key, keyOf("hourly", now));
    await storage.put(keyOf("hourly", now), sealed);
    last.set("hourly", now.getTime());
    log("backup stored", { tables: copied.counts.length });
    if (await younger("weekly", week)) return true;

    // Downloaded again, because the test is about what the storage holds.
    if (!(await opens("hourly", now))) return false;
    if (!(await restoreWorks(dump, copied, join(work, "restore")))) {
      log("the restored backup has other rows");
      return false;
    }
    // Sealed again under its new name, so that nobody can pass off an untested copy as a tested one.
    await seal(createReadStream(dump), sealed, key, keyOf("weekly", now));
    await storage.put(keyOf("weekly", now), sealed);
    last.set("weekly", now.getTime());
    log("backup restored in a test");
    return true;
  }

  return async (now = new Date()): Promise<boolean> => {
    // Also what a round left that was killed, because it can be a readable copy.
    await rm(work, { recursive: true, force: true });
    await mkdir(work, { recursive: true, mode: 0o700 });
    try {
      return await round(now);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  };
}
