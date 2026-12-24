import type { Day, DueDate } from "@app/contract";
import { lazy, type ReactNode, Suspense, useEffect, useRef, useState } from "react";

// Most visits only look, so the form does not hold up the page.
const load = () => import("./pay-dialog.tsx");
const PayDialog = lazy(async () => ({ default: (await load()).PayDialog }));

/** Opens the question for one date. The answer has the button and the place where the question appears. */
export function usePay({ homeId, today }: { homeId: string; today: Day }) {
  const [asked, setAsked] = useState<{ date: DueDate; today: Day; clientId: string } | null>(null);
  // It stays while the dialog closes, so that its words do not vanish first.
  const [open, setOpen] = useState(false);
  // The same id for the same date, also after a lost answer, so that nobody pays twice.
  const ids = useRef(new Map<string, string>());
  // It should also open when the connection is gone by then.
  useEffect(() => void load().catch(() => undefined), []);
  const ask = (date: DueDate) => {
    const clientId = ids.current.get(date.id) ?? crypto.randomUUID();
    ids.current.set(date.id, clientId);
    setAsked({ date, today, clientId });
    setOpen(true);
  };
  const dialog: ReactNode = asked && (
    <Suspense>
      <PayDialog
        // What was typed stays until the date changes, or the day.
        key={`${asked.date.id} ${asked.date.version} ${asked.today}`}
        homeId={homeId}
        {...asked}
        open={open}
        onOpenChange={setOpen}
      />
    </Suspense>
  );
  return { ask, dialog };
}
