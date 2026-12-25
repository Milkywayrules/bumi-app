import {
  type Day,
  daysBetween,
  type DueDate,
  type Entry,
  type File as Proof,
  type Schedule,
  type Thing,
  type WholeThing,
} from "@app/contract";
import { Button, Choice, Dialog, Icon, ItemPicture, itemOf, Status, TextField, useMessage } from "@app/ui";
import { useLoaderData, useNavigate, useRouter } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { addressOfProof, api, lastChange } from "../api.ts";
import { Heading, PageTitle } from "../page.tsx";
import { AmountField, useAmounts } from "../parts/amount-field.tsx";
import { CardDialog } from "../parts/card-dialog.tsx";
import { Claim } from "../parts/claim.tsx";
import { type Household, useHouseholds } from "../parts/household.ts";
import { AddProof } from "../parts/pay-dialog.tsx";
import { usePay } from "../parts/pay.tsx";
import { usePrivate } from "../parts/private.ts";
import { Share } from "../parts/share.tsx";
import { ShiftDialog } from "../parts/shift-dialog.tsx";
import { useUndo } from "../parts/undo.ts";
import { askedFor, isLate, soonDays, useWords } from "../say.ts";
import { Trouble, useFieldError, useSave, useWork } from "../work.tsx";

export function ThingPage() {
  const t = useTranslations("thing");
  const paid = useTranslations("overview")("paid");
  const things = useTranslations("things");
  const words = useWords();
  const shown = useLoaderData({ from: "/inside/things/$thingId" });
  const { homeId, today, whole, dates, history, members } = shown;
  const householdOf = useHouseholds(members);
  const household = householdOf(homeId);
  const pay = usePay({ days: { [homeId]: today }, householdOf });
  const onlyMe = usePrivate().labelOf(homeId);
  const [asking, setAsking] = useState<"edit" | "delete" | "shift" | "card" | null>(null);
  // News can arrive while somebody types. The form goes on from what it showed when it was opened.
  const [opened, setOpened] = useState(shown);
  const edited = asking === "edit" ? opened : shown;
  const item = itemOf(whole);
  const next = dates[0];
  const amount = next ? askedFor(next) : null;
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
          {next && (
            <Status state={isLate(next, today) ? "late" : "soon"}>{words.when(next.day, today)}</Status>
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
        {next ? (
          <>
            <p className="type-display type-figure text-4xl">
              {amount === null ? "" : words.money(amount)}
              {amount === null && <span className="text-2xl text-ink-quiet">{t("unknownAmount")}</span>}
            </p>
            {next.day && <p>{words.day(next.day)}</p>}
            {next.paidIdr > 0 && <p>{t("paidPart", { amount: words.money(next.paidIdr) })}</p>}
            {household.several && household.whoFor(next) && <p>{household.whoFor(next)}</p>}
            {next.snoozedUntil && next.snoozedUntil > today && (
              <p>{t("snoozed", { day: words.day(next.snoozedUntil) })}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button look={isFar ? "quiet" : "main"} onClick={() => pay.ask(next)}>
                {paid}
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
            <Rule key={schedule.id} schedule={schedule} household={household} />
          ))}
        </ul>
        <div>
          <Button
            look="quiet"
            onClick={() => {
              setOpened(shown);
              setAsking("edit");
            }}
          >
            {t("edit")}
          </Button>
        </div>
      </section>
      <History key={whole.id} homeId={homeId} thingId={whole.id} first={history} household={household} />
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
      {next?.day && (
        <ShiftDialog
          key={`${next.id} ${next.version} ${today}`}
          homeId={homeId}
          today={today}
          date={next}
          repeats={whole.schedules.find(({ id }) => id === next.schedule.id)?.rule.mode !== "once"}
          several={household.several}
          open={asking === "shift"}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === "card" && next?.day && !onlyMe && (
        <CardDialog item={item} name={whole.name} day={next.day} onClose={() => setAsking(null)} />
      )}
      <Edit
        // New values after every change, also one from somebody else.
        key={`${edited.whole.version} ${edited.whole.schedules[0]?.version} ${edited.dates[0]?.version} ${edited.dates[0]?.day}`}
        homeId={homeId}
        from={edited}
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

function Rule({ schedule, household }: { schedule: Schedule; household: Household }) {
  const { rule, title, expectedIdr, assigneeId, backupId } = schedule;
  const t = useTranslations("thing");
  const charge = useTranslations("charge");
  const words = useWords();
  const often =
    rule.mode === "once" || rule.everyN === null || rule.everyUnit === null
      ? t("rule.once")
      : t(`rule.${rule.everyUnit}`, { count: rule.everyN });
  return (
    <li>
      <p className="font-semibold">{title}</p>
      <p className="text-ink-quiet">
        {often}
        {expectedIdr !== null && `, ${t("usual", { amount: words.money(expectedIdr) })}`}
      </p>
      {assigneeId && <p>{charge("takesCare", { name: household.nameOf(assigneeId) })}</p>}
      {assigneeId && backupId && <p>{charge("isBackup", { name: household.nameOf(backupId) })}</p>}
    </li>
  );
}

type HistoryPage = { items: Entry[]; next: string | null };

function History({
  homeId,
  thingId,
  first,
  household,
}: {
  homeId: string;
  thingId: string;
  first: HistoryPage;
  household: Household;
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
          <Line key={entry.id} homeId={homeId} entry={entry} household={household} />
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

function Line({ homeId, entry, household }: { homeId: string; entry: Entry; household: Household }) {
  const t = useTranslations("thing");
  const addPhoto = useTranslations("pay")("addPhoto");
  const close = useTranslations("app")("close");
  const words = useWords();
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState<Proof | null>(null);
  const [open, setOpen] = useState(false);
  const { content, files } = entry;
  const amount = "amountIdr" in content ? content.amountIdr : undefined;
  const paidBy = household.several && "paidBy" in content ? content.paidBy : null;
  const day = words.shortDay(content.happenedOn);
  const link = "inline-flex min-h-11 cursor-pointer items-center gap-1.5 font-semibold underline";
  return (
    <li className="border-t border-hairline py-3">
      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span>
          <span className="font-semibold">{t(`kinds.${content.kind}`)}</span>{" "}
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
        {content.kind === "payment" && (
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

type Shown = { today: Day; whole: WholeThing; dates: DueDate[] };

function Edit({
  homeId,
  from: { today, whole, dates },
  household,
  open,
  onOpenChange,
}: Asks & { from: Shown; household: Household }) {
  const charge = useTranslations("charge");
  const t = useTranslations("thing");
  const add = useTranslations("add");
  const app = useTranslations("app");
  const required = useTranslations("fields")("required");
  const { read, write } = useAmounts();
  const say = useMessage();
  const router = useRouter();
  const schedule = whole.schedules[0];
  const next = dates[0];
  const nextDay = next?.day ?? "";
  // A date that is here already, or paid in part, belongs to the past of the rule, so it moves alone. Moving the rule would
  // leave it where it is and add a second bill.
  const movesAlone =
    next !== undefined &&
    (nextDay <= today || next.movedTo !== null || next.paidIdr > 0 || next.paidUnknown > 0);
  // The other ways to repeat get their own page, together with vehicles and appliances.
  const canMove = schedule?.rule.mode === "fixed" || schedule?.rule.mode === "once";
  const [name, setName] = useState(whole.name);
  const [amount, setAmount] = useState(() => write(schedule?.expectedIdr ?? null));
  const [due, setDue] = useState(nextDay);
  const [assigneeId, setAssigneeId] = useState(schedule?.assigneeId ?? null);
  const [backupId, setBackupId] = useState(
    // When the person in charge left, everybody is told, and there is nothing to be a backup for.
    schedule?.assigneeId ? schedule.backupId : null,
  );
  const { busy, problem, run } = useWork({ onOld: () => onOpenChange(false) });
  const wrong = useFieldError(problem);

  // Up to three requests. When a later one fails, the next try starts there and not at the beginning.
  const saved = useRef<{ thing: Thing; schedule: Schedule | undefined; changes: (string | null)[] }>({
    thing: whole,
    schedule,
    changes: [],
  });
  const undoOf = useUndo(homeId);
  const save = () =>
    run(async () => {
      const done = saved.current;
      if (name.trim() !== done.thing.name) {
        const thing = await api.changeThing(homeId, whole.id, { version: done.thing.version, name });
        done.thing = { ...done.thing, ...thing };
        done.changes.push(lastChange());
      }
      const expectedIdr = read(amount);
      const moved = canMove && due !== nextDay;
      const rule =
        moved && !movesAlone
          ? { rule: { anchorDate: due }, ...(next && { nextDate: { id: next.id, version: next.version } }) }
          : {};
      const isNew =
        expectedIdr !== done.schedule?.expectedIdr ||
        assigneeId !== done.schedule?.assigneeId ||
        backupId !== done.schedule?.backupId;
      if (done.schedule && ("rule" in rule || isNew)) {
        done.schedule = await api.changeSchedule(homeId, done.schedule.id, {
          version: done.schedule.version,
          expectedIdr,
          assigneeId,
          backupId,
          ...rule,
        });
        done.changes.push(lastChange());
      }
      if (moved && movesAlone) {
        await api.changeDate(homeId, next.id, { version: next.version, movedTo: due });
        done.changes.push(lastChange());
      }
      // The form closes when the page shows the change. Before that, it would open again with old values.
      await router.invalidate({ sync: true });
      onOpenChange(false);
      say({ text: t("changed"), ...undoOf(done.changes) });
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(wanted) => !busy && onOpenChange(wanted)}
      title={t("editTitle", { thing: whole.name })}
      closeLabel={app("close")}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim() && (due || !canMove || !nextDay)) void save();
        }}
        className="grid gap-5"
      >
        <TextField
          label={t("name")}
          name="name"
          autoComplete="off"
          value={name}
          onValueChange={setName}
          error={name.trim() ? wrong("name") : required}
        />
        {schedule && (
          <AmountField
            label={add("amount")}
            help={add("amountHelp")}
            value={amount}
            onChange={setAmount}
            error={wrong("expectedIdr")}
          />
        )}
        {canMove && nextDay && (
          <TextField
            label={t("due")}
            {...(movesAlone && schedule?.rule.mode === "fixed" && { help: t("dueAlone") })}
            name="due"
            type="date"
            value={due}
            onValueChange={setDue}
            error={due ? (wrong("anchorDate") ?? wrong("movedTo")) : required}
          />
        )}
        {schedule && household.several && (
          <>
            <WhoField
              label={charge("assignee")}
              nobody={charge("anybody")}
              household={household}
              value={assigneeId}
              onChange={(person) => {
                setAssigneeId(person);
                // A backup only makes sense for somebody else.
                if (person === null || person === backupId) setBackupId(null);
              }}
            />
            {assigneeId && (
              <WhoField
                label={charge("backup")}
                help={charge("backupText")}
                nobody={charge("noBackup")}
                household={household}
                without={assigneeId}
                value={backupId}
                onChange={setBackupId}
              />
            )}
          </>
        )}
        <Trouble problem={problem} />
        <Button type="submit" wide disabled={busy}>
          {app("save")}
        </Button>
      </form>
    </Dialog>
  );
}

function WhoField({
  label,
  help,
  nobody,
  household,
  without,
  value,
  onChange,
}: {
  label: string;
  help?: string;
  nobody: string;
  household: Household;
  without?: string;
  value: string | null;
  onChange: (person: string | null) => void;
}) {
  const people = household.options.filter((one) => one.value !== without);
  return (
    <div className="grid gap-2">
      {/* The group below has the same name for a screen reader. */}
      <span aria-hidden="true" className="font-semibold">
        {label}
      </span>
      <Choice
        label={label}
        options={[{ value: "", label: nobody }, ...people]}
        value={value ?? ""}
        onChange={(person) => onChange(person || null)}
      />
      {help && <p className="text-ink-quiet">{help}</p>}
    </div>
  );
}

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
