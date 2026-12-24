import { type DueDate, daysBetween, type Member, type Overview } from "@app/contract";
import { Button, ButtonLink, DateCard, DateShelf, Icon, itemOf, Scene, SoftCard } from "@app/ui";
import { Link, useLoaderData, useRouteContext } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { Heading, Page, PageTitle } from "../page.tsx";
import { ChooseBill } from "../parts/choose-bill.tsx";
import { Claim } from "../parts/claim.tsx";
import { useHousehold } from "../parts/household.ts";
import { usePay } from "../parts/pay.tsx";
import { Waiting } from "../parts/waiting.tsx";
import { askedFor, isLate, soonDays, useWords } from "../say.ts";
import { Start } from "./start.tsx";

export function Home() {
  const waitingTitle = useTranslations("join")("waiting");
  const { session } = useRouteContext({ from: "__root__" });
  const data = useLoaderData({ from: "/" });
  if (!session) return <Start />;
  if (!data?.overview || !session.home) {
    const { waiting, me } = session;
    if (waiting.length > 0)
      return (
        <Page title={waitingTitle}>
          <div className="mt-4 max-w-lg">
            <Waiting personId={me.id} homes={waiting} />
          </div>
          <p className="mt-6">
            <ToReminders unread={data?.unread ?? 0} />
          </p>
        </Page>
      );
    return <FirstBill isFirst unread={data?.unread ?? 0} />;
  }
  const { late, needsDate, soon, next } = data.overview;
  if (!next && late.length + needsDate.length + soon.length === 0)
    return <FirstBill isFirst={false} unread={data.unread} />;
  return (
    <Attention
      homeId={session.home.id}
      overview={data.overview}
      members={data.members}
      unread={data.unread}
    />
  );
}

function FirstBill({ isFirst, unread }: { isFirst: boolean; unread: number }) {
  const t = useTranslations("overview");
  return (
    <Page title={t(isFirst ? "first" : "empty")}>
      <p className="mt-3 text-lg text-ink-quiet">{t(isFirst ? "firstText" : "emptyText")}</p>
      <ChooseBill />
      {/* Somebody who was removed from their only home finds the reason here. */}
      {unread > 0 && (
        <p className="mt-6">
          <ToReminders unread={unread} />
        </p>
      )}
    </Page>
  );
}

function ToReminders({ unread }: { unread: number }) {
  const t = useTranslations("overview");
  return (
    <Link to="/reminders" className="inline-flex min-h-12 items-center gap-2 font-bold underline">
      <Icon name="bell" />
      {t("reminders", { count: unread })}
    </Link>
  );
}

function Attention({
  homeId,
  overview,
  members,
  unread,
}: {
  homeId: string;
  overview: Overview;
  members: Member[];
  unread: number;
}) {
  const t = useTranslations("overview");
  const menu = useTranslations("menu");
  const words = useWords();
  const { today, late, needsDate, soon, next } = overview;
  const household = useHousehold(members);
  const pay = usePay({ homeId, today, household });

  const nearest = late[0] ?? soon[0] ?? needsDate[0] ?? next!;
  const isNear = nearest.day !== null && daysBetween(today, nearest.day) <= soonDays;
  const coming = [...late, ...soon].filter((date) => date !== nearest);
  // Not the same bill again, one month later.
  const far = next && ![nearest, ...coming].some(({ thing: { id } }) => id === next.thing.id) ? next : null;
  const amount = askedFor(nearest);
  const thing = nearest.thing.name;
  const lead =
    isNear || nearest.day === null ? t("lead", { thing, when: words.when(nearest.day, today) }) : t("clear");
  const toThing = <Link to="/things/$thingId" params={{ thingId: nearest.thing.id }} />;

  return (
    <div className="grid gap-8">
      <Scene
        item={itemOf(nearest.thing)}
        title={<PageTitle title={lead} tab={menu("home")} />}
        detail={[
          !isNear && nearest.day !== null
            ? t("clearText", { thing, day: words.day(nearest.day) })
            : amount === null
              ? nearest.schedule.title
              : t("asks", { title: nearest.schedule.title, amount: words.money(amount) }),
          isNear && household.several && household.whoFor(nearest),
        ]
          .filter(Boolean)
          .join(". ")}
        actions={
          isNear ? (
            <>
              <Button look="scene" onClick={() => pay.ask(nearest)}>
                {t("paid")}
              </Button>
              <Claim homeId={homeId} date={nearest} household={household} look="scene-quiet" />
              <ButtonLink look="scene-quiet" link={toThing}>
                {t("details")}
              </ButtonLink>
            </>
          ) : (
            <ButtonLink look="scene" link={toThing}>
              {t("details")}
            </ButtonLink>
          )
        }
      />
      <p className="-my-3">
        <ToReminders unread={unread} />
      </p>
      {coming.length > 0 && (
        <section className="grid gap-3">
          <Heading>{t("next")}</Heading>
          <DateShelf label={t("next")}>
            {coming.map((date) => (
              <ShelfCard key={date.id} date={date} late={isLate(date, today)} />
            ))}
          </DateShelf>
        </section>
      )}
      <section className="grid gap-3">
        {far && (
          <>
            <Heading>{t("later")}</Heading>
            <ul className="grid list-none grid-cols-2 gap-3 md:grid-cols-4">
              <SoftCard
                item={itemOf(far.thing)}
                name={far.thing.name}
                detail={words.shortDay(far.day!)}
                link={<Link to="/things/$thingId" params={{ thingId: far.thing.id }} />}
              />
            </ul>
          </>
        )}
        <div>
          <ButtonLink look="quiet" icon="plus" link={<Link to="/add" />}>
            {t("addMore")}
          </ButtonLink>
        </div>
      </section>
      {pay.dialog}
    </div>
  );
}

function ShelfCard({ date: { thing, day }, late }: { date: DueDate; late: boolean }) {
  const t = useTranslations("overview");
  const words = useWords();
  return (
    <DateCard
      item={itemOf(thing)}
      name={thing.name}
      number={Number(day!.slice(8))}
      unit={late ? `${words.month(day!)}, ${t("late").toLowerCase()}` : words.month(day!)}
      link={<Link to="/things/$thingId" params={{ thingId: thing.id }} />}
    />
  );
}
