import { calendar, type Day, type DueDate, type Entry, paidLate, templateOn } from "@app/contract";
import { Button, Choice, Dialog, FileField, SwitchRow, TextField, useMessage } from "@app/ui";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api, ApiError, lastChange } from "../api.ts";
import { askedFor, useWords } from "../say.ts";
import { shrink } from "../shrink.ts";
import { Trouble, useFieldError, useWork } from "../work.tsx";
import { AmountField, NumberField, useAmounts } from "./amount-field.tsx";
import { useDateName, useFinishLabel, wayOf } from "./date-name.ts";
import { useNewDay } from "./new-day.ts";
import type { Household } from "./household.ts";
import { useUndo } from "./undo.ts";

const accept = "image/*,application/pdf";

// What the server gave a file, so that a second try after a lost answer does not send it twice.
const announced = new WeakMap<File, { entryId: string; id: string }>();

/** The photo first becomes small, and only then the server hears of it. */
async function sendProof(homeId: string, entry: Entry, file: File) {
  const { blob, name, mediaType } = await shrink(file);
  const before = announced.get(file);
  const { id } =
    before?.entryId === entry.id
      ? before
      : await api.addFile(homeId, {
          of: { type: "entry", id: entry.id },
          name,
          mediaType,
          bytes: blob.size,
        });
  announced.set(file, { entryId: entry.id, id });
  await api.sendFile(homeId, id, blob).catch((error: unknown) => {
    // It refused this one for good, and the next try needs a new place.
    if (error instanceof ApiError && error.code !== "offline") announced.delete(file);
    throw error;
  });
}

type Props = { homeId: string; open: boolean; onOpenChange: (open: boolean) => void };

type Asked = { date: DueDate; today: Day; clientId: string; household: Household };

export function PayDialog({ homeId, today, date, clientId, household, open, onOpenChange }: Props & Asked) {
  const t = useTranslations("pay");
  const app = useTranslations("app");
  const words = useWords();
  const { read, readWhole, write } = useAmounts();
  const say = useMessage();
  const router = useRouter();
  const whole = write(askedFor(date));
  const [amount, setAmount] = useState(whole);
  const [day, setDay] = useState(today);
  const [partial, setPartial] = useState(false);
  const [paidBy, setPaidBy] = useState(household.myId);
  const [missing, setMissing] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const { busy, problem, run } = useWork({ onOld: () => onOpenChange(false) });
  const wrong = useFieldError(problem);
  const fields = useTranslations("fields");
  const thing = useDateName()(date);
  const finish = useFinishLabel()(date);
  const way = wayOf(date.schedule);
  // Nobody pays for the end of a warranty, so there is nothing to fill in.
  const isEnd = way === "ends";
  const { countsKm } = date.schedule;
  const template = date.schedule.template === null ? undefined : templateOn(date.schedule.template, today);
  const isPaper = date.schedule.mode === "from_document";
  const [km, setKm] = useState("");
  const newDay = useNewDay(today);
  const undoOf = useUndo(homeId);
  const dayError = day === "" ? fields("required") : day > today ? fields("date_in_future") : undefined;

  const save = () =>
    run(async () => {
      const {
        date: after,
        next,
        entry,
      } = await api.markDone(homeId, date.id, {
        clientId,
        version: date.version,
        settledOn: day,
        ...(!isEnd && { payment: { amountIdr: read(amount), paidBy, partial } }),
        ...(countsKm && { odometerKm: readWhole(km)! }),
        ...(isPaper && !partial && newDay.day !== "" && { newDueOn: newDay.day }),
      });
      const change = lastChange();
      const { dueOn, settledOn } = after;
      // After a late payment some offices count from another day.
      const isCheckedLate =
        template?.checkNext === "when_late" &&
        dueOn !== null &&
        settledOn !== null &&
        paidLate(dueOn, settledOn, null, calendar) === true;
      const doneNext = isCheckedLate
        ? "doneLate"
        : template?.checkNext === "always"
          ? "doneCheck"
          : (`ways.${way}.next` as const);
      // The second try after a lost answer gives back what the first one noted, so the form does not decide.
      const isOpen = after.status === "open";
      const noted = entry && "amountIdr" in entry.content ? entry.content.amountIdr : null;
      let text = isOpen
        ? t("partialDone", { thing, amount: words.money(noted ?? 0) })
        : next?.day
          ? t(doneNext, { thing, day: words.day(next.day) })
          : t(next?.needsDate ? "needsNewDue" : `ways.${way}.done`, { thing });
      if (file && entry) {
        setSending(true);
        // The payment is noted already, so a photo that fails must not look like a failed payment.
        await sendProof(homeId, entry, file).catch(
          () => (text = t(isOpen ? "partPhotoFailed" : `ways.${way}.photoFailed`, { thing })),
        );
        setSending(false);
      }
      // The form closes when the page shows the payment. Before that, another form would start from old values.
      await router.invalidate({ sync: true });
      onOpenChange(false);
      say({ text, ...undoOf([change]) });
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      title={t(`ways.${way}.title`, { thing })}
      description={t(`ways.${way}.text`)}
      closeLabel={app("close")}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          // Without an amount nobody knows what is left.
          const needsAmount = partial && !read(amount);
          const needsKm = countsKm && readWhole(km) === null;
          setMissing(needsAmount || needsKm);
          if (!dayError && !needsAmount && !needsKm && (!isPaper || partial || newDay.isSure())) void save();
        }}
        className="grid gap-5"
      >
        {countsKm && (
          <NumberField
            label={t("km")}
            help={t("kmHelp")}
            name="km"
            value={km}
            onChange={setKm}
            error={(missing && readWhole(km) === null && fields("required")) || wrong("odometerKm")}
          />
        )}
        {!isEnd && (
          <>
            <AmountField
              label={t(`ways.${way}.amount`)}
              {...(!partial && { help: t("amountHelp") })}
              value={amount}
              onChange={setAmount}
              error={(missing && partial && !read(amount) && fields("required")) || wrong("amountIdr")}
            />
            {way === "bill" && (
              <SwitchRow
                label={t("partial")}
                detail={t("partialText")}
                checked={partial}
                onChange={(on) => {
                  setPartial(on);
                  // The whole amount is not a part, and two quick taps would leave a bill of nothing open.
                  if (on && amount === whole) setAmount("");
                  if (!on && amount === "") setAmount(whole);
                }}
              />
            )}
            {household.several && (
              <div className="grid gap-2">
                {/* The group below has the same name for a screen reader. */}
                <span aria-hidden="true" className="font-semibold">
                  {t("who")}
                </span>
                <Choice label={t("who")} options={household.options} value={paidBy} onChange={setPaidBy} />
              </div>
            )}
            <TextField
              label={t(`ways.${way}.day`)}
              name="day"
              type="date"
              max={today}
              value={day}
              onValueChange={setDay}
              error={dayError ?? wrong("settledOn")}
            />
            {isPaper && !partial && (
              <TextField
                label={t("newDue")}
                help={t("newDueHelp")}
                name="new-due"
                type="date"
                value={newDay.day}
                onValueChange={newDay.setDay}
                error={newDay.doubt ?? wrong("newDueOn")}
              />
            )}
            <FileField
              label={t("photo")}
              help={t("photoHelp")}
              accept={accept}
              choose={t("choosePhoto")}
              change={app("change")}
              file={file}
              onChange={setFile}
            />
          </>
        )}
        <Trouble problem={problem} />
        <Button type="submit" wide disabled={busy}>
          {sending ? t("sending") : partial ? t("savePart") : finish}
        </Button>
      </form>
    </Dialog>
  );
}

/** A receipt that comes later, or whose first try failed. */
export function AddProof({ homeId, entry, open, onOpenChange }: Props & { entry: Entry }) {
  const t = useTranslations("pay");
  const app = useTranslations("app");
  const say = useMessage();
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [missing, setMissing] = useState(false);
  const { busy, problem, run } = useWork({ onOld: () => onOpenChange(false) });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      title={t("addPhotoTitle")}
      closeLabel={app("close")}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setMissing(!file);
          if (!file) return;
          void run(async () => {
            await sendProof(homeId, entry, file);
            onOpenChange(false);
            await router.invalidate();
            say({ text: t("photoAdded") });
          });
        }}
        className="grid gap-5"
      >
        <FileField
          label={t("photo")}
          help={t("photoHelp")}
          accept={accept}
          choose={t("choosePhoto")}
          change={app("change")}
          error={missing && !file ? t("needsFile") : undefined}
          file={file}
          onChange={setFile}
        />
        <Trouble problem={problem} />
        <Button type="submit" wide disabled={busy}>
          {busy ? t("sending") : t("sendPhoto")}
        </Button>
      </form>
    </Dialog>
  );
}
