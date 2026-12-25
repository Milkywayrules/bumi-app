import { daysBetween, type Member } from "@app/contract";
import { Button, ButtonLink, DateCard, DateShelf, Icon, itemOf, Scene, SoftCard } from "@app/ui";
import { Link, useLoaderData, useRouteContext } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { Heading, Page, PageTitle } from "../page.tsx";
import { ChooseBill } from "../parts/choose-bill.tsx";
import { Claim } from "../parts/claim.tsx";
import { hasRules, useDateName, useFinishLabel } from "../parts/date-name.ts";
import { useHouseholds } from "../parts/household.ts";
import { usePay } from "../parts/pay.tsx";
import { useToThing } from "../parts/to-thing.tsx";
import type { HomeDate, Together } from "../parts/together.ts";
import { usePrivate } from "../parts/private.ts";
import { Waiting } from "../parts/waiting.tsx";
import { askedFor, isLate, isUrgent, soonDays, useWords } from "../say.ts";

export function Home() {
  const waitingTitle = useTranslations("join")("waiting");
  const { session } = useRouteContext({ from: "__root__" });
  const data = useLoaderData({ from: "/" });
  if (!session) return null; // signed out in this moment, and the next page is on its way
  const { waiting, me } = session;
  if (!data?.overview) {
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
    <div className="grid gap-8">
      {!session.home && waiting.length > 0 && <Waiting personId={me.id} homes={waiting} />}
      <Attention overview={data.overview} members={data.members} unread={data.unread} />
    </div>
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

function Attention({ overview, members, unread }: { overview: Together; members: Member[]; unread: number }) {
  const t = useTranslations("overview");
  const menu = useTranslations("menu");
  const words = useWords();
  const { days, late, needsDate, soon, next } = overview;
  const householdOf = useHouseholds(members);
  const pay = usePay({ days, householdOf });
  const { isPrivate, onlyMe } = usePrivate();
  const linkTo = useToThing();

  const waiting = [...late, ...soon];
  const nearest =
    waiting.find((date) => isUrgent(date, days[date.homeId]!)) ?? waiting[0] ?? needsDate[0] ?? next!;
  const today = days[nearest.homeId]!;
  const isNear = nearest.day !== null && daysBetween(today, nearest.day) <= soonDays;
  const coming = waiting.filter((date) => date !== nearest);
  // Not the same bill again, one month later.
  const far =
    next && ![nearest, ...coming].some(({ schedule: { id } }) => id === next.schedule.id) ? next : null;
  const amount = askedFor(nearest);
  const nameOf = useDateName();
  const finishLabel = useFinishLabel();
  const thing = nameOf(nearest);
  const lead =
    isNear || nearest.day === null ? t("lead", { thing, when: words.when(nearest, today) }) : t("clear");
  const toThing = linkTo(nearest.homeId, nearest.thing.id);
  const household = householdOf(nearest.homeId);

  return (
    <div className="grid gap-8">
      <Scene
        item={itemOf(nearest.thing)}
        title={<PageTitle title={lead} tab={menu("home")} />}
        detail={[
          !isNear && nearest.day !== null
            ? t("clearText", { thing, day: words.day(nearest.day) })
            : amount === null
              ? // The name of a date with its own rule says it already.
                !hasRules(nearest.thing) && nearest.schedule.title
              : t("asks", { title: nearest.schedule.title, amount: words.money(amount) }),
          isNear && household.several && household.whoFor(nearest),
          isPrivate(nearest.homeId) && onlyMe,
        ]
          .filter(Boolean)
          .join(". ")}
        actions={
          isNear ? (
            <>
              <Button look="scene" onClick={() => pay.ask(nearest)}>
                {finishLabel(nearest)}
              </Button>
              <Claim homeId={nearest.homeId} date={nearest} household={household} look="scene-quiet" />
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
              <ShelfCard key={date.id} date={date} late={isLate(date, days[date.homeId]!)} />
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
                name={nameOf(far)}
                detail={words.shortDay(far.day!)}
                link={linkTo(far.homeId, far.thing.id)}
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

function ShelfCard({ date, late }: { date: HomeDate; late: boolean }) {
  const { homeId, thing, day } = date;
  const nameOf = useDateName();
  const t = useTranslations("overview");
  const words = useWords();
  return (
    <DateCard
      item={itemOf(thing)}
      name={nameOf(date)}
      number={Number(day!.slice(8))}
      unit={late ? `${words.month(day!)}, ${t("late").toLowerCase()}` : words.month(day!)}
      link={useToThing()(homeId, thing.id)}
    />
  );
}
