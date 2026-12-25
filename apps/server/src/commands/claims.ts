import { claimState } from "@app/contract";
import { and, desc, eq, gt, inArray, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { ownershipClaims, people } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";
import { type AtHome, type HomeCommands, inHome } from "./at-home.ts";
import { notForMe } from "./people.ts";
import type { MustBeFresh } from "./sign-in.ts";

const month = 30 * 24 * 60 * 60_000;

/** For a home whose owner is gone: a member asks to take over, and the owner can stop it or take it back. */
export function claimsCommands(atHome: HomeCommands, mustBeFresh: MustBeFresh) {
  atHome({ method: "get", path: "/claim", name: "readClaim", params: inHome, answer: claimState }, stateOf);

  atHome(
    {
      method: "post",
      path: "/claim",
      name: "claimHome",
      params: inHome,
      answer: claimState,
      refuses: ["not_allowed", "fresh_code_needed"],
    },
    async (at, asked) => {
      const { db, home } = at;
      const before = await stateOf(at);
      // A lost answer is asked for again.
      if (before.waiting.some(({ isMine }) => isMine)) return before;
      if (!before.mayClaim) throw new Refusal("not_allowed");
      await mustBeFresh(asked.person);
      await notForMe(db.execute(sql`select app.claim_ownership(${home.id})`));
      return stateOf(at);
    },
  );

  atHome(
    { method: "post", path: "/claim/cancel", name: "cancelClaim", params: inHome, answer: claimState },
    async (at) => {
      await at.db.execute(sql`select app.cancel_claim(${at.home.id})`);
      return stateOf(at);
    },
  );

  atHome(
    {
      method: "post",
      path: "/claim/take-back",
      name: "takeHomeBack",
      params: inHome,
      answer: claimState,
      refuses: ["not_allowed", "fresh_code_needed"],
    },
    async (at, asked) => {
      const { db, home } = at;
      if (home.role !== "owner") throw new Refusal("not_allowed");
      await mustBeFresh(asked.person);
      await notForMe(db.execute(sql`select app.take_back(${home.id})`));
      return stateOf(at);
    },
  );
}

async function stateOf({ db, person, home }: AtHome): Promise<z.input<typeof claimState>> {
  const { rows } = await db.execute<{ may: boolean }>(sql`select app.may_claim(${home.id}) as may`);
  const { rows: silent } = await db.execute<{ id: string }>(sql`
    select m.person_id as id from app.membership m
    where m.household_id = ${home.id} and m.role = 'owner' and m.left_at is null and m.person_id <> ${person.id}
      and app.can_remove_owner(m.household_id, m.person_id)`);
  const claims = await db
    .select({
      personId: ownershipClaims.claimantId,
      name: people.name,
      status: ownershipClaims.status,
      readyAt: ownershipClaims.readyAt,
      decidedAt: ownershipClaims.decidedAt,
    })
    .from(ownershipClaims)
    .innerJoin(people, eq(people.id, ownershipClaims.claimantId))
    .where(
      and(
        eq(ownershipClaims.householdId, home.id),
        inArray(ownershipClaims.status, ["waiting", "done"]),
        or(
          eq(ownershipClaims.status, "waiting"),
          gt(ownershipClaims.decidedAt, sql`now() - interval '30 days'`),
        ),
      ),
    )
    .orderBy(desc(ownershipClaims.decidedAt), ownershipClaims.readyAt);
  const done = claims.find(({ status }) => status === "done");
  return {
    mayClaim: rows[0]!.may,
    waiting: claims
      .filter(({ status }) => status === "waiting")
      .map(({ personId, name, readyAt }) => ({
        name,
        isMine: personId === person.id,
        on: readyAt.toISOString(),
      })),
    taken: done
      ? {
          name: done.name,
          isMine: done.personId === person.id,
          until: new Date(done.decidedAt!.getTime() + month).toISOString(),
        }
      : null,
    silentOwners: silent.map(({ id }) => id),
  };
}
