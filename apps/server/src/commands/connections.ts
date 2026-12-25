import { randomUUID } from "node:crypto";
import {
  allowProgram,
  backToProgram,
  connection,
  id,
  limits,
  listOf,
  refuseProgram,
  thisConnection,
} from "@app/contract";
import { isAPIError } from "better-auth/api";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { Pool } from "pg";
import { z } from "zod";
import { asPerson } from "../db/as-person.ts";
import { aiConnections, households, people } from "../db/tables.ts";
import type { App, commands, Env, Person, WhoAsks } from "../http/command.ts";
import { Refusal } from "../http/refusal.ts";
import { errorKind, log } from "../log.ts";
import { apiOf, type storedKey, withConnection } from "../sign-in/library.ts";
import { networkOf, secondsToWait } from "../sign-in/limit.ts";
import type { Homes } from "./at-home.ts";
import type { MustBeFresh, SignInNeeds } from "./sign-in.ts";

/** Our command line tool. The migration put it into the list of programs. */
const cli = "cli";
export const oauthPaths = {
  authorize: "/api/auth/oauth2/authorize",
  token: "/api/auth/oauth2/token",
} as const;

type Needs = Pick<SignInNeeds, "auth" | "library" | "seal" | "ipHeader" | "web"> & {
  ai: Pool;
  publicUrl: string;
  /** Hides keys before they go into the database. The library writes them the same way. */
  storedKey: ReturnType<typeof storedKey>;
};

/**
 * Finds the person behind the key of a program. It asks the database every time, so a connection that
 * somebody switched off is over with the next call.
 */
export const programOf = ({ auth, ai, publicUrl, storedKey: stored }: Needs): WhoAsks =>
  async function whoAsks(c) {
    const [, key] = /^Bearer ([\w-]{1,200})$/i.exec(c.req.header("Authorization") ?? "") ?? [];
    if (!key) return null;
    const { rows } = await auth.query<{
      personId: string;
      connectionId: string;
      homeId: string;
      canWrite: boolean;
      isClosing: boolean;
      isNews: boolean;
    }>(
      `select c.person_id as "personId", c.id as "connectionId", c.household_id as "homeId",
         c.can_write as "canWrite", h.deleted_at is not null as "isClosing",
         coalesce(c.last_used_at < now() - interval '5 minutes', true) as "isNews"
       from auth.oauth_access_token t
       join app.ai_connection c on c.id = t.reference_id and c.person_id = t.user_id and c.oauth_client = t.client_id
       join app.household h on h.id = c.household_id
       join app.membership m on m.household_id = c.household_id and m.person_id = c.person_id
       where t.token = $1 and t.expires_at > now() and t.revoked is null and $2 = any (t.resources)
         and c.revoked_at is null and m.approved_at is not null and m.left_at is null`,
      [stored(key, "access_token"), apiOf(publicUrl)],
    );
    const [found] = rows;
    if (!found) return null;
    if (found.isClosing) throw new Refusal("home_is_closing");
    const { personId, isNews, isClosing: _, ...program } = found;
    if (isNews) {
      await auth.query("update app.ai_connection set last_used_at = now() where id = $1", [
        program.connectionId,
      ]);
      // Somebody who works with the command line tool is still around. The database ignores AI apps here.
      await asPerson(ai, personId, (db) => db.execute(sql`select app.i_am_here()`), program.connectionId);
    }
    return { id: personId, email: "", sessionId: "", program };
  };

export function connectionsCommands(
  app: App,
  { forPerson }: ReturnType<typeof commands>,
  { enter }: Homes,
  needs: Needs,
  mustBeFresh: MustBeFresh,
) {
  const { auth, web, ai, library, seal, ipHeader, publicUrl, storedKey: stored } = needs;

  async function limit(c: Context<Env>, what: string) {
    const network = networkOf(c.req.header(ipHeader));
    const seconds = await secondsToWait(auth, seal(what, network), 600, 60 * 60);
    if (seconds > 0) throw new Refusal("too_many", { params: { seconds } });
  }

  // The two addresses that programs know from OAuth. The library answers them.
  app.get(oauthPaths.authorize, async (c) => {
    await limit(c, "programs that ask");
    const url = new URL(c.req.url);
    // Our page always asks, and never skips anything, so a program has nothing to say about it.
    for (const wish of ["prompt", "max_age"]) url.searchParams.delete(wish);
    return library.handler(
      new Request(new URL(oauthPaths.authorize + url.search, publicUrl), { headers: c.req.raw.headers }),
    );
  });
  app.post(oauthPaths.token, async (c) => {
    await limit(c, "keys for programs");
    if (!/^application\/x-www-form-urlencoded\s*(;|$)/i.test(c.req.header("Content-Type") ?? ""))
      throw new Refusal("wrong_type");
    const body = await c.req.text();
    const renewing = new URLSearchParams(body).get("refresh_token");
    if (renewing !== null && !(await mayRenew(renewing))) return c.json({ error: "invalid_grant" }, 400);
    return library.handler(
      new Request(new URL(oauthPaths.token, publicUrl), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body,
      }),
    );
  });

  /**
   * A key to renew works once. Whoever uses it again later has a copy, or lost theirs to somebody, and we
   * cannot know which. So the connection ends. The library would end every connection of the same program.
   */
  async function mayRenew(key: string): Promise<boolean> {
    const { rows } = await auth.query<{ id: string; isOn: boolean; isUsed: boolean }>(
      `select t.reference_id as id, c.id is not null as "isOn",
         t.revoked is not null and coalesce(t.rotation_replay_expires_at < now(), true) as "isUsed"
       from auth.oauth_refresh_token t
       left join app.ai_connection c on c.id = t.reference_id and c.revoked_at is null
       where t.token = $1`,
      [stored(key, "refresh_token")],
    );
    const [found] = rows;
    if (!found?.isOn) return false;
    if (found.isUsed) {
      await auth.query("update app.ai_connection set revoked_at = now() where id = $1", [found.id]);
      await forgetKeys(found.id);
      log("a key was used twice", { connection: found.id });
    }
    return !found.isUsed;
  }

  /** Without the connection they open nothing. This only clears them away sooner than the worker does. */
  async function forgetKeys(connectionId: string) {
    await auth.query("delete from auth.oauth_access_token where reference_id = $1", [connectionId]);
    await auth.query("delete from auth.oauth_refresh_token where reference_id = $1", [connectionId]);
    await auth.query("delete from auth.oauth_consent where reference_id = $1", [connectionId]);
  }

  /** Tells the library what the person said. It checks that nobody changed the request on the way. */
  async function answer(c: Context<Env>, request: string, accept: boolean, scope?: string) {
    try {
      const { url } = await library.api.oauth2Consent({
        body: { accept, oauth_query: request, ...(scope && { scope }) },
        headers: c.req.raw.headers,
      });
      // Back to our own page means that the request is not good any more.
      if (typeof url !== "string" || url.startsWith("/") || url.startsWith(`${publicUrl}/`))
        throw new Refusal("gone");
      return { url };
    } catch (error) {
      if (isAPIError(error)) {
        log("a program was not let in", errorKind(error));
        throw new Refusal("gone");
      }
      throw error;
    }
  }

  forPerson(
    {
      method: "post",
      path: "/api/v1/connections",
      name: "allowProgram",
      body: allowProgram,
      answer: backToProgram,
      refuses: ["gone", "fresh_code_needed", "not_found", "home_is_closing", "full"],
    },
    async (person, { body: { request, homeId, canWrite }, c }) => {
      const asked = new URLSearchParams(request);
      const wants = (asked.get("scope") ?? "").split(" ");
      // A key for no address, or for another one, would open nothing here.
      if (asked.get("client_id") !== cli || asked.getAll("resource").join(" ") !== apiOf(publicUrl))
        throw new Refusal("gone");
      if (canWrite && !wants.includes("write")) throw new Refusal("invalid");
      if (canWrite) await mustBeFresh(person);
      // Only a home where they live now, and one that stays.
      await enter(person, homeId, true, async () => undefined);
      const { rows } = await auth.query<{ on: number }>(
        `select count(*)::int as "on" from app.ai_connection where person_id = $1 and revoked_at is null`,
        [person.id],
      );
      if (rows[0]!.on >= limits.connections)
        throw new Refusal("full", { params: { most: limits.connections } });
      const connectionId = randomUUID();
      const scope = wants.filter((one) => canWrite || one !== "write").join(" ");
      const back = await withConnection(connectionId, () => answer(c, request, true, scope));
      await auth.query(
        `insert into app.ai_connection (id, household_id, person_id, via, oauth_client, client_name, can_write)
         values ($1, $2, $3, 'cli', $4, '', $5)`,
        [connectionId, homeId, person.id, cli, canWrite],
      );
      return back;
    },
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/connections/refuse",
      name: "refuseProgram",
      body: refuseProgram,
      answer: backToProgram,
      refuses: ["gone"],
    },
    (_, { body: { request }, c }) => answer(c, request, false),
  );

  forPerson(
    {
      method: "get",
      path: "/api/v1/connections",
      name: "listConnections",
      answer: listOf(connection),
    },
    (person) =>
      asPerson(web, person.id, async (db) => {
        const rows = await db
          .select()
          .from(aiConnections)
          .where(isNull(aiConnections.revokedAt))
          .orderBy(desc(aiConnections.createdAt))
          .limit(500);
        return {
          items: rows.map((row) => ({
            id: row.id,
            homeId: row.householdId,
            personId: row.personId,
            kind: row.via,
            name: row.clientName,
            canWrite: row.canWrite,
            since: row.createdAt.toISOString(),
            usedAt: row.lastUsedAt?.toISOString() ?? null,
          })),
        };
      }),
  );

  forPerson(
    {
      method: "get",
      path: "/api/v1/connection",
      name: "getThisConnection",
      programs: true,
      answer: thisConnection,
      refuses: ["not_found"],
    },
    async (person) => {
      const { program } = person;
      if (!program) throw new Refusal("not_found");
      return enter(person, program.homeId, false, async ({ db }) => {
        const [home] = await db.select().from(households).where(eq(households.id, program.homeId));
        const [who] = await db.select({ name: people.name }).from(people).where(eq(people.id, person.id));
        return {
          id: program.connectionId,
          canWrite: program.canWrite,
          person: { id: person.id, name: who!.name },
          home: {
            id: home!.id,
            name: home!.name,
            personal: home!.personalOf !== null,
            timeZone: home!.timeZone,
          },
        };
      });
    },
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/connections/{connectionId}/off",
      name: "switchOffConnection",
      programs: "off",
      params: z.strictObject({ connectionId: id }),
      refuses: ["not_found"],
    },
    async (person: Person, { params: { connectionId } }) => {
      if (person.program) {
        // A program can only end itself.
        if (person.program.connectionId !== connectionId) throw new Refusal("not_found");
        await asPerson(ai, person.id, (db) => db.execute(sql`select app.disconnect_me()`), connectionId);
      } else {
        const off = await asPerson(web, person.id, (db) =>
          db
            .update(aiConnections)
            .set({ revokedAt: new Date() })
            .where(and(eq(aiConnections.id, connectionId), isNull(aiConnections.revokedAt)))
            .returning({ id: aiConnections.id }),
        );
        if (off.length === 0) throw new Refusal("not_found");
      }
      await forgetKeys(connectionId);
    },
  );
}
