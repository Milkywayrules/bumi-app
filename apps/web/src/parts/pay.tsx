import type { Day } from "@app/contract";
import type { Household } from "./household.ts";
import type { HomeDate } from "./together.ts";
import { lazy, type ReactNode, Suspense, useEffect, useRef, useState } from "react";

// Most visits only look, so the form does not hold up the page.
const load = () => import("./pay-dialog.tsx");
const PayDialog = lazy(async () => ({ default: (await load()).PayDialog }));

/** `days` has the day at each place, because a person can have homes in two time zones. */
type Around = { days: Record<string, Day>; householdOf: (homeId: string) => Household };

/** Opens the question for one date. The answer has the button and the place where the question appears. */
export function usePay({ days, householdOf }: Around) {
  const [asked, setAsked] = useState<{ date: HomeDate; today: Day; clientId: string } | null>(null);
  // It stays while the dialog closes, so that its words do not vanish first.
  const [open, setOpen] = useState(false);
  // The same id for the same date, also after a lost answer, so that nobody pays twice. After a part of the
  // bill, or when somebody took a payment back, the next one is another payment.
  const ids = useRef(new Map<string, string>());
  // It should also open when the connection is gone by then.
  useEffect(() => void load().catch(() => undefined), []);
  const ask = (date: HomeDate) => {
    const payment = `${paidSoFar(date)} ${date.version}`;
    const clientId = ids.current.get(payment) ?? crypto.randomUUID();
    ids.current.set(payment, clientId);
    setAsked({ date, today: days[date.homeId]!, clientId });
    setOpen(true);
  };
  const dialog: ReactNode = asked && (
    <Suspense>
      <PayDialog
        // What was typed stays until the date changes, or the day.
        key={`${paidSoFar(asked.date)} ${asked.date.version} ${asked.today}`}
        homeId={asked.date.homeId}
        household={householdOf(asked.date.homeId)}
        {...asked}
        open={open}
        onOpenChange={setOpen}
      />
    </Suspense>
  );
  return { ask, dialog };
}

/** Two payments for one date differ in what was paid before. */
const paidSoFar = ({ id, paidIdr, paidUnknown }: HomeDate) => `${id} ${paidIdr} ${paidUnknown}`;
