import { addDays, type Day } from "@app/contract";
import { Button, ButtonLink, DateCard, DateShelf, type ItemName, Scene, SoftCard, useMessage } from "@app/ui";
import { Link, useRouteContext } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { Heading, PageTitle } from "../page.tsx";
import { useTour } from "../parts/tour.tsx";
import { todayAt, homeZone, useWords } from "../say.ts";

type Name = "electricity" | "water" | "internet" | "motorcycle" | "air-conditioner" | "property-tax";
// The days count from today, so that the example never gets old.
const first = { name: "electricity", item: "electricity", inDays: 2, amount: 412_000 } as const;
const coming: { name: Name; item: ItemName; inDays: number }[] = [
  { name: "water", item: "water", inDays: 5 },
  { name: "internet", item: "router", inDays: 9 },
  { name: "air-conditioner", item: "air-conditioner", inDays: 16 },
];
const later: { name: Name; item: ItemName; inDays: number }[] = [
  { name: "motorcycle", item: "scooter", inDays: 74 },
  { name: "property-tax", item: "receipt", inDays: 131 },
];

/** A made-up home for whoever only wants to look, also before they sign in. All of it stands in this file. */
export function Example() {
  const t = useTranslations("example");
  const overview = useTranslations("overview");
  const tourWords = useTranslations("tour");
  const names = useTranslations("add.names");
  const pay = useTranslations("pay.finish");
  const words = useWords();
  const say = useMessage();
  const { session } = useRouteContext({ from: "__root__" });
  const { tour, start } = useTour("example");
  const today = todayAt(homeZone());
  const dayOf = ({ inDays }: { inDays: number }): Day => addDays(today, inDays);
  const press = () => say({ text: t("pressed") });
  const card = <button type="button" onClick={press} />;
  const when = words.when({ day: dayOf(first), mode: "fixed", template: null }, today);

  return (
    <div className="grid gap-6 md:gap-8">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card bg-raised p-3.5">
        <p className="flex-[1_1_16rem]">{t("notice")}</p>
        <Button look="quiet" onClick={start}>
          {tourWords("start")}
        </Button>
      </div>
      <div data-tour="first">
        <Scene
          item={first.item}
          title={<PageTitle title={overview("lead", { thing: names(first.name), when })} />}
          detail={words.money(first.amount)}
          actions={
            <Button look="scene" onClick={press}>
              {pay("bill")}
            </Button>
          }
        />
      </div>
      <section data-tour="next" className="grid gap-3">
        <Heading>{overview("next")}</Heading>
        <DateShelf label={overview("next")}>
          {coming.map((one) => (
            <DateCard
              key={one.name}
              item={one.item}
              name={names(one.name)}
              number={Number(dayOf(one).slice(8))}
              unit={words.month(dayOf(one))}
              link={card}
            />
          ))}
        </DateShelf>
      </section>
      <section className="grid gap-3">
        <Heading>{overview("later")}</Heading>
        <ul className="grid list-none grid-cols-2 gap-3 md:grid-cols-4">
          {later.map((one) => (
            <SoftCard
              key={one.name}
              item={one.item}
              name={names(one.name)}
              detail={words.shortDay(dayOf(one))}
              link={card}
            />
          ))}
        </ul>
      </section>
      <div>
        <span data-tour="own" className="inline-block">
          <ButtonLink icon="plus" link={<Link to={session ? "/add" : "/sign-in"} />}>
            {t("own")}
          </ButtonLink>
        </span>
      </div>
      {tour}
    </div>
  );
}
