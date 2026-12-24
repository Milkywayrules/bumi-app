import { Dialog as Base } from "@base-ui/react/dialog";
import type { ReactNode } from "react";
import { Icon } from "./icon.tsx";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** For screen readers and as the first line. */
  description?: string;
  closeLabel: string;
  children: ReactNode;
};

/** One short task above the page. On a phone it rises from the bottom, close to the thumb. */
export function Dialog({ open, onOpenChange, title, description, closeLabel, children }: Props) {
  return (
    <Base.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <Base.Portal>
        <Base.Backdrop className="fixed inset-0 z-40 bg-shade transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Base.Popup className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col overflow-hidden rounded-t-scene border border-hairline bg-paper text-ink transition duration-200 data-ending-style:translate-y-6 data-ending-style:opacity-0 data-starting-style:translate-y-6 data-starting-style:opacity-0 md:inset-auto md:top-1/2 md:left-1/2 md:w-[min(30rem,calc(100vw-2rem))] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-scene md:data-ending-style:-translate-y-[45%] md:data-starting-style:-translate-y-[45%]">
          <div className="overflow-y-auto px-4 pt-3 pb-7 md:p-6">
            <Base.Title className="type-display pe-12 pt-2 text-3xl leading-none">{title}</Base.Title>
            {description && (
              <Base.Description className="mt-2 text-ink-quiet">{description}</Base.Description>
            )}
            <div className="mt-5 grid gap-5">{children}</div>
          </div>
          {/* Last, so that the focus starts at the task and not at the way out. */}
          <Base.Close
            aria-label={closeLabel}
            className="absolute end-2 top-3 grid size-12 cursor-pointer place-items-center rounded-control bg-paper hover:bg-sunken md:end-4 md:top-5"
          >
            <Icon name="close" />
          </Base.Close>
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}
