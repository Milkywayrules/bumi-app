import { randomUUID } from "node:crypto";
import {
  allowProgram,
  askingApp,
  backToProgram,
  brand,
  connection,
  id,
  limits,
  listOf,
  refuseProgram,
  thisConnection,
} from "@app/contract";
import { allMessages } from "@app/messages/server";
import { isAPIError } from "better-auth/api";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { Pool } from "pg";
import { createTranslator } from "use-intl/core";
import { z } from "zod";
import { asPerson } from "../db/as-person.ts";
import { aiConnections, households, people, personSettings } from "../db/tables.ts";
import type { App, commands, Env, Person, WhoAsks } from "../http/command.ts";
import { Refusal } from "../http/refusal.ts";
import { inTurn } from "../http/turns.ts";
import { errorKind, log } from "../log.ts";
import { takeEmail } from "../mail-of-today.ts";
import { type FetchDescription, hostOf, isAiApp, isOnComputer, learnAiApp } from "../sign-in/ai-app.ts";
import { apiOf, mcpOf, scopes, type storedKey, withConnection } from "../sign-in/library.ts";
import { networkOf, secondsToWait } from "../sign-in/limit.ts";
import { plain } from "../telegram/dates.ts";
import type { Homes } from "./at-home.ts";
import type { MustBeFresh, SignInNeeds } from "./sign-in.ts";

/** Our command line tool. The migration put it into the list of programs. */
const cli = "cli";
export const oauthPaths = {
  authorize: "/api/auth/oauth2/authorize",
  token: "/api/auth/oauth2/token",
} as const;

type Needs = Pick<
  SignInNeeds,
  "auth" | "library" | "seal" | "ipHeader" | "web" | "sendMail" | "mailPerDay" | "inBackground"
> & {
  ai: Pool;
  publicUrl: string;
  /** Hides keys before they go into the database. The library writes them the same way. */
  storedKey: ReturnType<typeof storedKey>;
  getDescription: FetchDescription;
};

/**
 * Finds the person behind the key of a program. It asks the database every time, so a connection that
 * somebody switched off is over with the next call. `opens` is the address that the key has to be for.
 */
export const programOf = (
  { auth, ai, publicUrl, storedKey: stored }: Pick<Needs, "auth" | "ai" | "publicUrl" | "storedKey">,
  opens = apiOf(publicUrl),
): WhoAsks =>
  async function whoAsks(c) {
    const [, key] = /^Bearer ([\w-]{1,200})$/i.exec(c.req.header("Authorization") ?? "") ?? [];
    if (!key) return null;
    // Without the scope a key only looks, also when its connection may do more. Whoever left and came back is
    // new here, so a connection from before stays over.
    const { rows } = await auth.query<{
      personId: string;
      connectionId: string;
      homeId: string;
      canWrite: boolean;
      isClosing: boolean;
      isNews: boolean;
    }>(
      `select c.person_id as "personId", c.id as "connectionId", c.household_id as "homeId",
         c.can_write and 'write' = any (t.scopes) as "canWrite", h.deleted_at is not null as "isClosing",
         coalesce(c.last_used_at < now() - interval '5 minutes', true) as "isNews"
       from auth.oauth_access_token t
       join app.ai_connection c on c.id = t.reference_id and c.person_id = t.user_id and c.oauth_client = t.client_id
       join app.household h on h.id = c.household_id
       join app.membership m on m.household_id = c.household_id and m.person_id = c.person_id
       where t.token = $1 and t.expires_at > now() and t.revoked is null and $2 = any (t.resources)
         and c.revoked_at is null and m.approved_at is not null and m.left_at is null
         and c.created_at >= m.joined_at`,
      [stored(key, "access_token"), opens],
    );
    const [found] = rows;
    if (!found) return null;
    const { personId, isNews, ...program } = found;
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
  const { sendMail, mailPerDay, inBackground, getDescription } = needs;

  async function limit(c: Context<Env>, what: string, most = 600) {
    const network = networkOf(c.req.header(ipHeader));
    const seconds = await secondsToWait(auth, seal(what, network), most, 60 * 60);
    if (seconds > 0) throw new Refusal("too_many", { params: { seconds } });
  }

  // The two addresses that programs know from OAuth. The library answers them.
  app.get(oauthPaths.authorize, async (c) => {
    await limit(c, "programs that ask");
    const url = new URL(c.req.url);
    // Our page always asks, and never skips anything, so a program has nothing to say about it.
    for (const wish of ["prompt", "max_age"]) url.searchParams.delete(wish);
    const clientId = url.searchParams.get("client_id") ?? "";
    if (isAiApp(clientId)) {
      // It makes us ask somebody else's computer, so nobody can do it often.
      const mayFetch = () => limit(c, "AI apps that ask", 60);
      if (!(await learnAiApp(auth, getDescription, clientId, mayFetch)))
        return c.redirect(`${publicUrl}/connect?error=invalid_client`);
      // Some do not say what they want, or forget to ask for a key that lasts. The person decides anyway.
      const wants = url.searchParams.get("scope")?.split(" ") ?? ["write"];
      const mayWrite = wants.includes("write");
      url.searchParams.set("scope", scopes.filter((one) => one !== "write" || mayWrite).join(" "));
    }
    const led = await library.handler(
      new Request(new URL(oauthPaths.authorize + url.search, publicUrl), { headers: c.req.raw.headers }),
    );
    // Everybody can describe an app. So a link to us never leads on to one before a person has answered.
    const next = led.headers.get("Location");
    if (isAiApp(clientId) && next && new URL(next, publicUrl).origin !== new URL(publicUrl).origin)
      return c.redirect(`${publicUrl}/connect?error=invalid_request`);
    return led;
  });
  app.post(oauthPaths.token, async (c) => {
    await limit(c, "keys for programs");
    if (!/^application\/x-www-form-urlencoded\s*(;|$)/i.test(c.req.header("Content-Type") ?? ""))
      throw new Refusal("wrong_type");
    const body = await c.req.text();
    const form = new URLSearchParams(body);
    // OAuth forbids it, and of two keys we would look at one and the library at the other.
    const names = [...form.keys()].filter((name) => name !== "resource");
    if (new Set(names).size < names.length) return c.json({ error: "invalid_request" }, 400);
    const ask = async () =>
      library.handler(
        new Request(new URL(oauthPaths.token, publicUrl), {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
          body,
        }),
      );
    const key = form.get("refresh_token");
    if (key === null) return ask();
    // One after the other, or the second would come before the answer of the first is there to repeat.
    const renew = async () => ((await mayRenew(key)) ? ask() : c.json({ error: "invalid_grant" }, 400));
    return inTurn(`renew ${stored(key, "refresh_token")}`, renew, { atOnce: 1, waiting: 30 });
  });

  /**
   * A key to renew works once. Whoever uses it again later has a copy, or lost theirs to somebody, and we
   * cannot know which. So the connection ends. The library would end every connection of the same program, so
   * we say no 10 seconds before it does, because its clock is another one.
   */
  async function mayRenew(key: string): Promise<boolean> {
    const { rows } = await auth.query<{ id: string; isOn: boolean; isUsed: boolean }>(
      `select t.reference_id as id, c.id is not null as "isOn",
         t.revoked is not null and coalesce(t.rotation_replay_expires_at < now() + interval '10 seconds', true) as "isUsed"
       from auth.oauth_refresh_token t
       left join (app.ai_connection c join app.membership m
           on m.household_id = c.household_id and m.person_id = c.person_id and c.created_at >= m.joined_at)
         on c.id = t.reference_id and c.revoked_at is null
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

  /** The program that asks. A key for no address, or for another one, would open nothing. */
  async function whichProgram(asked: URLSearchParams) {
    const [clientId = "", more] = asked.getAll("client_id");
    const opens = asked.getAll("resource").join(" ");
    if (more === undefined && clientId === cli && opens === apiOf(publicUrl))
      return { via: "cli", clientId, name: "", from: null, returnTo: [] } as const;
    if (more !== undefined || !isAiApp(clientId) || opens !== mcpOf(publicUrl)) throw new Refusal("gone");
    const { rows } = await auth.query<{ name: string; returnTo: string[] }>(
      `select name, redirect_uris as "returnTo" from auth.oauth_client where client_id = $1`,
      [clientId],
    );
    if (!rows[0]) throw new Refusal("gone");
    return { via: "mcp", clientId, from: hostOf(clientId), ...rows[0] } as const;
  }

  /** Somebody else can have done it on an open phone. `home` is null for the private space. */
  async function tellByEmail(
    person: Person,
    home: string | null,
    canWrite: boolean,
    from: string | null,
  ): Promise<void> {
    // As a code, because it is about who gets into the account.
    if (!(await takeEmail(web, "code", mailPerDay))) return log("no emails left to say what connected");
    const [settings] = await asPerson(web, person.id, (db) =>
      db
        .select({ locale: personSettings.locale })
        .from(personSettings)
        .where(eq(personSettings.personId, person.id)),
    );
    const { locale } = settings!;
    const t = createTranslator({ locale, messages: allMessages[locale], namespace: "mail.program" });
    const values = {
      name: brand.name,
      home: home === null ? t("private") : plain(home),
      canWrite: String(canWrite),
      from: from ?? "none",
      url: `${publicUrl}/settings`,
    };
    await sendMail({
      to: person.email,
      subject: t("subject", values),
      text: t("text", values),
      key: randomUUID(),
    });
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
      const program = await whichProgram(asked);
      if (canWrite && !wants.includes("write")) throw new Refusal("invalid");
      // Also to look. Somebody with an open phone could otherwise read private things for a long time.
      await mustBeFresh(person);
      // Only a home where they live now, and one that stays.
      const home = await enter(person, homeId, true, async ({ db, home: { isPrivate } }) => {
        if (isPrivate) return null;
        const [row] = await db
          .select({ name: households.name })
          .from(households)
          .where(eq(households.id, homeId));
        return row!.name;
      });
      const { rows } = await auth.query<{ on: number }>(
        `select count(*)::int as "on" from app.ai_connection where person_id = $1 and revoked_at is null`,
        [person.id],
      );
      if (rows[0]!.on >= limits.connections)
        throw new Refusal("full", { params: { most: limits.connections } });
      // Each one sends an email, and those are few.
      const seconds = await secondsToWait(auth, seal("programs connected", person.id), 10, 24 * 60 * 60);
      if (seconds > 0) throw new Refusal("too_many", { params: { seconds } });
      const connectionId = randomUUID();
      const scope = wants.filter((one) => canWrite || one !== "write").join(" ");
      const back = await withConnection(connectionId, () => answer(c, request, true, scope));
      // They can have left in the meantime, and then nothing would switch this off again.
      const { rowCount } = await auth.query(
        `insert into app.ai_connection (id, household_id, person_id, via, oauth_client, client_name, can_write)
         select $1, m.household_id, m.person_id, $4, $5, $6, $7 from app.membership m
         where m.household_id = $2 and m.person_id = $3 and m.approved_at is not null and m.left_at is null`,
        [connectionId, homeId, person.id, program.via, program.clientId, program.name, canWrite],
      );
      if (rowCount === 0) throw new Refusal("not_found");
      inBackground("say that a program is connected", tellByEmail(person, home, canWrite, program.from));
      return back;
    },
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/connections/look",
      name: "lookAtProgram",
      body: refuseProgram,
      answer: askingApp,
      refuses: ["gone"],
    },
    async (_, { body: { request } }) => {
      const asked = new URLSearchParams(request);
      const { clientId, from, name, returnTo } = await whichProgram(asked);
      const [address = "", more] = asked.getAll("redirect_uri");
      if (from === null || more !== undefined || !URL.canParse(address)) throw new Refusal("gone");
      const to = new URL(address);
      const onComputer = isOnComputer(to);
      // The library compares it again when the person answers. This is about what the page may say.
      const isTheirs = returnTo.some((one) => {
        const known = new URL(one);
        if (onComputer) known.port = to.port;
        return known.href === to.href;
      });
      if (!isTheirs) throw new Refusal("gone");
      return { name, from, address: clientId.slice("https://".length), to: to.host, onComputer };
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
            from: hostOf(row.oauthClient),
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
