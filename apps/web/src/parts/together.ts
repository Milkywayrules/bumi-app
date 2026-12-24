import type { Day, DueDate } from "@app/contract";
import { api, type Placed } from "../api.ts";
import { todayIn } from "../say.ts";
import type { Session } from "../session.ts";

export type HomeDate = Placed<DueDate>;
export type Together = {
  today: Day;
  /** The day at each place, by the id of the home. */
  days: Record<string, Day>;
  late: HomeDate[];
  needsDate: HomeDate[];
  soon: HomeDate[];
  next: HomeDate | null;
};

export const byDay = (a: HomeDate, b: HomeDate) => (a.day ?? "").localeCompare(b.day ?? "");

/** Asks the same of every place that the lists show, and puts the answers into one list. */
export const fromAll = async <Item>(
  { places }: Session,
  ask: (homeId: string, today: Day) => Promise<Item[]>,
) => (await Promise.all(places.map((place) => ask(place.id, todayIn(place))))).flat();

/** What needs attention at home and in the private space, as one. Null for somebody who has neither. */
export async function overviewOfAll({ places }: Session): Promise<Together | null> {
  const all = await Promise.all(places.map(({ id }) => api.overview(id)));
  if (!all[0]) return null;
  return {
    today: all[0].today,
    days: Object.fromEntries(places.map(({ id }, at) => [id, all[at]!.today])),
    late: all.flatMap(({ late }) => late).toSorted(byDay),
    needsDate: all.flatMap(({ needsDate }) => needsDate),
    soon: all.flatMap(({ soon }) => soon).toSorted(byDay),
    next: all.flatMap(({ next }) => next ?? []).toSorted(byDay)[0] ?? null,
  };
}
