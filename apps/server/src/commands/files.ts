import { addFile, announcedFile, file, fileList, fileQuery, id, limits, type fileTypes } from "@app/contract";
import { and, eq, isNull, sql } from "drizzle-orm";
import { entries, files } from "../db/tables.ts";
import { clean } from "../files/clean.ts";
import { type FileRow, toFile } from "../files/row.ts";
import type { FileStorage } from "../files/storage.ts";
import { uploadHours } from "../files/uploads.ts";
import { bytesOut, passOn, readBytes } from "../http/bytes.ts";
import type { commands } from "../http/command.ts";
import { Refusal } from "../http/refusal.ts";
import { inTurn, takePlace } from "../http/turns.ts";
import { type AtHome, type Homes, inHome, notInBin, thingRow } from "./at-home.ts";

const inFile = inHome.extend({ fileId: id });
const contentPath = "/api/v1/homes/{homeId}/files/{fileId}/content";
/** The only address that takes more than a few kilobytes. */
export const isUpload = (path: string): boolean =>
  /^\/api\/v1\/homes\/[^/]+\/files\/[^/]+\/content$/.test(path);

// For the whole server. Each upload takes its size in memory twice, so together at most 120 MB.
const uploads = { atOnce: 6, waiting: 100 };
// An open file takes little memory, but it lasts as long as the phone needs to read it.
const opens = { atOnce: 40, waiting: 200 };
const opensOfOne = { atOnce: 4, waiting: 30 };
const alone = { atOnce: 1, waiting: 5 };

// What never came, or was refused, takes no room.
const waiting = sql`(${files.status} = 'waiting' and ${files.deletedAt} is null
  and ${files.createdAt} > now() - make_interval(hours => ${uploadHours}))`;

/** Refuses when the home now holds more proofs than it may. */
export async function filesMustFit({ db, home }: AtHome): Promise<void> {
  const [used] = await db
    .select({
      count: sql<number>`count(*)::int`,
      bytes: sql<number>`coalesce(sum(${files.bytes}), 0)::float8`,
    })
    .from(files)
    .where(and(eq(files.householdId, home.id), sql`(${files.status} = 'ready' or ${waiting})`));
  if (used!.count > limits.files) throw new Refusal("full", { params: { most: limits.files } });
  if (used!.bytes > limits.homeFilesBytes)
    throw new Refusal("full", { params: { mostBytes: limits.homeFilesBytes } });
}

/**
 * Proofs go through us in both directions. Nobody gets an address of the storage, so a proof opens only
 * for somebody who is signed in and lives there.
 */
export function filesCommands(
  { forPerson }: ReturnType<typeof commands>,
  { atHome, enter, countChange }: Homes,
  storage: FileStorage,
) {
  atHome(
    {
      method: "get",
      path: "/files",
      name: "listFiles",
      params: inHome,
      search: fileQuery,
      answer: fileList,
    },
    async (at, { search: { thingId } }) => {
      await thingRow(at, thingId);
      const rows = await at.db
        .select()
        .from(files)
        .where(
          and(
            eq(files.householdId, at.home.id),
            eq(files.thingId, thingId),
            eq(files.status, "ready"),
            isNull(files.deletedAt),
          ),
        )
        .orderBy(files.id);
      return { items: rows.map(toFile) };
    },
  );

  atHome(
    {
      method: "post",
      path: "/files",
      name: "addFile",
      params: inHome,
      body: addFile,
      answer: announcedFile,
      refuses: ["full", "too_many"],
    },
    async (at, { body: { of, name, mediaType, bytes } }) => {
      const { db, home, person } = at;
      if (of.type === "thing") await thingRow(at, of.id);
      else await entryThere(at, of.id);
      const its = of.type === "thing" ? { thingId: of.id } : { entryId: of.id };
      const [added] = await db
        .insert(files)
        .values({ ...its, householdId: home.id, name, mediaType, bytes, uploadedBy: person.id })
        .returning({ id: files.id });
      const column = of.type === "thing" ? files.thingId : files.entryId;
      const [used] = await db
        .select({
          proofs: sql<number>`(count(*) filter (where ${column} = ${of.id} and ${files.deletedAt} is null and (${files.status} = 'ready' or (${waiting} and ${files.uploadedBy} = ${person.id}))))::int`,
          waiting: sql<number>`(count(*) filter (where ${files.uploadedBy} = ${person.id} and ${waiting}))::int`,
        })
        .from(files)
        .where(eq(files.householdId, home.id));
      if (used!.proofs > limits.proofs) throw new Refusal("full", { params: { most: limits.proofs } });
      if (used!.waiting > limits.uploadsWaiting) throw new Refusal("too_many");
      await filesMustFit(at);
      return added!;
    },
  );

  forPerson(
    {
      method: "post",
      path: contentPath,
      name: "sendFile",
      params: inFile,
      takesBytes: true,
      answer: file,
      refuses: ["not_found", "home_is_closing", "too_many", "gone"],
      line: "uploads",
    },
    async (person, { params: { homeId, fileId }, c }) => {
      await countChange(person);
      const look = () =>
        enter(person, homeId, true, async (at) => {
          const row = await fileRow(at, fileId);
          if (row.uploadedBy !== person.id) throw new Refusal("not_found");
          return row;
        });
      const work = async () => {
        const row = await look();
        // A lost answer is asked for again.
        if (row.status === "ready") return toFile(row);
        if (Date.now() - row.createdAt.getTime() > uploadHours * 60 * 60 * 1000) throw new Refusal("gone");
        const found = clean(await readBytes(c, row.bytes));
        // The bytes can take a minute, and the person may have left since then.
        const still = await look();
        if (still.status === "ready") return toFile(still);
        if (typeof found === "string") {
          await enter(person, homeId, true, ({ db }) =>
            db.update(files).set({ deletedAt: new Date() }).where(eq(files.id, fileId)),
          );
          throw new Refusal(found);
        }
        await storage.put(row.storageKey, found.parts, found.mediaType);
        const size = found.parts.reduce((sum, part) => sum + part.length, 0);
        return enter(person, homeId, true, async (at) => {
          await at.db.execute(sql`select app.file_is_ready(${fileId}, ${found.mediaType}, ${size})`);
          const saved = await fileRow(at, fileId);
          if (saved.status !== "ready") throw new Refusal("not_found");
          return toFile(saved);
        });
      };
      // One at a time for each file, or a slow second upload could replace what we have looked at.
      return inTurn(`file ${fileId}`, () => inTurn("every upload", work, uploads), alone);
    },
  );

  forPerson(
    {
      method: "get",
      path: contentPath,
      name: "openFile",
      params: inFile,
      answer: bytesOut,
      refuses: ["not_found"],
      line: "opens",
    },
    async (person, { params: { homeId, fileId }, c }) => {
      const row = await enter(person, homeId, false, (at) => fileRow(at, fileId));
      if (row.status !== "ready") throw new Refusal("not_found");
      // Somebody can ask about the file without the file.
      const body =
        c.req.method === "HEAD"
          ? null
          : await passOn(
              c,
              await takePlace([`files open by ${person.id}`, opensOfOne], ["every open file", opens]),
              () => storage.get(row.storageKey),
            );
      return new Response(body, {
        headers: {
          "Content-Type": row.mediaType,
          "Content-Length": String(row.bytes),
          "Content-Disposition": disposition(row.name, row.mediaType),
          "Cross-Origin-Resource-Policy": "same-origin",
        },
      });
    },
  );
}

async function entryThere({ db, home }: AtHome, entryId: string): Promise<void> {
  const [row] = await db
    .select({ id: entries.id })
    .from(entries)
    .where(
      and(
        eq(entries.id, entryId),
        eq(entries.householdId, home.id),
        isNull(entries.deletedAt),
        notInBin(db, entries.thingId),
      ),
    );
  if (!row) throw new Refusal("not_found");
}

/** A file that is not in the bin, and nothing above it either. */
async function fileRow(at: AtHome, fileId: string): Promise<FileRow> {
  const [row] = await at.db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.householdId, at.home.id), isNull(files.deletedAt)));
  if (!row) throw new Refusal("not_found");
  if (row.thingId) await thingRow(at, row.thingId);
  if (row.entryId) await entryThere(at, row.entryId);
  return row;
}

const endings: Record<(typeof fileTypes)[number], RegExp> = {
  "image/jpeg": /\.jpe?g$/i,
  "image/png": /\.png$/i,
  "image/webp": /\.webp$/i,
  "application/pdf": /\.pdf$/i,
};

/**
 * A photo can stand in the page. A PDF is always saved, because it can hold a program. The name gets the
 * ending of what the file really is, so that a computer never opens it as something else.
 */
export function disposition(name: string, mediaType: (typeof fileTypes)[number]): string {
  const ending = `.${mediaType.split("/")[1]}`;
  const whole = endings[mediaType].test(name) ? name : name + ending;
  const how = mediaType === "application/pdf" ? "attachment" : "inline";
  return `${how}; filename="proof${ending}"; filename*=UTF-8''${coded(whole)}`;
}

/** A name in a header, after RFC 5987. Half a character would stop the whole answer. */
export const coded = (name: string) =>
  encodeURIComponent(name.toWellFormed()).replaceAll(
    /['()*]/g,
    (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`,
  );
