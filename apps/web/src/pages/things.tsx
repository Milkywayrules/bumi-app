import type { DueDate, Member, Thing } from "@app/contract";
import { BillRow, Button, ButtonLink, itemOf, MoneyPanel } from "@app/ui";
import { Link, useLoaderData } from "@tanstack/react-router";
import { useFormatter, useTranslations } from "use-intl";
import type { Placed } from "../api.ts";
import { Heading, Page } from "../page.tsx";
import { hasRules, useDateName, useFinishLabel, wayOf } from "../parts/date-name.ts";
import { useHouseholds } from "../parts/household.ts";
import { usePay } from "../parts/pay.tsx";
import { usePrivate } from "../parts/private.ts";
import { useToThing } from "../parts/to-thing.tsx";
import type { HomeDate, Together } from "../parts/together.ts";
import { askedFor, isLate, isOver, useWords } from "../say.ts";

export function Things() {
  const t = useTranslations("things");
  const add = useTranslations("overview")("addMore");
  const data = useLoaderData({ from: "/inside/things" });
  const things = data?.all.filter(({ archivedAt }) => archivedAt === null) ?? [];
  const archived = data?.all.filter(({ archivedAt }) => archivedAt !== null) ?? [];
  return (
    <Page title={t("title")}>
      {data && things.length > 0 ? (
        <List {...data} all={things} />
      ) : (
        <p className="mt-4 text-ink-quiet">{t("none")}</p>
      )}
      <div className="mt-6">
        <ButtonLink look="quiet" icon="plus" link={<Link to="/add" />}>
          {add}
        </ButtonLink>
      </div>
      {archived.length > 0 && <Archive things={archived} />}
    </Page>
  );
}

/** What nobody is reminded of any more. The payments, proofs and notes are still there to look at. */
function Archive({ things }: { things: Placed<Thing>[] }) {
  const t = useTranslations("things");
  const { labelOf } = usePrivate();
  const linkTo = useToThing();
  return (
    <section className="mt-8 grid gap-3">
      <Heading>{t("archive")}</Heading>
      <ul className="grid list-none gap-2">
        {things
          .toSorted((a, b) => a.name.localeCompare(b.name))
          .map((thing) => (
            <BillRow
              key={thing.id}
              item={itemOf(thing)}
              name={thing.name}
              detail={t("archived")}
              onlyMe={labelOf(thing.homeId)}
              link={linkTo(thing.homeId, thing.id)}
            />
          ))}
      </ul>
    </section>
  );
}

type Data = { all: Placed<Thing>[]; overview: Together; dates: HomeDate[]; members: Member[] };

function List({ all, overview, dates, members }: Data) {
  const t = useTranslations("things");
  const words = useWords();
  const { days, late, needsDate, soon } = overview;
  const pay = usePay({ days, householdOf: useHouseholds(members) });
  const { labelOf } = usePrivate();
  const linkTo = useToThing();
  const finishLabel = useFinishLabel();

  // The earliest date of each thing. What is far beyond the first dates has none here, which is rare.
  const first = new Map<string, HomeDate>();
  for (const date of [...late, ...needsDate, ...dates])
    if (!first.has(date.thing.id)) first.set(date.thing.id, date);
  const dayOf = ({ id }: Thing) => first.get(id)?.day ?? "9999";
  const sorted = all.toSorted((a, b) => dayOf(a).localeCompare(dayOf(b)) || a.name.localeCompare(b.name));

  return (
    <div className="mt-5 grid items-start gap-5 md:grid-cols-[1fr_1.4fr]">
      <Money dates={[...late, ...soon]} />
      <ul className="grid list-none gap-2">
        {sorted.map((thing) => {
          const date = first.get(thing.id);
          const amount = date ? askedFor(date) : null;
          const today = days[thing.homeId]!;
          return (
            <BillRow
              key={thing.id}
              item={itemOf(thing)}
              name={thing.name}
              detail={
                date
                  ? hasRules(thing)
                    ? `${date.schedule.title}, ${words.when(date, today)}`
                    : words.when(date, today)
                  : t("noDate")
              }
              state={date && isLate(date, today) ? "late" : undefined}
              {...(amount !== null && { amount: words.money(amount) })}
              onlyMe={labelOf(thing.homeId)}
              link={linkTo(thing.homeId, thing.id)}
              action={
                date &&
                isOver(date, today) && (
                  <Button look="quiet" wide onClick={() => pay.ask(date)}>
                    {finishLabel(date)}
                  </Button>
                )
              }
            />
          );
        })}
      </ul>
      {pay.dialog}
    </div>
  );
}

const mostParts = 6;
const mostNames = 3;
const sum = (parts: { share: number }[]) => parts.reduce((total, { share }) => total + share, 0);

/** What to set aside, and what for. A part of the sum that nobody knows is said, and never guessed. */
function Money({ dates }: { dates: DueDate[] }) {
  const t = useTranslations("things");
  const words = useWords();
  const format = useFormatter();
  const nameOf = useDateName();
  const known = new Map<
    string,
    { key: string; name: string; times: number; share: number; item: ReturnType<typeof itemOf> }
  >();
  const unknown = new Map<string, string>();
  for (const date of dates) {
    const amount = askedFor(date);
    // Nobody can say before what new oil will cost, so that is no bill without an amount.
    if (amount === null && !["work", "ends"].includes(wayOf(date.schedule)))
      unknown.set(date.schedule.id, nameOf(date));
    if (!amount) continue;
    const { id } = date.schedule;
    const name = nameOf(date);
    const before = known.get(id) ?? { share: 0, times: 0 };
    const [share, times] = [before.share + amount, before.times + 1];
    known.set(id, { key: id, name, times, share, item: itemOf(date.thing) });
  }
  // A late month and the next one are both in the sum, so the names say so.
  const sorted = [...known.values()]
    .map(({ name, times, ...rest }) => ({ ...rest, name: times > 1 ? `${name} (${times}×)` : name }))
    .toSorted((a, b) => b.share - a.share);
  const rest = sorted.slice(mostParts);
  const parts = [
    ...sorted.slice(0, mostParts),
    ...(rest.length > 0 ? [{ key: "rest", name: t("rest"), share: sum(rest) }] : []),
  ];
  if (sorted.length + unknown.size === 0) return null;
  return (
    <div className="grid gap-2 md:sticky md:top-5">
      {sorted.length > 0 && (
        <MoneyPanel title={t("toSetAside")} total={words.money(sum(sorted))} parts={parts} />
      )}
      {unknown.size > 0 && (
        <p className="text-ink-quiet">
          {unknown.size <= mostNames
            ? t("unknownNames", { names: format.list(unknown.values(), { type: "conjunction" }) })
            : t("unknown", { count: unknown.size })}
        </p>
      )}
    </div>
  );
}
