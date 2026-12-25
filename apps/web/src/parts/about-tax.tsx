import { aboutTaxDay, calendar, type Day, isClosedDay, lastDayToPay, workDayBefore } from "@app/contract";
import { useTranslations } from "use-intl";
import { useWords } from "../say.ts";

/** From when it can be paid, and what to do when the office is closed on the last day. */
export function AboutTax({
  dueOn,
  isMoved = false,
  province,
  today,
}: {
  dueOn: Day;
  /** Then the card shows another day, and a sentence about the last one would sound like that day. */
  isMoved?: boolean;
  province: string | null;
  today: Day;
}) {
  const t = useTranslations("vehicle");
  const words = useWords();
  const { payFrom, onClosedDay } = aboutTaxDay(dueOn, province);
  const last = lastDayToPay(dueOn, onClosedDay, calendar);
  const isLastKnown = onClosedDay !== null && last.sure;
  const by = isLastKnown ? last.day : workDayBefore(dueOn, calendar);
  const closed = isLastKnown
    ? "closedLater"
    : by < today
      ? "closedAsk"
      : onClosedDay
        ? "closedUnsure"
        : "closedUnknown";
  // After the day itself nobody needs advice about it.
  if (dueOn < today) return null;
  return (
    <>
      {payFrom && <p>{payFrom <= today ? t("payNow") : t("payFrom", { day: words.day(payFrom) })}</p>}
      {!isMoved && isClosedDay(dueOn, calendar) && <p>{t(closed, { day: words.day(by) })}</p>}
    </>
  );
}
