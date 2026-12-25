import { byTheRules } from "../http/refusal.ts";
import { goingAway } from "@app/contract";
import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import { asPerson } from "../db/as-person.ts";
import type { commands } from "../http/command.ts";
import type { MustBeFresh } from "./sign-in.ts";

/** The end of an account. It has no 30 days, so the page first shows what goes with it. */
export function accountCommands(
  { forPerson }: ReturnType<typeof commands>,
  { web, auth }: { web: Pool; auth: Pool },
  mustBeFresh: MustBeFresh,
) {
  forPerson(
    { method: "get", path: "/api/v1/me/delete", name: "readGoingAway", answer: goingAway },
    (person) =>
      asPerson(web, person.id, async (db) => {
        const { rows } = await db.execute<{ id: string; name: string; ending: string }>(
          sql`select id, name, ending from app.homes_without_me()`,
        );
        return goingAway.parse({ homes: rows });
      }),
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/me/delete",
      name: "deleteMe",
      refuses: ["last_owner", "fresh_code_needed"],
    },
    async (person) => {
      await mustBeFresh(person);
      await asPerson(web, person.id, (db) => byTheRules(db.execute(sql`select app.erase_me()`)));
      // Every device is out with it, and the address is free for a new account. When this breaks, a second
      // try does it, or the worker.
      await auth.query('delete from auth."user" where id = $1', [person.id]);
    },
  );
}
