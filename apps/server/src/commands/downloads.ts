import { download, downloadLink, id, limits, listOf } from "@app/contract";
import { and, desc, eq, exists, gt, isNull, lte, ne, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { z } from "zod";
import { StorageError } from "../bucket.ts";
import { asPerson } from "../db/as-person.ts";
import { downloads, memberships } from "../db/tables.ts";
import type { FileStorage } from "../files/storage.ts";
import { bytesOut, passOn } from "../http/bytes.ts";
import type { commands, Person } from "../http/command.ts";
import { Refusal } from "../http/refusal.ts";
import { takePlace } from "../http/turns.ts";
import { secondsToWait } from "../sign-in/limit.ts";
import type { Seal } from "../sign-in/seal.ts";
import { type Homes, inHome } from "./at-home.ts";
import { coded } from "./files.ts";
import type { MustBeFresh } from "./sign-in.ts";

const oneDownload = z.strictObject({ downloadId: id });
const filePath = "/api/v1/downloads/{downloadId}/file";

// A home with many proofs is up to a gigabyte, and a slow line needs long for it.
const patience = 30 * 60_000;
const all = { atOnce: 10, waiting: 50 };
// Nobody waits in line for half an hour, so one more is refused.
const ofOne = { atOnce: 2, waiting: 0 };

/**
 * A copy of a home to keep. Somebody who left finds the one of that moment here too. It holds everything at once,
 * so an open phone is not enough to take it: a code comes first.
 */
export function downloadsCommands(
  { forPerson }: ReturnType<typeof commands>,
  { enter }: Homes,
  { web, seal, files }: { web: Pool; seal: Seal; files: FileStorage },
  mustBeFresh: MustBeFresh,
) {
  forPerson(
    { method: "get", path: "/api/v1/downloads", name: "listDownloads", answer: listOf(download) },
    (person) =>
      asPerson(web, person.id, async (db) => {
        const rows = await db
          .select(shown)
          .from(downloads)
          .where(works())
          .orderBy(desc(downloads.id))
          .limit(limits.pageSize);
        return { items: rows.map(toDownload) };
      }),
  );

  // Not `atHome`, because a home that is closing can still be copied, and that is when people want to.
  forPerson(
    {
      method: "post",
      path: "/api/v1/homes/{homeId}/downloads",
      name: "askDownload",
      params: inHome,
      answer: download,
      refuses: ["not_found", "too_many"],
    },
    async (person, { params: { homeId } }) => {
      // Asked again while it is being made, also after a lost answer, it is the same one.
      const waiting = await enter(person, homeId, false, async ({ db }) =>
        db
          .select(shown)
          .from(downloads)
          .where(
            and(
              works(),
              eq(downloads.householdId, homeId),
              eq(downloads.status, "waiting"),
              // Not one from before they left and came back, because it holds what was there then.
              exists(
                db
                  .select({ id: memberships.personId })
                  .from(memberships)
                  .where(
                    and(
                      eq(memberships.householdId, homeId),
                      eq(memberships.personId, person.id),
                      isNull(memberships.leftAt),
                      lte(memberships.joinedAt, downloads.createdAt),
                    ),
                  ),
              ),
            ),
          ),
      );
      if (waiting[0]) return toDownload(waiting[0]);
      const seconds = await secondsToWait(
        web,
        seal("downloads", person.id),
        limits.downloadsPerDay,
        24 * 60 * 60,
      );
      if (seconds > 0) throw new Refusal("too_many", { params: { seconds } });
      return enter(person, homeId, false, async ({ db }) => {
        const [row] = await db
          .insert(downloads)
          .values({ personId: person.id, householdId: homeId })
          .returning(shown);
        return toDownload(row!);
      });
    },
  );

  const find = async (person: Person, downloadId: string) => {
    const [row] = await asPerson(web, person.id, (db) =>
      db
        .select({ ...shown, key: downloads.storageKey })
        .from(downloads)
        .where(and(works(), eq(downloads.id, downloadId), eq(downloads.status, "ready"))),
    );
    if (!row?.key || !row.bytes) throw new Refusal("not_found");
    return { ...row, key: row.key, bytes: row.bytes };
  };

  forPerson(
    {
      method: "get",
      path: "/api/v1/downloads/{downloadId}/link",
      name: "linkOfDownload",
      params: oneDownload,
      answer: downloadLink,
      refuses: ["not_found", "fresh_code_needed"],
    },
    async (person, { params: { downloadId } }) => {
      await find(person, downloadId);
      await mustBeFresh(person);
      return { address: filePath.replace("{downloadId}", downloadId) };
    },
  );

  forPerson(
    {
      method: "get",
      path: filePath,
      name: "openDownload",
      params: oneDownload,
      answer: bytesOut,
      refuses: ["not_found", "fresh_code_needed", "gone", "too_many"],
      line: "downloads",
    },
    async (person, { params: { downloadId }, c }) => {
      const { key, bytes, homeName, createdAt } = await find(person, downloadId);
      await mustBeFresh(person);
      const open = () =>
        files.get(key, patience).catch((error: unknown) => {
          // A restored backup can name a file that was removed after it.
          if (error instanceof StorageError && error.code === "404") throw new Refusal("gone");
          throw error;
        });
      const leave = () => takePlace([`downloads of ${person.id}`, ofOne], ["every download", all]);
      const body = c.req.method === "HEAD" ? null : await passOn(c, await leave(), open, patience);
      const name = [homeName, createdAt.toISOString().slice(0, 10)].filter(Boolean).join(" ");
      return new Response(body, {
        headers: {
          "Content-Type": "application/zip",
          "Content-Length": String(bytes),
          "Content-Disposition": `attachment; filename="copy.zip"; filename*=UTF-8''${coded(`${name}.zip`)}`,
          "Cross-Origin-Resource-Policy": "same-origin",
        },
      });
    },
  );
}

const shown = {
  id: downloads.id,
  homeId: downloads.householdId,
  homeName: downloads.homeName,
  status: downloads.status,
  createdAt: downloads.createdAt,
  expiresAt: downloads.expiresAt,
  bytes: downloads.bytes,
};
const works = () => and(gt(downloads.expiresAt, sql`now()`), ne(downloads.status, "gone"));

type Shown = Pick<typeof downloads.$inferSelect, Exclude<keyof typeof shown, "homeId">> & {
  homeId: string;
};
const toDownload = ({ id: which, homeId, homeName, status, createdAt, expiresAt, bytes }: Shown) => ({
  id: which,
  homeId,
  home: homeName,
  status: status as "waiting" | "ready" | "failed",
  askedAt: createdAt.toISOString(),
  until: expiresAt.toISOString(),
  bytes,
});
