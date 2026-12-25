import type { Day, DueDate, Schedule, Thing, WholeThing } from "@app/contract";
import { Button, Choice, Dialog, TextField, useMessage } from "@app/ui";
import { useRouter } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { api, lastChange } from "../api.ts";
import { Trouble, useFieldError, useWork } from "../work.tsx";
import { AmountField, NumberField, useAmounts } from "./amount-field.tsx";
import type { Household } from "./household.ts";
import { useNewDay } from "./new-day.ts";
import { useUndo } from "./undo.ts";
import { IntervalFields, type Province, provinceCode, ProvinceField, provinceOf } from "./vehicle-rules.tsx";

/** Changes a bill, a vehicle, or one rule of a vehicle. */
export function EditDialog({
  homeId,
  from: { today, whole },
  schedule,
  next,
  household,
  open,
  onOpenChange,
}: {
  homeId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  from: { today: Day; whole: WholeThing };
  schedule: Schedule | undefined;
  next: DueDate | undefined;
  household: Household;
}) {
  const vehicle = useTranslations("vehicle");
  // A vehicle has its name and plate in one form, and each of its rules in another.
  const isVehicle = whole.kind === "vehicle";
  const hasName = !isVehicle || !schedule;
  const charge = useTranslations("charge");
  const t = useTranslations("thing");
  const add = useTranslations("add");
  const app = useTranslations("app");
  const required = useTranslations("fields")("required");
  const { read, readWhole, write } = useAmounts();
  const say = useMessage();
  const router = useRouter();
  const isPaper = schedule?.rule.mode === "from_document";
  const isBegun = next !== undefined && (next.paidIdr > 0 || next.paidUnknown > 0);
  // Of a paper, this form changes the day that is printed on it, also when its reminder was moved.
  const isPrinted = isPaper && !isBegun;
  const nextDay = (isPrinted ? next?.dueOn : next?.day) ?? "";
  // A date that is here already, or paid in part, belongs to the past of the rule, so it moves alone. Moving the rule would
  // leave it where it is and add a second bill.
  const movesAlone =
    next !== undefined && !isPrinted && (nextDay <= today || next.movedTo !== null || isBegun);
  const canMove = isPaper || schedule?.rule.mode === "fixed" || schedule?.rule.mode === "once";
  // The fields count in months. Another unit can only come from outside this app, and it stays as it is.
  const work =
    schedule?.rule.mode === "from_completion" && schedule.rule.everyUnit === "month" ? schedule.rule : null;
  // Somebody has to deal with this one first, so a change counts from the next one.
  const isDue =
    isBegun ||
    [next?.dueOn, next?.guessOn, next?.movedTo].some((day) => typeof day === "string" && day <= today);
  const { day: last, ...lastDay } = useNewDay(today, work?.anchorDate ?? "", "from_completion");
  const [lastKm, setLastKm] = useState(() => write(work?.anchorKm ?? null));
  const [every, setEvery] = useState(() => ({
    everyN: write(work?.everyN ?? null),
    everyKm: write(work?.everyKm ?? null),
  }));
  const [province, setProvince] = useState<Province>(provinceOf(whole.details.province));
  const paysTax = whole.schedules.some(({ template }) => template === "vehicle-tax");
  const [tried, setTried] = useState(false);
  const [name, setName] = useState(whole.name);
  const [plate, setPlate] = useState(whole.details.plate ?? "");
  const [amount, setAmount] = useState(() => write(schedule?.expectedIdr ?? null));
  const { day: due, setDay: setDue, doubt, isSure } = useNewDay(today, nextDay);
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
  const isWorkChanged =
    work !== null &&
    (last !== (work.anchorDate ?? "") ||
      readWhole(lastKm) !== work.anchorKm ||
      readWhole(every.everyN) !== work.everyN ||
      (readWhole(lastKm) !== null && readWhole(every.everyKm) !== work.everyKm));
  const isWorkWhole =
    work === null ||
    (last !== "" &&
      readWhole(every.everyN) !== null &&
      (readWhole(lastKm) === null || readWhole(every.everyKm) !== null));
  const save = () =>
    run(async () => {
      const done = saved.current;
      const { details } = done.thing;
      const newDetails = {
        ...details,
        plate: plate.trim() || null,
        // One that we don't list stays until somebody picks another.
        province: province === provinceOf(details.province) ? details.province : provinceCode(province),
      };
      const hasDetails = newDetails.plate !== details.plate || newDetails.province !== details.province;
      if (name.trim() !== done.thing.name || hasDetails) {
        const thing = await api.changeThing(homeId, whole.id, {
          version: done.thing.version,
          name,
          ...(hasDetails && { details: newDetails }),
        });
        done.thing = { ...done.thing, ...thing };
        done.changes.push(lastChange());
      }
      const expectedIdr = read(amount);
      const moved = canMove && due !== nextDay;
      const seen = next && { nextDate: { id: next.id, version: next.version } };
      const anchorKm = readWhole(lastKm);
      const rule = work
        ? isWorkChanged && {
            rule: {
              anchorDate: last || null,
              everyN: readWhole(every.everyN),
              everyUnit: "month" as const,
              anchorKm,
              everyKm: anchorKm === null ? null : readWhole(every.everyKm),
            },
            // One that is paid in part stays anyway, whatever happened to it meanwhile.
            ...(!isBegun && seen),
          }
        : moved && !movesAlone && { rule: { anchorDate: due }, ...seen };
      const isNew =
        expectedIdr !== done.schedule?.expectedIdr ||
        assigneeId !== done.schedule?.assigneeId ||
        backupId !== done.schedule?.backupId;
      if (done.schedule && (rule || isNew)) {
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
      title={t("editTitle", { thing: hasName ? whole.name : schedule!.title })}
      closeLabel={app("close")}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (!name.trim() || (!due && canMove && nextDay) || !isWorkWhole) return;
          if (!isSure() || !lastDay.isSure()) return;
          void save();
        }}
        className="grid gap-5"
      >
        {hasName && (
          <TextField
            label={t("name")}
            name="name"
            autoComplete="off"
            value={name}
            onValueChange={setName}
            error={name.trim() ? wrong("name") : required}
          />
        )}
        {hasName && isVehicle && (
          <TextField
            label={vehicle("plate")}
            help={vehicle("optional")}
            name="plate"
            autoComplete="off"
            autoCapitalize="characters"
            value={plate}
            onValueChange={setPlate}
            error={wrong("details.plate")}
          />
        )}
        {hasName && isVehicle && paysTax && (
          <>
            <ProvinceField value={province} onChange={setProvince} />
            {province === "ID-KB" && whole.details.province !== province && <p>{vehicle("provinceCheck")}</p>}
          </>
        )}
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
            label={isPrinted ? add("until") : t("due")}
            {...(movesAlone && schedule?.rule.mode === "fixed" && { help: t("dueAlone") })}
            name="due"
            type="date"
            value={due}
            onValueChange={setDue}
            error={due ? (doubt ?? wrong("anchorDate") ?? wrong("movedTo")) : required}
          />
        )}
        {work && isDue && <p>{vehicle("dueRule")}</p>}
        {work && !isDue && (
          <>
            <TextField
              label={vehicle("lastDone")}
              name="last"
              type="date"
              max={today}
              value={last}
              onValueChange={lastDay.setDay}
              error={last ? (lastDay.doubt ?? wrong("anchorDate")) : required}
            />
            <NumberField
              label={vehicle("lastKm")}
              help={vehicle("lastKmHelp")}
              name="last-km"
              value={lastKm}
              onChange={setLastKm}
              error={wrong("anchorKm")}
            />
          </>
        )}
        {work && (
          <IntervalFields
            name="rule"
            countsKm={readWhole(lastKm) !== null}
            {...every}
            onChange={(values) => setEvery({ ...every, ...values })}
            tried={tried}
            wrong={wrong}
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
        {isVehicle && schedule && (
          <Button
            look="quiet"
            wide
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api.deleteSchedule(homeId, schedule.id, saved.current.schedule!.version);
                const change = lastChange();
                await router.invalidate({ sync: true });
                onOpenChange(false);
                const { title } = schedule;
                say({
                  text: vehicle("ruleDeleted", { title }),
                  ...undoOf([change], vehicle("ruleRestored", { title })),
                });
              })
            }
          >
            {vehicle("deleteRule")}
          </Button>
        )}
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
