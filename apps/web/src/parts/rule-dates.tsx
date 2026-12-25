import { type Day, daysBetween, type DueDate } from "@app/contract";
import { Button, Status } from "@app/ui";
import { useFormatter, useTranslations } from "use-intl";
import type { Placed } from "../api.ts";
import { askedFor, isLate, soonDays, useWords } from "../say.ts";
import { Claim } from "./claim.tsx";
import { useFinishLabel } from "./date-name.ts";
import { AboutTax } from "./about-tax.tsx";
import type { Household } from "./household.ts";

const link = "min-h-11 cursor-pointer font-semibold underline";

type Ask = "shift" | "card" | "day";
type Props = {
  homeId: string;
  today: Day;
  dates: Placed<DueDate>[];
  /** Where the tax is paid. Null when we know no rule for it. */
  province: string | null;
  household: Household;
  /** What only this person sees does not go onto a card for others. */
  canShare: boolean;
  onFinish: (date: Placed<DueDate>) => void;
  onAsk: (date: DueDate, what: Ask) => void;
};

/** The next date of each rule: the tax and the oil, or the cleaning and the warranty. */
export function RuleDates({ homeId, today, dates, province, household, canShare, onFinish, onAsk }: Props) {
  const t = useTranslations("vehicle");
  const thing = useTranslations("thing");
  const pay = useTranslations("pay");
  const words = useWords();
  const format = useFormatter();
  const finishLabel = useFinishLabel();
  const seen = new Set<string>();
  const first = dates.filter(({ schedule }) => !seen.has(schedule.id) && seen.add(schedule.id));
  return (
    <ul className="grid list-none gap-3">
      {first.map((date) => {
        const { id, day, dueKm, dueOn, guessOn, movedTo, needsDate, schedule, snoozedUntil } = date;
        const amount = askedFor(date);
        const km = dueKm !== null && format.number(dueKm);
        const isFar = day === null || daysBetween(today, day) > soonDays;
        // The kilometres come first, so this day is only an estimate.
        const isGuess = movedTo === null && guessOn !== null && (dueOn === null || guessOn < dueOn);
        return (
          <li key={id} className="grid gap-2 rounded-card bg-raised p-4">
            <h3 className="text-lg font-bold">{schedule.title}</h3>
            {day && <Status state={isLate(date, today) ? "late" : "soon"}>{words.when(date, today)}</Status>}
            {needsDate && <p>{pay("newDueMissing")}</p>}
            {day && (
              <p>
                {words.day(day)}
                {km && ` ${t("orAtKm", { km })}`}
                {isGuess && <span className="block text-ink-quiet">{t("guess")}</span>}
              </p>
            )}
            {dueOn !== null && schedule.template === "vehicle-tax" && (
              <AboutTax dueOn={dueOn} isMoved={movedTo !== null} province={province} today={today} />
            )}
            {!day && km && <p>{t("atKm", { km })}</p>}
            {amount !== null && <p className="type-figure font-bold">{words.money(amount)}</p>}
            {date.paidIdr > 0 && <p>{thing("paidPart", { amount: words.money(date.paidIdr) })}</p>}
            {household.several && household.whoFor(date) && <p>{household.whoFor(date)}</p>}
            {snoozedUntil && snoozedUntil > today && (
              <p>{thing("snoozed", { day: words.day(snoozedUntil) })}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {needsDate ? (
                <Button onClick={() => onAsk(date, "day")}>{pay("fillDue")}</Button>
              ) : (
                <Button look={isFar ? "quiet" : "main"} onClick={() => onFinish(date)}>
                  {finishLabel(date)}
                </Button>
              )}
              {!needsDate && <Claim homeId={homeId} date={date} household={household} look="quiet" />}
            </div>
            {/* Two quiet links, or a phone would show a tower of buttons for each date. */}
            {day && (
              <div className="flex flex-wrap gap-x-5">
                <button type="button" className={link} onClick={() => onAsk(date, "shift")}>
                  {thing("shift")}
                </button>
                {canShare && (
                  <button type="button" className={link} onClick={() => onAsk(date, "card")}>
                    {thing("card")}
                  </button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
