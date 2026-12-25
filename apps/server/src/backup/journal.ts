import { createWriteStream } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Client } from "pg";
import { z } from "zod";
import { StorageError } from "../bucket.ts";
import { errorKind, log } from "../log.ts";
import type { Settings } from "../settings.ts";
import { seal, unseal } from "./seal.ts";
import type { Storage } from "./storage.ts";

const at = z.iso.datetime();
const row = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("erase"),
    at,
    object: z.object({
      type: z.enum(["thing", "schedule", "entry", "file", "household", "account"]),
      id: z.uuid(),
    }),
  }),
  z.object({ kind: z.literal("leave"), at, object: z.object({ home: z.uuid(), person: z.uuid() }) }),
  z.object({ kind: z.enum(["disconnect", "withdraw"]), at, object: z.object({ id: z.uuid() }) }),
]);
type Row = z.output<typeof row>;

const biggest = 10 * 1024 ** 2;
const atOnce = 1000;

/**
 * Copies what must happen again after a restore to the storage for backups, because a list inside a lost
 * database cannot help. Each part is sealed like a backup, so nobody with only the key of the storage can add to it.
 */
export async function copyJournal(
  settings: Settings<"ops">,
  storage: Storage,
  now = new Date(),
  work = join(tmpdir(), "journal"),
): Promise<void> {
  const db = new Client({ connectionString: settings.DATABASE_BACKUP_URL, application_name: "journal" });
  db.on("error", () => {});
  await db.connect();
  try {
    const { rows } = await db.query<{ id: string }>(
      "select id, kind, object, at from app.journal where copied_at is null order by id limit $1",
      [atOnce],
    );
    if (rows.length === 0) return;
    await mkdir(work, { recursive: true, mode: 0o700 });
    const name = `${journalSince(now)}-${rows[0]!.id}`;
    const sealed = join(work, "sealed");
    const said = JSON.stringify(rows);
    await seal(Readable.from([Buffer.from(said)]), sealed, Buffer.from(settings.BACKUP_KEY, "hex"), name);
    await storage.put(name, sealed);
    await db.query("update app.journal set copied_at = now() where id = any($1)", [rows.map(({ id }) => id)]);
    log("journal stored", { name, rows: rows.length });
  } finally {
    await db.end();
    await rm(work, { recursive: true, force: true });
  }
}

/** The names begin with a time, so they sort by age. */
const journalSince = (time: Date) => `journal/${time.toISOString().replace(/:|\.\d+/g, "")}`;

/**
 * Writes the commands that bring a restored database up to date: what was erased goes again, who left stays
 * away, and everybody signs in again. It is a file for `psql`, so the administrator can read it first.
 */
export async function writeRepeat(
  settings: Settings<"ops">,
  storage: Storage,
  backupOf: Date,
  file: string,
): Promise<{ erased: number; left: number; withdrawn: number; unread: number }> {
  const key = Buffer.from(settings.BACKUP_KEY, "hex");
  const [sealed, open] = [`${file}.sealed`, `${file}.open`];
  // An hour more, in case a clock was wrong. Repeating what the copy knows changes nothing.
  const names = await storage.namesAfter(journalSince(new Date(backupOf.getTime() - 60 * 60_000)));
  const rows: Row[] = [];
  let unread = 0;
  try {
    for (const name of names) {
      try {
        await storage.get(name, sealed, biggest);
      } catch (error) {
        // Nothing of ours is that big. Anything else is a storage that does not answer, so try again later.
        if (!(error instanceof StorageError && error.code === "too big")) throw error;
        unread++;
        log("a part of the journal is too big", { name });
        continue;
      }
      try {
        await unseal(sealed, open, key, name);
        for (const part of JSON.parse(await readFile(open, "utf8")) as unknown[]) {
          // It becomes part of a command, so nothing passes that is not an id.
          const known = row.safeParse(part);
          if (known.success) rows.push(known.data);
          else {
            unread++;
            log("a line of the journal makes no sense", { name });
          }
        }
      } catch (error) {
        // Somebody can have planted it. The others still count.
        unread++;
        log("a part of the journal does not open", { name, ...errorKind(error) });
      }
    }
    await pipeline(Readable.from([repeatWith(rows)]), createWriteStream(file, { mode: 0o600 }));
  } finally {
    await rm(sealed, { force: true });
    await rm(open, { force: true });
  }
  const count = (kind: Row["kind"]) => rows.filter((one) => one.kind === kind).length;
  return { erased: count("erase"), left: count("leave"), withdrawn: count("withdraw"), unread };
}

/** Without triggers, so that repeating sends no news and makes no downloads. */
const repeatWith = (rows: Row[]) => `begin;
set local session_replication_role = replica;
create temporary table said on commit drop as
  select kind, object, at from jsonb_to_recordset('${JSON.stringify(rows)}') as r (kind text, object jsonb, at timestamptz);
${["thing", "schedule", "entry", "file"]
  .map(
    (type) =>
      `update app.${type} t set deleted_at = '-infinity' from said
  where said.kind = 'erase' and said.object ->> 'type' = '${type}' and t.id = (said.object ->> 'id')::uuid;`,
  )
  .join("\n")}
-- Its time was over, so nobody sees it from the first moment, and the worker does the rest.
update app.household h set deleted_at = coalesce(deleted_at, now()), erase_after = '-infinity' from said
  where said.kind = 'erase' and said.object ->> 'type' = 'household' and h.id = (said.object ->> 'id')::uuid;
-- The same for an account and its private space. The worker empties the rest.
update app.person_setting s set erase_requested_at = said.at from said
  where said.kind = 'erase' and said.object ->> 'type' = 'account' and s.person_id = (said.object ->> 'id')::uuid;
update app.household h set deleted_at = coalesce(deleted_at, now()), erase_after = '-infinity' from said
  where said.kind = 'erase' and said.object ->> 'type' = 'account' and h.personal_of = (said.object ->> 'id')::uuid;
-- Somebody can have come back later.
update app.membership m set left_at = said.at, was_home_until = case when approved_at is null then was_home_until else said.at end
  from said where said.kind = 'leave' and household_id = (said.object ->> 'home')::uuid and person_id = (said.object ->> 'person')::uuid
    and joined_at < said.at and left_at is null;
update app.schedule s set assignee_id = null from app.membership m
  where m.household_id = s.household_id and m.person_id = s.assignee_id and m.left_at is not null;
update app.schedule s set backup_id = null from app.membership m
  where m.household_id = s.household_id and m.person_id = s.backup_id and m.left_at is not null;
update app.occurrence o set claimed_by = null from app.membership m
  where m.household_id = o.household_id and m.person_id = o.claimed_by and m.left_at is not null and o.status = 'open';
update app.consent c set withdrawn_at = said.at from said
  where said.kind = 'withdraw' and c.id = (said.object ->> 'id')::uuid and withdrawn_at is null;
-- What was switched off since then could be open again, so everything ends.
update app.ai_connection set revoked_at = now() where revoked_at is null;
update app.invitation set revoked_at = now() where accepted_by is null and revoked_at is null;
update app.ownership_claim set status = 'cancelled', decided_at = now() where status = 'waiting';
update app.household h set successor_id = null from app.membership m
  where m.household_id = h.id and m.person_id = h.successor_id and m.left_at is not null;
-- What hangs on these has to go along, and that is the work of triggers.
set local session_replication_role = origin;
delete from app.channel where kind <> 'email';
delete from app.telegram_link;
delete from auth.session;
delete from auth."user" u using said
  where said.kind = 'erase' and said.object ->> 'type' = 'account' and u.id = (said.object ->> 'id')::uuid;
delete from auth.code;
commit;
-- Somebody can have become an owner after this copy, and the one before has left. See deploy/README.md.
-- Where nobody lives, the worker closes the home within an hour and erases it after 30 days. One that was
-- closing in this copy can have been opened again after it.
select id as home_without_owner, exists (
  select from app.membership m where m.household_id = h.id and m.approved_at is not null and m.left_at is null
) as somebody_lives_there, erase_after from app.household h where personal_of is null and not exists (
  select from app.membership m where m.household_id = h.id and m.role = 'owner' and m.left_at is null
);
`;
