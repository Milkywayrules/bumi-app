import type { Pool } from "pg";
import { errorKind, log } from "../log.ts";
import type { FileStorage } from "./storage.ts";

/** How long the bytes of a file may follow after it was announced. Until then it takes room. */
export const uploadHours = 1;

/**
 * Clears away files that never arrived whole. A day later nothing can still be on its way. The stored
 * file goes first, so that we never forget where one is.
 */
export async function forgetUploads(pool: Pool, storage: FileStorage, stopped?: AbortSignal): Promise<void> {
  const { rows } = await pool.query<{ id: string; storage_key: string }>(
    "select id, storage_key from app.file where status = 'waiting' and created_at < now() - interval '1 day' limit 1000",
  );
  for (const { id, storage_key: key } of rows) {
    if (stopped?.aborted) return;
    try {
      await storage.remove(key);
      await pool.query("delete from app.file where id = $1 and status = 'waiting'", [id]);
    } catch (error) {
      // The others do not wait for this one. It comes again in an hour.
      log("an old upload stays", errorKind(error));
    }
  }
}
