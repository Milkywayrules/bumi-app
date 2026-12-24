import { changeMe, me } from "@app/contract";
import { eq, sql } from "drizzle-orm";
import type { Pool } from "pg";
import type { z } from "zod";
import { asPerson, type Db } from "../db/as-person.ts";
import { people, personSettings } from "../db/tables.ts";
import type { commands, Person } from "../http/command.ts";

export function meCommands({ forPerson }: ReturnType<typeof commands>, web: Pool) {
  // The page asks this at every start, so it is also the sign that an owner is still around.
  forPerson({ method: "get", path: "/api/v1/me", name: "getMe", answer: me }, (person) =>
    asPerson(web, person.id, async (db) => {
      await db.execute(sql`select app.i_am_here()`);
      return readMe(db, person);
    }),
  );

  forPerson(
    { method: "patch", path: "/api/v1/me", name: "changeMe", body: changeMe, answer: me },
    (person, { body: { name, ...settings } }) =>
      asPerson(web, person.id, async (db) => {
        if (name !== undefined) await db.update(people).set({ name }).where(eq(people.id, person.id));
        if (Object.values(settings).some((value) => value !== undefined))
          await db.update(personSettings).set(settings).where(eq(personSettings.personId, person.id));
        return readMe(db, person);
      }),
  );
}

async function readMe(db: Db, person: Person): Promise<z.input<typeof me>> {
  const [row] = await db
    .select({
      id: people.id,
      name: people.name,
      locale: personSettings.locale,
      timeZone: personSettings.timeZone,
      remindAt: personSettings.remindAt,
      iconPack: personSettings.iconPack,
    })
    .from(people)
    .innerJoin(personSettings, eq(personSettings.personId, people.id))
    .where(eq(people.id, person.id));
  // PostgreSQL adds the seconds.
  return { ...row!, remindAt: row!.remindAt.slice(0, 5), email: person.email };
}
