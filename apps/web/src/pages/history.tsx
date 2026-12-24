import { brand, type Change, type Member } from "@app/contract";
import { Button } from "@app/ui";
import { useLoaderData, useRouteContext } from "@tanstack/react-router";
import { useState } from "react";
import { useFormatter, useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading, Page } from "../page.tsx";
import { useHousehold } from "../parts/household.ts";
import { homeZone, phoneZone, todayAt, useWords } from "../say.ts";
import { Trouble, useSave, useWork } from "../work.tsx";

type ChangePage = { items: Change[]; next: string | null };

/** Everything that people did at home, with a way back from their last steps. */
export function History() {
  const { session } = useRouteContext({ from: "/inside" });
  const { first, members } = useLoaderData({ from: "/inside/settings/history" });
  const home = session.home!; // The route sends away somebody without a home.
  return <List key={home.id} homeId={home.id} homeName={home.name} first={first} members={members} />;
}

function List({
  homeId,
  homeName,
  first,
  members,
}: {
  homeId: string;
  homeName: string;
  first: ChangePage;
  members: Member[];
}) {
  const t = useTranslations("history");
  const words = useWords();
  // What was fetched after the first page. A change starts again from the first page.
  const [older, setOlder] = useState<{ after: ChangePage; items: Change[]; next: string | null } | null>(
    null,
  );
  const { busy, problem, run } = useWork();
  const more = older?.after === first ? older : { items: [], next: first.next };
  const zone = phoneZone() ?? homeZone();
  const days = Map.groupBy([...first.items, ...more.items], ({ at }) => todayAt(zone, new Date(at)));
  return (
    <Page title={t("title")}>
      <p className="mt-3 text-lg text-ink-quiet">{homeName}</p>
      <div className="mt-6 grid max-w-2xl gap-8">
        {[...days].map(([day, changes]) => (
          <section key={day} className="grid gap-3">
            <Heading>{words.day(day)}</Heading>
            <ul className="grid list-none gap-2">
              {changes.map((change) => (
                <Row key={change.id} homeId={homeId} change={change} members={members} zone={zone} />
              ))}
            </ul>
          </section>
        ))}
        <Trouble problem={problem} />
        {more.next !== null && (
          <div>
            <Button
              look="quiet"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const page = await api.history(homeId, more.next!);
                  setOlder({ after: first, items: [...more.items, ...page.items], next: page.next });
                })
              }
            >
              {t("more")}
            </Button>
          </div>
        )}
      </div>
    </Page>
  );
}

function Row({
  homeId,
  change,
  members,
  zone,
}: {
  homeId: string;
  change: Change;
  members: Member[];
  zone: string;
}) {
  const t = useTranslations("history");
  const app = useTranslations("app");
  const words = useWords();
  const format = useFormatter();
  const { nameOf } = useHousehold(members);
  const { busy, save } = useSave({ inMessage: true });
  const { id, kind, at, personId, byAi, aboutId, thing, amountIdr, day, canUndo } = change;
  const person = personId === null ? brand.name : nameOf(personId);
  // Somebody who left does not leave "(moved out)".
  const about = members.find((one) => one.personId === aboutId)?.name ?? t("somebody");
  const values = {
    person,
    thing: thing?.name ?? "",
    about: aboutId !== null && kind === "in_charge_changed" ? nameOf(aboutId) : about,
    day: day === null ? "" : words.day(day),
  };
  const sentence =
    kind === "person_left"
      ? t(personId === aboutId ? "left" : "kinds.person_left", values)
      : kind === "in_charge_changed" && aboutId === null
        ? t("nobodyInCharge", values)
        : kind === "moved" && day === null
          ? t("movedBack", values)
          : kind === "snoozed" && day === null
            ? t("snoozeEnded", values)
            : t(`kinds.${kind}`, values);
  const details = [
    format.dateTime(new Date(at), { hour: "2-digit", minute: "2-digit", timeZone: zone }),
    amountIdr !== null && words.money(amountIdr),
    byAi && t("byAi"),
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card bg-raised p-3.5">
      <span className="grid flex-[1_1_9rem] leading-snug">
        <span id={`change-${id}`} className="font-semibold wrap-anywhere">
          {sentence}
        </span>
        <span className="text-ink-quiet">{details.join(", ")}</span>
      </span>
      {canUndo && (
        <Button
          look="quiet"
          disabled={busy}
          aria-describedby={`change-${id}`}
          onClick={() => void save(() => api.undo(homeId, id), app("undone"))}
        >
          {app("undo")}
        </Button>
      )}
    </li>
  );
}
