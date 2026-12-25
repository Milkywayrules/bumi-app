import { createHash, randomBytes } from "node:crypto";
import {
  changeMember,
  id,
  invitation,
  invitedTo,
  limits,
  listOf,
  newInvitation,
  useInvitation,
} from "@app/contract";
import { and, asc, eq, gt, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { asPerson, type Db } from "../db/as-person.ts";
import { invitations, memberships } from "../db/tables.ts";
import type { commands, Person } from "../http/command.ts";
import { Refusal } from "../http/refusal.ts";
import { type AtHome, type Homes, inHome, mentioned, waitForHome } from "./at-home.ts";
import { mustFitOneMore } from "./homes.ts";
import type { MustBeFresh } from "./sign-in.ts";

const oneMember = inHome.extend({ personId: id });
const oneInvitation = inHome.extend({ invitationId: id });

const hashOf = (token: string) => createHash("sha256").update(Buffer.from(token, "base64url")).digest();
export const mustOwn = ({ home }: AtHome) => {
  if (home.role !== "owner") throw new Refusal("not_allowed");
};

/** Who lives in a home: inviting, coming in, changing roles and leaving. */
export function peopleCommands(
  { forPerson }: ReturnType<typeof commands>,
  { atHome, countChange }: Homes,
  web: Pool,
  mustBeFresh: MustBeFresh,
) {
  const works = and(
    isNull(invitations.acceptedBy),
    isNull(invitations.revokedAt),
    gt(invitations.expiresAt, sql`now()`),
  );
  const open = ({ db, home }: AtHome) =>
    db
      .select({ id: invitations.id, expiresAt: invitations.expiresAt })
      .from(invitations)
      .where(and(eq(invitations.householdId, home.id), works))
      .orderBy(asc(invitations.id));

  atHome(
    {
      method: "get",
      path: "/invitations",
      name: "listInvitations",
      params: inHome,
      answer: listOf(invitation),
      refuses: ["not_allowed"],
    },
    async (at) => {
      mustOwn(at);
      return { items: (await open(at)).map(shown) };
    },
  );

  atHome(
    {
      method: "post",
      path: "/invitations",
      name: "invite",
      params: inHome,
      answer: newInvitation,
      refuses: ["not_allowed", "full"],
    },
    async (at) => {
      const { db, person, home } = at;
      mustOwn(at);
      if ((await open(at)).length >= limits.invitations)
        throw new Refusal("full", { params: { most: limits.invitations } });
      const token = randomBytes(32).toString("base64url");
      // The personal space is for one, and the database refuses an invitation to it.
      const [row] = await notForMe(
        db
          .insert(invitations)
          .values({ householdId: home.id, tokenHash: hashOf(token), createdBy: person.id })
          .returning({ id: invitations.id, expiresAt: invitations.expiresAt }),
      );
      return { ...shown(row!), token };
    },
  );

  atHome(
    {
      method: "post",
      path: "/invitations/{invitationId}/revoke",
      name: "revokeInvitation",
      params: oneInvitation,
      refuses: ["not_allowed"],
    },
    async (at, { params }) => {
      mustOwn(at);
      const { rowCount } = await at.db
        .update(invitations)
        .set({ revokedAt: sql`now()` })
        .where(and(eq(invitations.id, params.invitationId), eq(invitations.householdId, at.home.id), works));
      if (rowCount === 0) throw new Refusal("not_found");
    },
  );

  // Asked with a body, because the secret must not stand in an address.
  forPerson(
    {
      method: "post",
      path: "/api/v1/invitations/look",
      name: "lookAtInvitation",
      body: useInvitation,
      answer: invitedTo,
      refuses: ["gone"],
    },
    (person, { body }) =>
      asPerson(web, person.id, async (db) => {
        const home = await homeOf(db, body.token);
        return { home, state: await stateIn(db, person, home.id) };
      }),
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/invitations/accept",
      name: "acceptInvitation",
      body: useInvitation,
      answer: invitedTo,
      refuses: ["gone", "full"],
    },
    async (person, { body }) => {
      await countChange(person);
      return asPerson(web, person.id, async (db) => {
        const home = await homeOf(db, body.token);
        const state = await stateIn(db, person, home.id);
        // Somebody who opens the link of their own home does not use it up.
        if (state !== "invited") return { home, state };
        await mustFitOneMore(db, person.id);
        const { rows } = await db.execute<{ home: string | null }>(
          sql`select app.accept_invitation(${hashOf(body.token)}) as home`,
        );
        // Somebody else was faster with the same link.
        if (!rows[0]?.home) throw new Refusal("gone");
        return { home, state: "waiting" };
      });
    },
  );

  atHome(
    {
      method: "post",
      path: "/members/{personId}/approve",
      name: "approveMember",
      params: oneMember,
      refuses: ["not_allowed"],
    },
    async (at, { params }) => {
      mustOwn(at);
      const { rows } = await notForMe(
        at.db.execute<{ done: boolean }>(
          sql`select app.approve_member(${at.home.id}, ${params.personId}) as done`,
        ),
      );
      if (!rows[0]?.done) throw new Refusal("not_found");
    },
  );

  atHome(
    {
      method: "patch",
      path: "/members/{personId}",
      name: "changeMember",
      params: oneMember,
      body: changeMember,
      refuses: ["not_allowed", "last_owner", "fresh_code_needed"],
    },
    async ({ db, home }, { person, params: { personId }, body }) => {
      const isMe = personId === person.id;
      if (body.muted !== undefined && !isMe) throw new Refusal("not_allowed");
      if (body.role !== undefined && home.role !== "owner") throw new Refusal("not_allowed");
      // A new owner can close the home and remove others, so an open phone is not enough.
      if (body.role === "owner" && !isMe) await mustBeFresh(person);
      const changes = mentioned(body);
      const here = and(
        eq(memberships.householdId, home.id),
        eq(memberships.personId, personId),
        isNotNull(memberships.approvedAt),
        isNull(memberships.leftAt),
      );
      await mustChange(db, here, changes);
    },
  );

  // Not `atHome`, because somebody who still waits can also change their mind, and a home that is
  // closing keeps nobody.
  forPerson(
    {
      method: "post",
      path: "/api/v1/homes/{homeId}/members/{personId}/leave",
      name: "leaveHome",
      params: oneMember,
      refuses: ["not_found", "not_allowed", "last_owner"],
    },
    async (person, { params: { homeId, personId } }) => {
      await countChange(person);
      await asPerson(web, person.id, async (db) => {
        // It also takes them off the bills, which somebody else can be changing.
        await waitForHome(db, homeId);
        await mustChange(
          db,
          and(
            eq(memberships.householdId, homeId),
            eq(memberships.personId, personId),
            isNull(memberships.leftAt),
            // Nobody leaves their own space. It ends with the account.
            sql`not exists (select from app.household h where h.id = ${homeId} and h.personal_of is not null)`,
            // Leaving makes a copy, and by then there is nothing left to copy.
            sql`not app.is_over(${homeId})`,
          ),
          { leftAt: new Date() },
        );
      });
    },
  );
}

const shown = ({ id: which, expiresAt }: { id: string; expiresAt: Date }) => ({
  id: which,
  expiresAt: expiresAt.toISOString(),
});

async function homeOf(db: Db, token: string): Promise<{ id: string; name: string }> {
  const { rows } = await db.execute<{ id: string; name: string }>(
    sql`select id, name from app.invitation_home(${hashOf(token)})`,
  );
  if (!rows[0]) throw new Refusal("gone");
  return rows[0];
}

async function stateIn(db: Db, person: Person, homeId: string) {
  const [row] = await db
    .select({ approvedAt: memberships.approvedAt })
    .from(memberships)
    .where(
      and(
        eq(memberships.householdId, homeId),
        eq(memberships.personId, person.id),
        isNull(memberships.leftAt),
      ),
    );
  if (!row) return "invited" as const;
  return row.approvedAt ? ("at_home" as const) : ("waiting" as const);
}

async function mustChange(
  db: Db,
  where: SQL | undefined,
  changes: Partial<typeof memberships.$inferInsert>,
): Promise<void> {
  if (Object.keys(changes).length === 0) return;
  const { rowCount } = await notForMe(db.update(memberships).set(changes).where(where));
  if (rowCount === 0) throw new Refusal("not_found");
}

/** The rules about owners live in the database, where nobody can go around them. This gives them a code. */
export async function notForMe<T>(work: PromiseLike<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    const { code, constraint } = ((error as Error).cause ?? error) as { code?: string; constraint?: string };
    if (constraint === "household_needs_owner") throw new Refusal("last_owner");
    if (code === "42501") throw new Refusal("not_allowed");
    throw error;
  }
}
