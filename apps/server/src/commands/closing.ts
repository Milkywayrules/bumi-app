import { closeHome, homeClosing } from "@app/contract";
import { eq, sql } from "drizzle-orm";
import { households } from "../db/tables.ts";
import { byTheRules, Refusal } from "../http/refusal.ts";
import { type HomeCommands, inHome } from "./at-home.ts";
import { mustOwn } from "./people.ts";
import type { MustBeFresh } from "./sign-in.ts";

/** The end of a home. It can be read for 30 days more, and an owner can change their mind until then. */
export function closingCommands(atHome: HomeCommands, mustBeFresh: MustBeFresh) {
  atHome(
    {
      method: "post",
      path: "/close",
      name: "closeHome",
      params: inHome,
      body: closeHome,
      answer: homeClosing,
      refuses: ["not_allowed", "fresh_code_needed"],
    },
    async (at, asked) => {
      const {
        body: { atOnce },
      } = asked;
      const { db, home } = at;
      mustOwn(at);
      if (home.isPrivate) throw new Refusal("not_allowed"); // it ends with the account
      await mustBeFresh(asked.person);
      const { rows } = await byTheRules(
        db.execute<{ gone: Date | string }>(sql`select app.close_household(${home.id}, ${atOnce}) as gone`),
      );
      return { erasedOn: new Date(rows[0]!.gone).toISOString() };
    },
  );

  atHome(
    {
      method: "post",
      path: "/reopen",
      name: "reopenHome",
      params: inHome,
      refuses: ["not_allowed"],
      alsoWhileClosing: true,
    },
    async (at) => {
      const { db, home } = at;
      mustOwn(at);
      const [row] = await db
        .select({ closedAt: households.deletedAt })
        .from(households)
        .where(eq(households.id, home.id));
      // A lost answer is asked for again.
      if (row && !row.closedAt) return;
      const { rows } = await db.execute<{ done: boolean }>(
        sql`select app.reopen_household(${home.id}) as done`,
      );
      if (!rows[0]?.done) throw new Refusal("not_found");
    },
  );
}
