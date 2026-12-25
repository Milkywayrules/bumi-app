import {
  type Day,
  doubtAbout,
  type Doubt,
  provinceRules,
  type ScheduleRule,
  templateOn,
  vehicleTaxDates,
} from "@app/contract";
import { Choice, TextField } from "@app/ui";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { useWords } from "../say.ts";
import { NumberField, useAmounts } from "./amount-field.tsx";
import type { VehicleName } from "./choose-bill.tsx";

const work = ["oil", "service"] as const;
type Work = (typeof work)[number];
export type RuleName = "vehicle-tax" | "vehicle-plate" | "vehicle-insurance" | Work;
/** What a vehicle can remind of, each with its own template. */
export const ruleNames: readonly RuleName[] = ["vehicle-tax", "vehicle-plate", ...work, "vehicle-insurance"];
const isWork = (name: RuleName): name is Work => work.some((one) => one === name);

export const templateIdOf = (what: VehicleName, name: RuleName) => (isWork(name) ? `${what}-${name}` : name);

type Known = "ID-JB" | "ID-KB";
export type Province = Known | "other";
const provinces: readonly Province[] = [...provinceRules.map(({ province }) => province as Known), "other"];
/** Null where we know no rule. */
export const provinceCode = (province: Province) => (province === "other" ? null : province);
export const provinceOf = (code: string | null): Province => provinces.find((one) => one === code) ?? "other";

export function ProvinceField({ value, onChange }: { value: Province; onChange: (value: Province) => void }) {
  const t = useTranslations("vehicle");
  return (
    <div className="grid gap-2">
      {/* The group below has the same name for a screen reader. */}
      <span aria-hidden="true" className="font-semibold">
        {t("province")}
      </span>
      <Choice
        label={t("province")}
        options={provinces.map((one) => ({ value: one, label: t(`provinces.${one}`) }))}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}

type Typed = { day: Day; km: string; everyN: string; everyKm: string };

/** What somebody types about the rules of one vehicle, and what the server gets of it. */
export function useVehicleRules(what: VehicleName, today: Day, province: Province) {
  const t = useTranslations("vehicle");
  const { readWhole: read, write } = useAmounts();
  const templateOf = (name: RuleName) => templateOn(templateIdOf(what, name), today)!;
  // The same ids again after a lost answer.
  const [ids] = useState(() => Object.fromEntries(ruleNames.map((name) => [name, crypto.randomUUID()])));
  const [typed, setTyped] = useState(
    () =>
      Object.fromEntries(
        ruleNames.map((name) => {
          const { everyN, everyKm } = templateOf(name);
          return [name, { day: "", km: "", everyN: write(everyN), everyKm: write(everyKm) }];
        }),
      ) as Record<RuleName, Typed>,
  );
  const [tried, setTried] = useState(false);
  const [doubted, setDoubted] = useState<string | null>(null);

  const doubtOf = (name: RuleName): Doubt | null => {
    const { day } = typed[name];
    return day ? doubtAbout({ mode: templateOf(name).mode, anchorDate: day }, today) : null;
  };
  // What somebody confirmed is confirmed for these days only.
  const daysOf = (chosen: readonly RuleName[]) => chosen.map((name) => typed[name].day).join(" ");
  const isWhole = (name: RuleName) => {
    const { day, km, everyN, everyKm } = typed[name];
    return (
      day !== "" &&
      (!isWork(name) || (read(everyN) !== null && (read(km) === null || read(everyKm) !== null)))
    );
  };
  const ruleOf = (name: RuleName): ScheduleRule => {
    const { day, km, everyN, everyKm } = typed[name];
    const { mode, ...template } = templateOf(name);
    if (isWork(name)) {
      const anchorKm = read(km);
      return {
        mode: "from_completion",
        anchorDate: day,
        everyN: read(everyN),
        everyUnit: "month",
        // Without a start there is nothing to count the kilometres from.
        ...(anchorKm === null ? { anchorKm: null, everyKm: null } : { anchorKm, everyKm: read(everyKm) }),
      };
    }
    const every = { everyN: template.everyN, everyUnit: template.everyUnit };
    if (mode === "from_document") return { mode, anchorDate: day, ...every };
    const anchorDate = name === "vehicle-tax" ? vehicleTaxDates(day, provinceCode(province)).dueOn : day;
    return { mode: "fixed", anchorDate, ...every, endsOn: null };
  };

  return {
    typed,
    tried,
    today,
    province,
    change: (name: RuleName, values: Partial<Typed>) =>
      setTyped((before) => ({ ...before, [name]: { ...before[name], ...values } })),
    /** Whether these can be saved. The first time with a strange day, the page asks again. */
    canSave: (chosen: readonly RuleName[]) => {
      setTried(true);
      if (!chosen.every(isWhole)) return false;
      if (!chosen.some(doubtOf) || doubted === daysOf(chosen)) return true;
      setDoubted(daysOf(chosen));
      return false;
    },
    doubtOf: (name: RuleName, chosen: readonly RuleName[]) =>
      doubted === daysOf(chosen) ? doubtOf(name) : null,
    scheduleOf: (name: RuleName) => ({
      clientId: ids[name]!,
      template: templateOf(name).id,
      title: t(`rules.${name}`),
      rule: ruleOf(name),
      remindDays: [...templateOf(name).remindDays],
      thenWeekly: templateOf(name).thenWeekly,
    }),
  };
}

type Props = {
  name: RuleName;
  /** All that are saved together. */
  chosen: readonly RuleName[];
  rules: ReturnType<typeof useVehicleRules>;
  /** What the server says about one part of this rule. */
  wrong: (part: string) => string | undefined;
  /** Without it, the province of the vehicle stands and is not asked for. */
  onProvince?: (province: Province) => void;
};

export function RuleFields({ name, chosen, rules, wrong, onProvince }: Props) {
  const t = useTranslations("vehicle");
  const add = useTranslations("add");
  const required = useTranslations("fields")("required");
  const { readWhole: read } = useAmounts();
  const { typed, tried, today, province, change } = rules;
  const { day, km, everyN, everyKm } = typed[name];
  const isMissing = (value: string) => tried && value.trim() === "";
  const doubt = rules.doubtOf(name, chosen);
  const dayField = {
    name: `${name}-day`,
    type: "date",
    value: day,
    onValueChange: (value: string) => change(name, { day: value }),
    error: isMissing(day) ? required : doubt ? add(`doubt.${doubt}`) : wrong("anchorDate"),
  };
  return (
    <div role="group" aria-label={t(`rules.${name}`)} className="grid gap-4">
      {name === "vehicle-insurance" && <TextField label={t("premium")} {...dayField} />}
      {(name === "vehicle-tax" || name === "vehicle-plate") && (
        <TextField label={t(`until.${name}`)} help={t(`untilHelp.${name}`)} {...dayField} />
      )}
      {name === "vehicle-tax" && (
        <div className="grid gap-2">
          {onProvince && <ProvinceField value={province} onChange={onProvince} />}
          {day && <PayFrom periodEnd={day} province={province} today={today} />}
        </div>
      )}
      {isWork(name) && (
        <>
          <TextField label={t(`last.${name}`)} max={today} {...dayField} />
          <NumberField
            label={t("lastKm")}
            help={t("lastKmHelp")}
            name={`${name}-km`}
            value={km}
            onChange={(value) => change(name, { km: value })}
            error={wrong("anchorKm")}
          />
          <IntervalFields
            name={name}
            countsKm={read(km) !== null}
            everyN={everyN}
            everyKm={everyKm}
            onChange={(values) => change(name, values)}
            tried={tried}
            wrong={wrong}
          />
        </>
      )}
    </div>
  );
}

/** How often, in months and in kilometres. */
export function IntervalFields({
  name,
  countsKm,
  everyN,
  everyKm,
  onChange,
  tried,
  wrong,
}: {
  name: string;
  countsKm: boolean;
  everyN: string;
  everyKm: string;
  onChange: (values: { everyN?: string; everyKm?: string }) => void;
  tried: boolean;
  wrong: (part: string) => string | undefined;
}) {
  const t = useTranslations("vehicle");
  const required = useTranslations("fields")("required");
  const isMissing = (value: string) => tried && value.trim() === "";
  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] items-end gap-4">
        <NumberField
          label={t("everyMonths")}
          name={`${name}-months`}
          value={everyN}
          onChange={(value) => onChange({ everyN: value })}
          error={isMissing(everyN) ? required : wrong("everyN")}
        />
        {countsKm && (
          <NumberField
            label={t("everyKm")}
            name={`${name}-every-km`}
            value={everyKm}
            onChange={(value) => onChange({ everyKm: value })}
            error={isMissing(everyKm) ? required : wrong("everyKm")}
          />
        )}
      </div>
      {countsKm && <p className="text-ink-quiet">{t("everyHelp")}</p>}
    </>
  );
}

function PayFrom({ periodEnd, province, today }: { periodEnd: Day; province: Province; today: Day }) {
  const t = useTranslations("vehicle");
  const words = useWords();
  const { dueOn, payFrom } = vehicleTaxDates(periodEnd, provinceCode(province));
  if (!payFrom) return null;
  const values = { day: words.day(payFrom), from: words.day(payFrom), due: words.day(dueOn) };
  const isEarlier = dueOn !== periodEnd;
  return (
    <p className="text-ink-quiet">
      {payFrom <= today
        ? t(isEarlier ? "payNowBefore" : "payNow", values)
        : t(isEarlier ? "payBefore" : "payFrom", values)}
    </p>
  );
}
