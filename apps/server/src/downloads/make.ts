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
  key: string;
  attempts: number;
  homeName: string | null;
  createdAt: Date;
  locale: Locale;
  timeZone: string;
};
const mediaType = "application/zip";
const mostTries = 24; // almost five days, because somebody who left cannot ask again
// Enough for twenty busy years. Putting the page together needs up to 17 times as much memory.
const mostBytes = 20 * 1024 * 1024;

/** Makes the copies that people download, one after the other, and removes them after their 30 days. */
export function openDownloads(pool: Pool, storage: FileStorage) {
  async function make(stopped?: AbortSignal): Promise<void> {
    for (;;) {
      if (stopped?.aborted) return;
      const asked = await take(pool);
      if (!asked) return;
      try {
        await makeOne(pool, storage, asked);
      } catch (error) {
        log("a download could not be made", { attempts: asked.attempts, ...errorKind(error) });
        await pool.query(
          `update app.export set status = case when attempts >= $2 then 'failed' else status end,
             try_at = now() + interval '1 minute' * least(2 * power(4, attempts - 1), 360)
           where id = $1 and status = 'waiting'`,
          [asked.id, mostTries],
        );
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

/**
 * Takes the next one for as long as an upload can last. The key is written down before there is a file, so a
 * file never stays behind without a row. One that is nearly over is left to `clear`.
 */
async function take(pool: Pool): Promise<Asked | undefined> {
  const { rows } = await pool.query<Asked>(`
    update app.export e set attempts = attempts + 1, try_at = now() + interval '20 minutes',
      storage_key = coalesce(storage_key, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
    from app.person_setting s
    where s.person_id = e.person_id and e.id = (
      select w.id from app.export w join app.person_setting p on p.person_id = w.person_id
      where w.status = 'waiting' and w.try_at <= now() and w.expires_at > now() + interval '1 hour'
        and p.erase_requested_at is null
      order by w.try_at limit 1 for update of w skip locked)
    returning e.id, e.storage_key as key, e.attempts, e.home_name as "homeName", e.created_at as "createdAt",
      s.locale, s.time_zone as "timeZone"
  `);
  return rows[0];
}

async function makeOne(pool: Pool, storage: FileStorage, asked: Asked): Promise<void> {
  const { id, key, attempts } = asked;
  // It stopped the worker each time, so nobody was left to say that it failed.
  const snapshot = attempts > mostTries ? "too much" : await freeze(pool, asked);
  if (snapshot === "gone") return;
  if (snapshot === "too much") {
    log("a home is too large for one file");
    await pool.query("update app.export set status = 'failed', snapshot = null where id = $1", [id]);
    return;
  }
  const bytes = await send(pool, storage, snapshot, asked);
  // A newer copy of the same home takes the place of the ones before.
  const { rowCount } = await pool.query(
    `with done as (
       update app.export set status = 'ready', bytes = $2, snapshot = null where id = $1 and status = 'waiting'
       returning person_id, household_id
     ), older as (
       update app.export e set expires_at = now() from done
       where e.person_id = done.person_id and e.household_id = done.household_id and e.id < $1
     )
     select from done`,
    [id, bytes],
  );
  if (rowCount !== 0) return;
  // Its row went away meanwhile, and nobody else knows this file.
  const { rows: still } = await pool.query("select from app.export where id = $1", [id]);
  if (still.length === 0) await storage.remove(key);
}

/**
 * What the home holds now. When somebody leaves, the database froze it at that moment. A copy that was only asked
 * for is dropped when the person is gone by now, because leaving made one of its own.
 */
async function freeze(pool: Pool, { id }: Asked): Promise<Snapshot | "gone" | "too much"> {
  const { rows: lives } = await pool.query(
    `update app.export e set snapshot = coalesce(e.snapshot, app.household_snapshot(e.household_id))
     where e.id = $1 and (e.snapshot is not null or exists (select from app.membership m
       where m.household_id = e.household_id and m.person_id = e.person_id and m.approved_at is not null and m.left_at is null))
     returning 1`,
    [id],
  );
  if (lives.length === 0) {
    await pool.query("delete from app.export where id = $1 and snapshot is null", [id]);
    return "gone";
  }
  // The database measures it, because reading it is what needs the memory. A sign such as & takes 5 in the page.
  const { rows } = await pool.query<{ snapshot: Snapshot | null }>(
    `select case when octet_length(t) + 4 * (length(t) - length(translate(t, '&<>"''', ''))) <= $2 and not snapshot ? 'too_large' then snapshot end as snapshot
     from (select snapshot, snapshot::text as t from app.export where id = $1) e`,
    [id, mostBytes],
  );
  return rows[0]?.snapshot ?? "too much";
}

/** Sends the file to the storage while it is made. A proof that is gone by now is named in the page instead. */
async function send(
  pool: Pool,
  storage: FileStorage,
  snapshot: Snapshot,
  { key, homeName, createdAt, locale, timeZone }: Asked,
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
    let isGone = false;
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
              if (error instanceof StorageError && error.code === "404") isGone = true;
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
      if (!isGone) throw error;
      // After a restore many can be gone. The page has to name them, and it is the first part, so all of this
      // starts again once, without them.
      const before = keys.size;
      for (const [id, theirs] of keys) if (!(await storage.has(theirs))) keys.delete(id);
      if (keys.size === before) throw error;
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
  // Two names that look the same are one file on some computers.
  const taken = new Set<string>();
  const counts = new Map<string, number>();
  const paths = new Map<string, string>();
  for (const { id, thing_id: thing, entry_id: from, media_type: type } of files ?? []) {
    if (!keys.has(id)) continue;
    const entry = from ? entryOf.get(from) : undefined;
    const name = thingName.get(thing ?? entry?.thing_id ?? "") ?? "";
    // Never the name of a thing alone, because Windows keeps names such as "CON" for itself.
    const plain = [entry?.happened_on ?? folder, name.replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim()]
      .join(" ")
      .slice(0, 60)
      .trim()
      .toWellFormed()
      .normalize("NFC");
    const ending = endings[type] ?? "";
    let count = counts.get(plain + ending) ?? 1;
    let path = "";
    do path = `${folder}/${plain}${count > 1 ? ` ${count}` : ""}${ending}`;
    while (count++ && taken.has(path.toLowerCase()));
    counts.set(plain + ending, count);
    taken.add(path.toLowerCase());
    paths.set(id, path);
  }
  return paths;
}
