import type { Day, DueDate } from "@app/contract";
import type { Household } from "./household.ts";
import { lazy, type ReactNode, Suspense, useEffect, useRef, useState } from "react";

// Most visits only look, so the form does not hold up the page.
const load = () => import("./pay-dialog.tsx");
const PayDialog = lazy(async () => ({ default: (await load()).PayDialog }));

type Place = { homeId: string; today: Day; household: Household };

/** Opens the question for one date. The answer has the button and the place where the question appears. */
export function usePay({ homeId, today, household }: Place) {
  const [asked, setAsked] = useState<{ date: DueDate; today: Day; clientId: string } | null>(null);
  // It stays while the dialog closes, so that its words do not vanish first.
  const [open, setOpen] = useState(false);
  // The same id for the same date, also after a lost answer, so that nobody pays twice. After a part of the
  // bill, or when somebody took a payment back, the next one is another payment.
  const ids = useRef(new Map<string, string>());
  // It should also open when the connection is gone by then.
  useEffect(() => void load().catch(() => undefined), []);
  const ask = (date: DueDate) => {
    const payment = `${paidSoFar(date)} ${date.version}`;
    const clientId = ids.current.get(payment) ?? crypto.randomUUID();
    ids.current.set(payment, clientId);
    setAsked({ date, today, clientId });
    setOpen(true);
  };
  const dialog: ReactNode = asked && (
    <Suspense>
      <PayDialog
        // What was typed stays until the date changes, or the day.
        key={`${paidSoFar(asked.date)} ${asked.date.version} ${asked.today}`}
        homeId={homeId}
        household={household}
        {...asked}
        open={open}
        onOpenChange={setOpen}
      />
    </Suspense>
  );
  return { ask, dialog };
}

/** Two payments for one date differ in what was paid before. */
const paidSoFar = ({ id, paidIdr, paidUnknown }: DueDate) => `${id} ${paidIdr} ${paidUnknown}`;
