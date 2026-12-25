import type { DueDate, Entry, Schedule, Thing } from "@app/contract";
import { clean, codeOf } from "./print.ts";
import { Stop } from "./stop.ts";
import { t } from "./words.ts";

type Named = { ids: string[]; name: string; row: string[] };

/** What somebody means with an id, the code behind a line, a name, or a part of it. */
function match<Item>(items: Item[], which: string, named: (item: Item) => Named): Item[] {
  const wanted = which.trim().toLowerCase();
  const all = items.map((item) => ({ item, ...named(item) }));
  const ways = [
    all.filter(({ ids }) => ids.includes(wanted)),
    all.filter(({ ids }) => /^[\da-f]{6}$/.test(wanted) && ids.some((id) => id.endsWith(wanted))),
    all.filter(({ name }) => wanted !== "" && name.toLowerCase() === wanted),
    all.filter(({ name }) => wanted !== "" && name.toLowerCase().includes(wanted)),
  ];
  return (ways.find((found) => found.length > 0) ?? []).map(({ item }) => item);
}

/** Never guesses between two, because the next step can write something. */
function onlyOne<Item>(found: Item[], which: string, named: (item: Item) => Named): Item {
  if (found.length === 0) throw new Stop("notFound", t("noMatch", { which }));
  if (found.length > 1)
    throw new Several(
      which,
      found.map((item) => named(item).row),
    );
  return found[0]!;
}

/** The lines to choose from go to the person, and not into the result. */
export class Several extends Stop {
  rows: string[][];
  constructor(which: string, rows: string[][]) {
    super("wrongUse", t("manyMatch", { which }));
    this.rows = rows;
  }
}

const ofThing = (thing: Pick<Thing, "id" | "name">): Named => ({
  ids: [thing.id],
  name: thing.name,
  row: [thing.name, codeOf(thing)],
});
export const oneThing = <Item extends Pick<Thing, "id" | "name">>(items: Item[], which: string): Item =>
  onlyOne(match(items, which, ofThing), which, ofThing);

const ofSchedule = (one: Pick<Schedule, "id" | "title">): Named => ({
  ids: [one.id],
  name: one.title,
  row: [one.title, codeOf(one)],
});
export const oneSchedule = <Item extends Pick<Schedule, "id" | "title">>(
  items: Item[],
  which: string,
): Item => onlyOne(match(items, which, ofSchedule), which, ofSchedule);
/** An entry has no name, so only its code tells which one it is. */
const ofEntry = (one: Entry): Named => ({
  ids: [one.id],
  name: "",
  row: [one.content.happenedOn, codeOf(one)],
});
export const oneEntry = (items: Entry[], which: string): Entry =>
  onlyOne(match(items, which, ofEntry), which, ofEntry);

type Row = { thing: Pick<Thing, "id" | "name">; date: DueDate | null };
const rowOf = ({ thing, date }: Row) =>
  date
    ? [date.day ?? "-", thing.name, date.schedule.title, codeOf(date)]
    : ["-", thing.name, t("nothingOpen"), codeOf(thing)];

/**
 * The open date that somebody means. With several of the same bill it is the oldest, as people pay them. A
 * thing without an open date counts too, so that its name never leads to another one.
 */
export function oneDate(
  dates: DueDate[],
  things: Thing[],
  which: string,
): { date: DueDate; byCode: boolean } {
  const wanted = which.trim().toLowerCase();
  const sorted = dates.toSorted((a, b) => (a.day ?? "9999").localeCompare(b.day ?? "9999"));
  const isCode = ({ id }: { id: string }) =>
    id === wanted || (/^[\da-f]{6}$/.test(wanted) && id.endsWith(wanted));
  const thisDate = sorted.filter(isCode);
  if (thisDate.length === 1) return { date: thisDate[0]!, byCode: true };

  const oldest = sorted.filter(
    (date, i) => sorted.findIndex((one) => one.schedule.id === date.schedule.id) === i,
  );
  const rows: Row[] = things.flatMap((thing): Row[] => {
    const own = oldest.filter((date) => date.thing.id === thing.id);
    return own.length > 0 ? own.map((date) => ({ thing, date })) : [{ thing, date: null }];
  });
  const nameOf = ({ thing }: Row) => thing.name.toLowerCase();
  const isHere = new Set(things.filter(({ archivedAt }) => !archivedAt).map(({ id }) => id));
  const ways = [
    rows.filter(({ thing, date }) => isCode(thing) || (date && isCode(date.schedule))),
    rows.filter((row) => isHere.has(row.thing.id) && nameOf(row) === wanted),
    rows.filter((row) => nameOf(row) === wanted),
    // Such as "cuci avanza" or "avanza cuci". The names and what has to be done count alike.
    rows.filter((row) => {
      const title = row.date?.schedule.title.toLowerCase() ?? "";
      const said = [`${title} ${nameOf(row)}`, `${nameOf(row)} ${title}`];
      return wanted !== "" && isHere.has(row.thing.id) && said.some((one) => one.includes(wanted));
    }),
  ];
  const found = ways.find((some) => some.length > 0) ?? [];
  if (found.length === 0) throw new Stop("notFound", t("noMatch", { which }));
  if (found.length > 1) throw new Several(which, found.map(rowOf));
  const [{ thing, date }] = found as [Row];
  if (!date) throw new Stop("notFound", `${clean(thing.name)}: ${t("nothingOpen")}`);
  return { date, byCode: false };
}
