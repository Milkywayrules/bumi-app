import { randomUUID } from "node:crypto";
import {
  askCode,
  brand,
  device,
  id,
  listOf,
  type Locale,
  proveAgain,
  signIn,
  timeZone as knownZone,
} from "@app/contract";
import { allMessages } from "@app/messages/server";
import { isAPIError } from "better-auth/api";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import type { Pool } from "pg";
import { createTranslator } from "use-intl/core";
import { z } from "zod";
import { asPerson } from "../db/as-person.ts";
import { people, personSettings } from "../db/tables.ts";
import type { commands, Env, Person, WhoAsks } from "../http/command.ts";
import { Refusal } from "../http/refusal.ts";
import type { InBackground } from "../background.ts";
import { log } from "../log.ts";
import { takeEmail } from "../mail-of-today.ts";
import type { SendMail } from "../mail.ts";
import { forgetCode, newBrowser, newCode, useCode } from "../sign-in/codes.ts";
import type { Library } from "../sign-in/library.ts";
import { endPush } from "../push/channels.ts";
import { limitCodes, networkOf } from "../sign-in/limit.ts";
import type { Seal } from "../sign-in/seal.ts";
import { endLinks } from "../telegram/link.ts";

export type SignInNeeds = {
  /** The login app_auth. */
  auth: Pool;
  web: Pool;
  library: Library;
  seal: Seal;
  sendMail: SendMail;
  mailPerDay: number;
  inBackground: InBackground;
  /** Who may make an account. Somebody who has one can always sign in. */
  mayJoin: (email: string) => boolean;
  /** Whether the browser reaches us over HTTPS, as everywhere except on a computer of the crew. */
  secure: boolean;
  ipHeader: string;
};

/** Refuses a session that did not show a code in the last ten minutes. */
export type MustBeFresh = (person: Person) => Promise<void>;

/** Finds the person by the cookie of their session, and gives the cookie a new end once a day. */
export const personOf =
  (library: Library): WhoAsks =>
  async (c) => {
    const session = await library.api
      .getSession({ headers: c.req.raw.headers, returnHeaders: true })
      .catch((error: unknown) => {
        // Somebody signed out while the session got its new end.
        if (isAPIError(error) && error.status === "UNAUTHORIZED") return null;
        throw error;
      });
    if (!session) return null;
    const { headers, response } = session;
    sendCookies(c, headers);
    return response && { id: response.user.id, email: response.user.email, sessionId: response.session.id };
  };

function sendCookies(c: Context<Env>, headers: Headers) {
  for (const cookie of headers.getSetCookie()) c.header("Set-Cookie", cookie, { append: true });
}

export function signInCommands(
  { forAnyone, forPerson }: ReturnType<typeof commands>,
  { auth, web, library, seal, sendMail, mailPerDay, inBackground, mayJoin, secure, ipHeader }: SignInNeeds,
): MustBeFresh {
  const whoAsks = personOf(library);
  const cookie = secure ? "__Host-asked-code" : "asked-code";
  const attributes = { httpOnly: true, secure, sameSite: "Strict", path: "/" } as const;
  const endSession = async (person: Person, sessionId: string) => {
    const ended = "delete from auth.session where id = $1 and user_id = $2";
    const { rowCount } = await auth.query(ended, [sessionId, person.id]);
    await asPerson(web, person.id, (db) => endPush(db, person.id, sessionId));
    return rowCount === 1;
  };

  async function giveCode(c: Context<Env>, email: string, locale: Locale) {
    await limitCodes(auth, seal, email, networkOf(c.req.header(ipHeader)));
    const before = getCookie(c, cookie);
    if (before) await forgetCode(auth, seal, before);
    const browser = newBrowser();
    const code = await newCode(auth, seal, email, browser);
    setCookie(c, cookie, browser, { ...attributes, maxAge: 10 * 60 });
    // Nobody waits for it, because a longer wait would show that we know the address.
    inBackground("send a code", sendCode(email, code, locale));
  }

  forAnyone(
    { method: "post", path: "/api/v1/sign-in/code", name: "askCode", body: askCode, refuses: ["too_many"] },
    ({ body: { email, locale }, c }) => giveCode(c, email, locale),
  );

  // Before a step that cannot be taken back. It goes to the address of the account and to no other.
  forPerson({ method: "post", path: "/api/v1/me/code", name: "askCodeAgain" }, async (person, { c }) => {
    const [mine] = await asPerson(web, person.id, (db) =>
      db
        .select({ locale: personSettings.locale })
        .from(personSettings)
        .where(eq(personSettings.personId, person.id)),
    );
    await giveCode(c, person.email, mine!.locale);
  });
  forPerson(
    {
      method: "post",
      path: "/api/v1/me/prove",
      name: "proveAgain",
      body: proveAgain,
      refuses: ["wrong_code", "gone"],
    },
    async (person, { body: { code }, c }) => {
      const browser = getCookie(c, cookie);
      if (!browser) throw new Refusal("gone");
      // A code for another address proves nothing about this person.
      if ((await useCode(auth, seal, browser, code)) !== person.email) throw new Refusal("wrong_code");
      await auth.query(
        "update auth.session set fresh_until = now() + interval '10 minutes' where id = $1 and user_id = $2",
        [person.sessionId, person.id],
      );
      deleteCookie(c, cookie, attributes);
    },
  );

  async function mayEnter(email: string): Promise<boolean> {
    if (mayJoin(email)) return true;
    const { rowCount } = await auth.query('select from auth."user" where email = $1', [email]);
    return rowCount === 1;
  }

  async function sendCode(email: string, code: string, locale: Locale) {
    if (!(await mayEnter(email))) {
      return log("code not sent", { why: "this address has no account and may not make one" });
    }
    if (!(await takeEmail(auth, "code", mailPerDay))) {
      return log("code not sent", { why: "no emails left for today" });
    }
    const t = createTranslator({ locale, messages: allMessages[locale], namespace: "mail.code" });
    const values = { code, name: brand.name };
    await sendMail({ to: email, subject: t("subject", values), text: t("text", values), key: randomUUID() });
  }

  forAnyone(
    {
      method: "post",
      path: "/api/v1/sign-in",
      name: "signIn",
      body: signIn,
      refuses: ["wrong_code", "gone"],
    },
    async ({ body: { code, locale, timeZone }, c }) => {
      const browser = getCookie(c, cookie);
      if (!browser) throw new Refusal("gone");
      const email = await useCode(auth, seal, browser, code);
      // Somebody can guess a code that we never sent, and that must not open an account.
      if (!(await mayEnter(email))) throw new Refusal("wrong_code");
      const before = await whoAsks(c);
      const { headers, response } = await library.api.openSession({
        body: { email, browser: (c.req.header("User-Agent") ?? "").slice(0, 300) },
        headers: c.req.raw.headers,
        returnHeaders: true,
      });
      // Every time, so that a first sign-in that broke here is whole after the second.
      const { personId } = response;
      await asPerson(web, personId, async (db) => {
        const added = await db
          .insert(people)
          .values({ id: personId })
          .onConflictDoNothing()
          .returning({ id: people.id });
        if (added.length === 0) return;
        const zone = knownZone.safeParse(timeZone).data;
        const mine = eq(personSettings.personId, personId);
        if (locale) await db.update(personSettings).set({ locale }).where(mine);
        if (zone) await db.update(personSettings).set({ timeZone: zone }).where(mine);
      });
      if (before) await endSession(before, before.sessionId);
      deleteCookie(c, cookie, attributes);
      sendCookies(c, headers);
    },
  );

  forPerson({ method: "post", path: "/api/v1/sign-out", name: "signOut" }, async (person, { c }) => {
    await endSession(person, person.sessionId);
    const { name, attributes: session } = (await library.$context).authCookies.sessionToken;
    deleteCookie(c, name, { path: "/", secure: session.secure ?? false });
  });

  forPerson(
    {
      method: "get",
      path: "/api/v1/devices",
      name: "listDevices",
      answer: listOf(device),
    },
    async (person) => {
      const { rows } = await auth.query<{ id: string; browser: string; signedInAt: Date; seenAt: Date }>(
        `select id, coalesce(user_agent, '') as browser, created_at as "signedInAt", updated_at as "seenAt"
         from auth.session where user_id = $1 and expires_at > now() order by updated_at desc limit 100`,
        [person.id],
      );
      return {
        items: rows.map((row) => ({
          ...row,
          signedInAt: row.signedInAt.toISOString(),
          seenAt: row.seenAt.toISOString(),
          isThis: row.id === person.sessionId,
        })),
      };
    },
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/devices/{deviceId}/off",
      name: "signOutDevice",
      params: z.strictObject({ deviceId: id }),
      refuses: ["not_found"],
    },
    async (person, { params }) => {
      if (!(await endSession(person, params.deviceId))) throw new Refusal("not_found");
      await asPerson(web, person.id, endLinks);
    },
  );

  forPerson({ method: "post", path: "/api/v1/devices/all-off", name: "signOutAll" }, async (person) => {
    await auth.query("delete from auth.session where user_id = $1", [person.id]);
    // Also a link to Telegram that somebody made on one of them. What is connected stays.
    await asPerson(web, person.id, async (db) => {
      await endLinks(db);
      await endPush(db, person.id);
    });
  });

  // Somebody who signed in just now has shown a code too.
  return async (person) => {
    const { rowCount } = await auth.query(
      `select from auth.session where id = $1 and user_id = $2
         and greatest(fresh_until, created_at + interval '10 minutes') > now()`,
      [person.sessionId, person.id],
    );
    if (rowCount === 0) throw new Refusal("fresh_code_needed");
  };
}
