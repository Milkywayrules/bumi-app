import {
  changeMe,
  type LogoExtra,
  logoExtraNames,
  logoExtrasOn,
  logoLook,
  me,
  officialLogo,
  tourAnswer,
} from "@app/contract";
import { eq, sql } from "drizzle-orm";
import type { Pool } from "pg";
import type { z } from "zod";
import { asPerson, type Db } from "../db/as-person.ts";
import { people, personSettings } from "../db/tables.ts";
import type { commands, Person } from "../http/command.ts";
import { Refusal } from "../http/refusal.ts";
import { dayIn } from "../time.ts";

export function meCommands({ forPerson }: ReturnType<typeof commands>, web: Pool, now: () => Date) {
  // The page asks this at every start, so it is also the sign that an owner is still around.
  forPerson({ method: "get", path: "/api/v1/me", name: "getMe", answer: me }, (person) =>
    asPerson(web, person.id, async (db) => {
      await db.execute(sql`select app.i_am_here()`);
      return readMe(db, person, now());
    }),
  );

  forPerson(
    { method: "patch", path: "/api/v1/me", name: "changeMe", body: changeMe, answer: me },
    (person, { body: { name, logoExtra, ...settings } }) =>
      asPerson(web, person.id, async (db) => {
        if (name !== undefined) await db.update(people).set({ name }).where(eq(people.id, person.id));
        if (Object.values(settings).some((value) => value !== undefined))
          await db.update(personSettings).set(settings).where(eq(personSettings.personId, person.id));
        if (logoExtra !== undefined) await wear(db, person, logoExtra, now());
        return readMe(db, person, now());
      }),
  );
}

/** Only in the days around its event, and it ends by itself. */
async function wear(db: Db, person: Person, extra: LogoExtra | null, now: Date) {
  const mine = eq(personSettings.personId, person.id);
  const [row] = await db.select({ timeZone: personSettings.timeZone }).from(personSettings).where(mine);
  const offered = logoExtrasOn(dayIn(row!.timeZone, now)).find((one) => one.extra === extra);
  if (extra !== null && !offered)
    throw new Refusal("invalid", { fields: [{ path: "logoExtra", code: "not_an_option" }] });
  await db
    .update(personSettings)
    .set({ logoExtra: extra, logoExtraUntil: offered?.until ?? null })
    .where(mine);
}

async function readMe(db: Db, person: Person, now: Date): Promise<z.input<typeof me>> {
  const [row] = await db
    .select({
      id: people.id,
      name: people.name,
      locale: personSettings.locale,
      timeZone: personSettings.timeZone,
      remindAt: personSettings.remindAt,
      iconPack: personSettings.iconPack,
      logo: personSettings.logo,
      logoExtra: personSettings.logoExtra,
      logoExtraUntil: personSettings.logoExtraUntil,
      tour: personSettings.tour,
    })
    .from(people)
    .innerJoin(personSettings, eq(personSettings.personId, people.id))
    .where(eq(people.id, person.id));
  const { logo, logoExtra, logoExtraUntil, remindAt, tour, ...rest } = row!;
  const isOver = logoExtraUntil === null || logoExtraUntil < dayIn(rest.timeZone, now);
  return {
    ...rest,
    remindAt: remindAt.slice(0, 5), // PostgreSQL adds the seconds
    email: person.email,
    // An older server can meet a name that only the newer one knows.
    logo: logoLook.safeParse(logo).data ?? officialLogo,
    // The database starts with an empty object.
    tour: tourAnswer.safeParse(tour).data ?? null,
    logoExtra: isOver ? null : (logoExtraNames.find((name) => name === logoExtra) ?? null),
  };
}
