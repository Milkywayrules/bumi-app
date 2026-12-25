import type { DueDate, Thing } from "@app/contract";
import { codeOf } from "./print.ts";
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
    all.filter(({ name }) => name.toLowerCase() === wanted),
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

const ofDate = (date: DueDate): Named => ({
  ids: [date.id, date.thing.id],
  name: date.thing.name,
  row: [date.day ?? "", date.thing.name, date.schedule.title, codeOf(date)],
});
/** Such as "ganti oli avanza", for a thing with several dates. */
const withTitle = (date: DueDate): Named => ({
  ...ofDate(date),
  name: `${date.schedule.title} ${date.thing.name}`,
});

/** With several open dates of the same bill it is the oldest, as people pay them. */
export function oneDate(dates: DueDate[], which: string): DueDate {
  const sorted = dates.toSorted((a, b) => (a.day ?? "9999").localeCompare(b.day ?? "9999"));
  const byName = match(sorted, which, ofDate);
  const found = byName.length > 0 ? byName : match(sorted, which, withTitle);
  const first = found.filter(
    (date, i) => found.findIndex((one) => one.schedule.id === date.schedule.id) === i,
  );
  return onlyOne(first, which, ofDate);
}
