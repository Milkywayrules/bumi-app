import type { Day, Locale } from "@app/contract";
import { loadMessages } from "@app/messages";
import type { Pool } from "pg";
import { StorageError } from "../bucket.ts";
import type { FileStorage } from "../files/storage.ts";
import { errorKind, log } from "../log.ts";
import { dayIn } from "../time.ts";
import { pageOf, type Snapshot } from "./page.ts";
import { type Part, zip } from "./zip.ts";

type Asked = {
  id: string;
  homeName: string | null;
  personId: string;
  householdId: string;
  createdAt: Date;
  locale: Locale;
  timeZone: string;
};
const mediaType = "application/zip";
const hour = 60 * 60_000;

/** Makes the copies that people download, one after the other, and removes them after their 30 days. */
export function openDownloads(pool: Pool, storage: FileStorage) {
  // One that fails comes again in an hour, and does not hold up the others.
  const failed = new Map<string, number>();

  async function make(stopped?: AbortSignal): Promise<void> {
    const { rows } = await pool.query<Asked>(`
      select e.id, e.home_name as "homeName", e.person_id as "personId", e.household_id as "householdId",
        e.created_at as "createdAt", s.locale, s.time_zone as "timeZone"
      from app.export e join app.person_setting s on s.person_id = e.person_id
      where e.status = 'waiting' and e.expires_at > now() and s.erase_requested_at is null
      order by e.id limit 100
    `);
    for (const asked of rows) {
      if (stopped?.aborted) return;
      if (performance.now() < (failed.get(asked.id) ?? -Infinity)) continue;
      try {
        await makeOne(pool, storage, asked);
        failed.delete(asked.id);
      } catch (error) {
        failed.set(asked.id, performance.now() + hour);
        log("a download could not be made", errorKind(error));
      }
    }
  }

  async function clear(stopped?: AbortSignal): Promise<void> {
    const { rows } = await pool.query<{ id: string; key: string | null }>(
      `select id, storage_key as key from app.export where expires_at < now() limit 1000`,
    );
    for (const { id, key } of rows) {
      if (stopped?.aborted) return;
      try {
        // The file goes before its row, so that we never forget where one is.
        if (key) await storage.remove(key);
        await pool.query("delete from app.export where id = $1", [id]);
      } catch (error) {
        log("an old download stays", errorKind(error));
      }
    }
  }
  return { make, clear };
}

async function makeOne(pool: Pool, storage: FileStorage, asked: Asked): Promise<void> {
  const { id, personId, householdId } = asked;
  const snapshot = await freeze(pool, asked);
  if (!snapshot) return;
  // The key is known before the file is, so a file without a row cannot stay behind.
  const { rows } = await pool.query<{ key: string }>(
    `update app.export set storage_key = coalesce(storage_key, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
     where id = $1 returning storage_key as key`,
    [id],
  );
  const key = rows[0]!.key;
  const bytes = await send(pool, storage, key, snapshot, asked);
  await pool.query(
    "update app.export set status = 'ready', bytes = $2, snapshot = null where id = $1 and status = 'waiting'",
    [id, bytes],
  );
  // A newer copy of the same home takes the place of the ones before.
  await pool.query(
    "update app.export set expires_at = now() where person_id = $1 and household_id = $2 and id < $3 and status = 'ready'",
    [personId, householdId, id],
  );
}

/**
 * What the home holds now. When somebody leaves, the database froze it at that moment. A copy that was only asked
 * for is dropped when the person is gone by now, because leaving made one of its own.
 */
async function freeze(pool: Pool, { id }: Asked): Promise<Snapshot | null> {
  await pool.query(
    `update app.export e set snapshot = app.household_snapshot(e.household_id) where e.id = $1 and e.snapshot is null
       and exists (select from app.membership m where m.household_id = e.household_id and m.person_id = e.person_id
         and m.approved_at is not null and m.left_at is null)`,
    [id],
  );
  const { rows } = await pool.query<{ snapshot: Snapshot | null }>(
    "select snapshot from app.export where id = $1",
    [id],
  );
  if (rows[0]?.snapshot) return rows[0].snapshot;
  await pool.query("delete from app.export where id = $1 and snapshot is null", [id]);
  return null;
}

/** Sends the file to the storage while it is made. A proof that is gone by now is named in the page instead. */
async function send(
  pool: Pool,
  storage: FileStorage,
  key: string,
  snapshot: Snapshot,
  { homeName, createdAt, locale, timeZone }: Asked,
): Promise<number> {
  const files = snapshot.files ?? [];
  const { rows } = await pool.query<{ id: string; key: string }>(
    "select id, storage_key as key from app.file where id = any ($1)",
    [files.map(({ id }) => id)],
  );
  const keys = new Map(rows.map((row) => [row.id, row.key]));
  const day: Day = dayIn(timeZone, createdAt);
  const { folder } = (await loadMessages[locale]()).copy;
  for (;;) {
    const proofs = pathsOf(snapshot, keys, folder);
    const page = Buffer.from(await pageOf(snapshot, { locale, day, home: homeName, proofs }));
    const data = Buffer.from(
      JSON.stringify(
        { ...snapshot, files: files.map((file) => ({ ...file, path: proofs.get(file.id) ?? null })) },
        null,
        2,
      ),
    );
    let gone: string | undefined;
    const parts: Part[] = [
      { name: "index.html", bytes: page.length, open: () => Promise.resolve(page) },
      { name: "data.json", bytes: data.length, open: () => Promise.resolve(data) },
      ...files
        .filter(({ id }) => proofs.has(id))
        .map(({ id, bytes }) => ({
          name: proofs.get(id)!,
          bytes,
          open: async () => {
            try {
              return await new Response(await storage.get(keys.get(id)!)).bytes();
            } catch (error) {
              if (error instanceof StorageError && error.code === "404") gone = id;
              throw error;
            }
          },
        })),
    ];
    const { bytes, stream } = zip(parts, createdAt);
    try {
      await storage.putStream(key, stream, bytes, mediaType);
      return bytes;
    } catch (error) {
      if (!gone) throw error;
      // The page has to say it, and the page is the first part, so it starts again without this one.
      keys.delete(gone);
    }
  }
}

const endings: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};

/** A name that every computer takes, and that says what it is a proof of. */
function pathsOf(
  { things, entries, files }: Snapshot,
  keys: Map<string, string>,
  folder: string,
): Map<string, string> {
  const thingName = new Map((things ?? []).map(({ id, name }) => [id, name]));
  const entryOf = new Map((entries ?? []).map((entry) => [entry.id, entry]));
  const taken = new Set<string>();
  const paths = new Map<string, string>();
  for (const { id, thing_id: thing, entry_id: from, media_type: type } of files ?? []) {
    if (!keys.has(id)) continue;
    const entry = from ? entryOf.get(from) : undefined;
    const name = thingName.get(thing ?? entry?.thing_id ?? "") ?? "";
    const plain = [entry?.happened_on, name.replaceAll(/[^\p{L}\p{N}]+/gu, " ").trim()]
      .filter(Boolean)
      .join(" ")
      .slice(0, 60)
      .toWellFormed();
    let path: string;
    let count = 1;
    do path = `${folder}/${plain || folder}${count++ > 1 ? ` ${count - 1}` : ""}${endings[type] ?? ""}`;
    while (taken.has(path.toLowerCase()));
    taken.add(path.toLowerCase());
    paths.set(id, path);
  }
  return paths;
}
