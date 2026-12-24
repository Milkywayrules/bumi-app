import type { DueDate } from "@app/contract";
import { lazy, type ReactNode, Suspense, useState } from "react";
import type { Way } from "./pay-dialog.tsx";

// Most visits only look, so the form waits until somebody needs it.
const PayDialog = lazy(async () => ({ default: (await import("./pay-dialog.tsx")).PayDialog }));

/** Opens the question for one date. The answer has the button and the place where the question appears. */
export function usePay(way: Way): { ask: (date: DueDate) => void; dialog: ReactNode } {
  const [date, setDate] = useState<DueDate | null>(null);
  // It stays while the dialog closes, so that its words do not vanish first.
  const [open, setOpen] = useState(false);
  return {
    ask: (one) => {
      setDate(one);
      setOpen(true);
    },
    dialog: date && (
      <Suspense>
        <PayDialog
          key={`${date.id} ${date.version}`}
          {...way}
          date={date}
          open={open}
          onOpenChange={setOpen}
        />
      </Suspense>
    ),
  };
}
