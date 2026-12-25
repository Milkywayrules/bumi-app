import { daysBetween, type Entry, type File as Proof, type Schedule } from "@app/contract";
import { Button, Dialog, Icon, ItemPicture, itemOf, Status, useMessage } from "@app/ui";
import { useLoaderData, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useFormatter, useTranslations } from "use-intl";
import { addressOfProof, api, lastChange } from "../api.ts";
import { Heading, PageTitle } from "../page.tsx";
import { AddRuleDialog, missingRules } from "../parts/add-rule-dialog.tsx";
import { CardDialog } from "../parts/card-dialog.tsx";
import { DetailLine } from "../parts/detail-fields.tsx";
import { Claim } from "../parts/claim.tsx";
import { hasRules, useDateName, useFinishLabel } from "../parts/date-name.ts";
import { type Household, useHouseholds } from "../parts/household.ts";
import { EditDialog } from "../parts/edit-dialog.tsx";
import { NewDayDialog } from "../parts/new-day-dialog.tsx";
import { NoteDialog } from "../parts/note-dialog.tsx";
import { AddProof } from "../parts/pay-dialog.tsx";
import { usePay } from "../parts/pay.tsx";
import { usePrivate } from "../parts/private.ts";
import { Share } from "../parts/share.tsx";
import { ShiftDialog } from "../parts/shift-dialog.tsx";
import { useUndo } from "../parts/undo.ts";
import { RuleDates } from "../parts/rule-dates.tsx";
import { askedFor, isLate, soonDays, useWords } from "../say.ts";
import { Trouble, useSave, useWork } from "../work.tsx";

export function ThingPage() {
  const t = useTranslations("thing");
  const paper = useTranslations("pay");
  const vehicle = useTranslations("vehicle");
  const things = useTranslations("things");
  const words = useWords();
  const shown = useLoaderData({ from: "/inside/things/$thingId" });
  const { homeId, today, whole, dates, history, titles, members } = shown;
  const householdOf = useHouseholds(members);
  const household = householdOf(homeId);
  const pay = usePay({ days: { [homeId]: today }, householdOf });
  const onlyMe = usePrivate().labelOf(homeId);
  const nameOf = useDateName();
  const finishLabel = useFinishLabel();
  const isVehicle = whole.kind === "vehicle";
  const several = hasRules(whole);
  const [asking, setAsking] = useState<"edit" | "delete" | "shift" | "card" | "note" | "day" | "rule" | null>(
    null,
  );
  // Which date a dialog is about. A bill has only its next one.
  const [aboutId, setAboutId] = useState<string | null>(null);
  // Which rule the form changes. Null is the vehicle or the appliance itself.
  const [ruleId, setRuleId] = useState(several ? null : (whole.schedules[0]?.id ?? null));
  // News can arrive while somebody types. The form goes on from what it showed when it was opened.
  const [opened, setOpened] = useState(shown);
  const edited = asking === "edit" ? opened : shown;
  const item = itemOf(whole);
  const next = dates[0];
  const about = aboutId === null ? next : dates.find(({ id }) => id === aboutId);
  const amount = next ? askedFor(next) : null;
  const edit = (rule: string | null) => {
    setRuleId(rule);
    setOpened(shown);
    setAsking("edit");
  };
  const missing = missingRules(whole);
  const editedDate = edited.dates.find(({ schedule }) => schedule.id === ruleId);
  const editedRule = edited.whole.schedules.find(({ id }) => id === ruleId);
  // Right after a payment the button is for the next bill, and nobody should press it by habit.
  const isFar = Boolean(next?.day && daysBetween(today, next.day) > soonDays);

  return (
    <div className="grid gap-8 md:grid-cols-[1fr_20rem] md:gap-x-10">
      <header data-item={item} className="flex items-center gap-4 md:col-span-2">
        <span className="w-24 shrink-0 rounded-scene bg-tint p-1.5 md:w-32">
          <ItemPicture item={item} />
        </span>
        <div className="grid min-w-0 gap-1.5">
          <PageTitle title={whole.name} tab={things("title")} />
          <DetailLine details={whole.details} />
          {next && !several && (
            <Status state={isLate(next, today) ? "late" : "soon"}>{words.when(next, today)}</Status>
          )}
          {onlyMe && (
            <p className="inline-flex items-center gap-1.5 text-ink-quiet">
              <Icon name="lock" className="size-[1.1em]" />
              {onlyMe}
            </p>
          )}
        </div>
      </header>
      <section className="grid content-start gap-3">
        <Heading>{t("next")}</Heading>
        {next && several ? (
          <RuleDates
            homeId={homeId}
            today={today}
            dates={dates}
            province={whole.details.province}
            household={household}
            canShare={!onlyMe}
            onFinish={pay.ask}
            onAsk={(date, what) => {
              setAboutId(date.id);
              setAsking(what);
            }}
          />
        ) : next?.needsDate ? (
          <>
            <p>{paper("newDueMissing")}</p>
            <div>
              <Button onClick={() => setAsking("day")}>{paper("fillDue")}</Button>
            </div>
          </>
        ) : next ? (
          <>
            <p className="type-display type-figure text-4xl">
              {amount === null ? "" : words.money(amount)}
              {amount === null && <span className="text-2xl text-ink-quiet">{t("unknownAmount")}</span>}
            </p>
            {next.day && <p>{words.day(next.day)}</p>}
            {next.schedule.mode === "estimated" && <p className="text-ink-quiet">{t("estimate")}</p>}
            {next.paidIdr > 0 && <p>{t("paidPart", { amount: words.money(next.paidIdr) })}</p>}
            {household.several && household.whoFor(next) && <p>{household.whoFor(next)}</p>}
            {next.snoozedUntil && next.snoozedUntil > today && (
              <p>{t("snoozed", { day: words.day(next.snoozedUntil) })}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button look={isFar ? "quiet" : "main"} onClick={() => pay.ask(next)}>
                {finishLabel(next)}
              </Button>
              <Claim homeId={homeId} date={next} household={household} look="quiet" />
              {next.day && (
                <Button look="quiet" onClick={() => setAsking("shift")}>
                  {t("shift")}
                </Button>
              )}
              {/* What only this person sees does not go onto a card for others. */}
              {next.day && !onlyMe && (
                <Button look="quiet" onClick={() => setAsking("card")}>
                  {t("card")}
                </Button>
              )}
            </div>
          </>
        ) : (
          <p className="text-ink-quiet">{t("noNext")}</p>
        )}
      </section>
      <section className="grid content-start gap-3 md:row-span-2">
        <Heading>{t("reminders")}</Heading>
        <ul className="grid list-none gap-3">
          {whole.schedules.map((schedule) => (
            <Rule
              key={schedule.id}
              schedule={schedule}
              household={household}
              {...(several && { onEdit: () => edit(schedule.id) })}
            />
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          {missing.length > 0 && (
            <Button look="quiet" onClick={() => setAsking("rule")}>
              {vehicle("addRule")}
            </Button>
          )}
          <Button look="quiet" onClick={() => edit(several ? null : (whole.schedules[0]?.id ?? null))}>
            {several ? t("editTitle", { thing: whole.name }) : t("edit")}
          </Button>
        </div>
      </section>
      <div className="grid content-start gap-8">
        {isVehicle && (
          <section className="grid content-start gap-3">
            <Heading>{vehicle("lastKmTitle")}</Heading>
            <LastReading entries={history.items} />
            <div>
              <Button look="quiet" onClick={() => setAsking("note")}>
                {vehicle("note")}
              </Button>
            </div>
          </section>
        )}
        <History
          key={whole.id}
          homeId={homeId}
          thingId={whole.id}
          first={history}
          household={household}
          titles={titles}
        />
      </div>
      <div className="flex flex-wrap gap-2 md:col-span-2">
        <Share
          homeId={homeId}
          thing={whole}
          partPaid={dates.some(({ paidIdr, paidUnknown }) => paidIdr > 0 || paidUnknown > 0)}
        />
        <Button look="quiet" onClick={() => setAsking("delete")}>
          {t("deleteThing", { thing: whole.name })}
        </Button>
      </div>
      {pay.dialog}
      {about?.day && (
        <ShiftDialog
          key={`${about.id} ${about.version} ${today}`}
          homeId={homeId}
          today={today}
          date={about}
          repeats={about.schedule.mode !== "once"}
          several={household.several}
          open={asking === "shift"}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === "card" && about?.day && !onlyMe && (
        <CardDialog item={item} name={nameOf(about)} day={about.day} onClose={() => setAsking(null)} />
      )}
      {asking === "day" && about?.needsDate && (
        <NewDayDialog homeId={homeId} today={today} date={about} onClose={() => setAsking(null)} />
      )}
      {asking === "rule" && (
        <AddRuleDialog
          homeId={homeId}
          thing={whole}
          today={today}
          missing={missing}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === "note" && (
        <NoteDialog
          homeId={homeId}
          thing={whole}
          today={today}
          household={household}
          onClose={() => setAsking(null)}
        />
      )}
      <EditDialog
        // New values after every change, also one from somebody else.
        key={`${edited.whole.version} ${ruleId} ${editedRule?.version} ${editedDate?.version} ${editedDate?.day}`}
        homeId={homeId}
        from={edited}
        schedule={editedRule}
        next={editedDate}
        household={household}
        open={asking === "edit"}
        onOpenChange={(open) => setAsking(open ? "edit" : null)}
      />
      <Delete
        homeId={homeId}
        open={asking === "delete"}
        onOpenChange={(open) => setAsking(open ? "delete" : null)}
      />
    </div>
  );
}

function LastReading({ entries }: { entries: Entry[] }) {
  const t = useTranslations("vehicle");
  const words = useWords();
  const format = useFormatter();
  for (const { content } of entries)
    if ("odometerKm" in content && content.odometerKm !== null)
      return (
        <p>
          {t("lastRead", { km: format.number(content.odometerKm), day: words.shortDay(content.happenedOn) })}
        </p>
      );
  return <p className="text-ink-quiet">{t("noReading")}</p>;
}

function Rule({
  schedule,
  household,
  onEdit,
}: {
  schedule: Schedule;
  household: Household;
  onEdit?: () => void;
}) {
  const { rule, title, expectedIdr, assigneeId, backupId } = schedule;
  const t = useTranslations("thing");
  const charge = useTranslations("charge");
  const words = useWords();
  const format = useFormatter();
  const km =
    rule.mode === "from_completion" && rule.everyKm !== null ? format.number(rule.everyKm) : undefined;
  const time =
    rule.mode === "estimated"
      ? t("rule.estimated", { count: rule.everyN! })
      : rule.mode === "once" || rule.everyN === null || rule.everyUnit === null
        ? undefined
        : t(`rule.${rule.everyUnit}`, { count: rule.everyN });
  const often =
    time && km ? t("rule.orKm", { often: time, km }) : (time ?? (km ? t("rule.km", { km }) : t("rule.once")));
  return (
    <li>
      <p className="font-semibold">{title}</p>
      <p className="text-ink-quiet">
        {often}
        {expectedIdr !== null && `, ${t("usual", { amount: words.money(expectedIdr) })}`}
      </p>
      {assigneeId && <p>{charge("takesCare", { name: household.nameOf(assigneeId) })}</p>}
      {assigneeId && backupId && <p>{charge("isBackup", { name: household.nameOf(backupId) })}</p>}
      {onEdit && (
        <button
          type="button"
          aria-label={t("editTitle", { thing: title })}
          className="min-h-11 cursor-pointer font-semibold underline"
          onClick={onEdit}
        >
          {t("edit")}
        </button>
      )}
    </li>
  );
}

/** What each date was for, for a history with several rules. Empty for a bill. */
type Titles = ReadonlyMap<string, string>;
type HistoryPage = { items: Entry[]; next: string | null };

function History({
  homeId,
  thingId,
  first,
  household,
  titles,
}: {
  homeId: string;
  thingId: string;
  first: HistoryPage;
  household: Household;
  titles: Titles;
}) {
  const t = useTranslations("thing");
  // What was fetched after the first page. A change starts again from the first page.
  const [older, setOlder] = useState<{ after: HistoryPage; items: Entry[]; next: string | null } | null>(
    null,
  );
  const { busy, problem, run } = useWork();
  const more = older?.after === first ? older : { items: [], next: first.next };
  const entries = [...first.items, ...more.items];
  return (
    <section className="grid content-start gap-3">
      <Heading>{t("history")}</Heading>
      {entries.length === 0 && <p className="text-ink-quiet">{t("noHistory")}</p>}
      <ul className="list-none">
        {entries.map((entry) => (
          <Line key={entry.id} homeId={homeId} entry={entry} household={household} titles={titles} />
        ))}
      </ul>
      <Trouble problem={problem} />
      {more.next !== null && (
        <div>
          <Button
            look="quiet"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const page = await api.entries(homeId, thingId, more.next!);
                setOlder({ after: first, items: [...more.items, ...page.items], next: page.next });
              })
            }
          >
            {t("more")}
          </Button>
        </div>
      )}
    </section>
  );
}

function Line({
  homeId,
  entry,
  household,
  titles,
}: {
  homeId: string;
  entry: Entry;
  household: Household;
  titles: Titles;
}) {
  const t = useTranslations("thing");
  const vehicle = useTranslations("vehicle");
  const format = useFormatter();
  const addPhoto = useTranslations("pay")("addPhoto");
  const close = useTranslations("app")("close");
  const words = useWords();
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState<Proof | null>(null);
  const [open, setOpen] = useState(false);
  const { content, files } = entry;
  const amount = "amountIdr" in content ? content.amountIdr : undefined;
  const measured = [
    "litreMilli" in content &&
      content.litreMilli !== null &&
      vehicle("litresShort", { litres: format.number(content.litreMilli / 1000) }),
    "odometerKm" in content &&
      content.odometerKm !== null &&
      vehicle("kmShort", { km: format.number(content.odometerKm) }),
  ].filter(Boolean);
  const paidBy = household.several && "paidBy" in content ? content.paidBy : null;
  const day = words.shortDay(content.happenedOn);
  const link = "inline-flex min-h-11 cursor-pointer items-center gap-1.5 font-semibold underline";
  return (
    <li className="border-t border-hairline py-3">
      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span>
          <span className="font-semibold">
            {(entry.dateId !== null && titles.get(entry.dateId)) || t(`kinds.${content.kind}`)}
          </span>{" "}
          <span className="text-ink-quiet">
            {day}
            {paidBy && `, ${household.nameOf(paidBy)}`}
          </span>
        </span>
        {amount !== undefined && (
          <span className={amount === null ? "text-ink-quiet" : "type-figure font-bold"}>
            {amount === null ? t("noAmount") : words.money(amount)}
          </span>
        )}
      </p>
      {measured.length > 0 && <p>{measured.join(", ")}</p>}
      {content.note && <p className="wrap-anywhere">{content.note}</p>}
      <div className="flex flex-wrap gap-x-5">
        {files.map((file) => (
          <button
            key={file.id}
            type="button"
            className={link}
            onClick={() => {
              setShown(file);
              setOpen(true);
            }}
          >
            <Icon name="clip" />
            {t(file.mediaType === "application/pdf" ? "proofPdf" : "proof", { day })}
          </button>
        ))}
        {amount !== undefined && (
          <button type="button" className={link} onClick={() => setAdding(true)}>
            <Icon name="plus" />
            {addPhoto}
          </button>
        )}
      </div>
      <AddProof
        key={files.length} // empty again after each one
        homeId={homeId}
        entry={entry}
        open={adding}
        onOpenChange={setAdding}
      />
      <Dialog open={open} onOpenChange={setOpen} title={t("proofTitle", { day })} closeLabel={close}>
        {shown && <ProofBody homeId={homeId} proof={shown} day={day} onGone={() => setOpen(false)} />}
      </Dialog>
    </li>
  );
}

/** One proof, and the way to throw it away. A PDF never opens inside our page. */
function ProofBody({
  homeId,
  proof,
  day,
  onGone,
}: {
  homeId: string;
  proof: Proof;
  day: string;
  onGone: () => void;
}) {
  const t = useTranslations("thing");
  const undoOf = useUndo(homeId);
  const { busy, problem, run, show } = useSave({ onOld: onGone });
  const address = addressOfProof(homeId, proof.id);
  return (
    <div className="grid gap-4">
      {proof.mediaType === "application/pdf" ? (
        <a href={address} className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline">
          <Icon name="clip" />
          {t("download")}
        </a>
      ) : (
        <img
          src={address}
          alt={t("proofTitle", { day })}
          className="min-h-40 w-full rounded-card bg-sunken"
        />
      )}
      <Trouble problem={problem} />
      <div>
        <Button
          look="quiet"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await api.deleteFile(homeId, proof.id);
              const change = lastChange();
              await show(t("proofDeleted"), undoOf([change], t("proofRestored")));
              onGone();
            })
          }
        >
          {t("deleteProof")}
        </Button>
      </div>
    </div>
  );
}

type Asks = { homeId: string; open: boolean; onOpenChange: (open: boolean) => void };

function Delete({ homeId, open, onOpenChange }: Asks) {
  const t = useTranslations("thing");
  const app = useTranslations("app");
  const say = useMessage();
  const router = useRouter();
  const navigate = useNavigate();
  const { whole } = useLoaderData({ from: "/inside/things/$thingId" });
  const { busy, problem, run } = useWork({ onOld: () => onOpenChange(false) });
  const undoOf = useUndo(homeId);
  const { id, name: thing, version } = whole;

  const remove = () =>
    run(async () => {
      await api.deleteThing(homeId, id, version);
      const change = lastChange();
      await navigate({ to: "/things" });
      await router.invalidate();
      say({ text: t("deleted", { thing }), ...undoOf([change], t("restored", { thing })) });
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      title={t("deleteTitle", { thing })}
      description={t("deleteText")}
      closeLabel={app("close")}
    >
      <Trouble problem={problem} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void remove()}>
          {t("delete")}
        </Button>
        <Button look="quiet" disabled={busy} onClick={() => onOpenChange(false)}>
          {app("cancel")}
        </Button>
      </div>
    </Dialog>
  );
}
