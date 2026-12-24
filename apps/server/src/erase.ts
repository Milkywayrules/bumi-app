import type { Pool } from "pg";
import type { FileStorage } from "./files/storage.ts";
import { errorKind, log } from "./log.ts";

/** What can be in the bin, and the files that go with it. */
const filesOf = {
  file: "f.id = $1",
  entry: "f.entry_id = $1",
  schedule: "false and f.id = $1",
  thing: "f.thing_id = $1 or f.entry_id in (select id from app.entry where thing_id = $1)",
};
type Type = keyof typeof filesOf;
const types = Object.keys(filesOf) as Type[];

/** Thrown away 30 days ago, or erased by an owner, which is `-infinity`. */
const isOver = "deleted_at < now() - interval '30 days'";

/**
 * Erases what nobody can bring back any more, with its files and its history. First the journal says so, and
 * only when the backups hold that line, it happens. Otherwise a restored backup would bring it back.
 */
export async function emptyBins(pool: Pool, storage: FileStorage, stopped?: AbortSignal): Promise<void> {
  for (const type of types) {
    await pool.query(`
      insert into app.journal (kind, object)
      select 'erase', jsonb_build_object('type', '${type}', 'id', t.id) from app.${type} t
      where ${isOver} and not exists (select from app.journal j
        where j.kind = 'erase' and j.object = jsonb_build_object('type', '${type}', 'id', t.id))
    `);
  }
  for (const type of types) {
    // A file that is still on its way could arrive after we removed it. It is over within a day.
    const { rows } = await pool.query<{ id: string }>(`
      select t.id from app.${type} t
      join app.journal j on j.kind = 'erase' and j.object = jsonb_build_object('type', '${type}', 'id', t.id)
      where ${isOver} and j.copied_at is not null
        and not exists (select from app.file f where status = 'waiting' and (${filesOf[type].replaceAll("$1", "t.id")}))
      limit 1000
    `);
    for (const { id } of rows) {
      if (stopped?.aborted) return;
      try {
        await erase(pool, storage, type, id);
      } catch (error) {
        // The others do not wait for this one. It comes again in an hour.
        log("something in the bin stays", { type, ...errorKind(error) });
      }
    }
  }
}

/** The stored file goes before its row, so that we never forget where one is. */
async function erase(pool: Pool, storage: FileStorage, type: Type, id: string): Promise<void> {
  const { rows } = await pool.query<{ id: string; storage_key: string }>(
    `select f.id, f.storage_key from app.file f where ${filesOf[type]}`,
    [id],
  );
  for (const file of rows) {
    await storage.remove(file.storage_key);
    await pool.query("delete from app.file where id = $1", [file.id]);
  }
  await pool.query(`delete from app.${type} where id = $1 and ${isOver}`, [id]);
}
