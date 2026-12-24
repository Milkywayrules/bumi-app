import { Popover } from "@base-ui/react/popover";
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "./button.tsx";
import { findSeen, focusHeading } from "./focus.ts";

export type TourStep = {
  /** The `data-tour` of the element. A step whose element is not on the page is left out. */
  target: string;
  title: string;
  text: string;
};

type Props = {
  /** At most four. More than that, and few people reach the end. */
  steps: readonly TourStep[];
  labels: {
    next: string;
    back: string;
    skip: string;
    finish: string;
    /** Such as "2 dari 4". */
    progress: (step: number, of: number) => string;
  };
  /** `step` counts from 0. After it, the focus is on the heading of the page. */
  onEnd: (result: { finished: boolean; step: number }) => void;
};

type Spot = { element: HTMLElement; side: "top" | "bottom" };

const elementOf = ({ target }: TourStep) => findSeen(`[data-tour="${target}"]`);

/** Draw it when the person asks for the tour, on a page that is already drawn. */
export function Tour({ steps, labels, onEnd }: Props) {
  const [left, setLeft] = useState(steps);
  const [at, setAt] = useState(0);
  const [spot, setSpot] = useState<Spot | null>(null);
  const next = useRef<HTMLButtonElement>(null);
  const step = left[at];

  // Again on every step and whenever the page changes, such as when a phone is turned.
  const look = useCallback(() => {
    if (!step) return;
    const element = elementOf(step);
    if (!element) {
      setLeft((before) => before.filter((one) => one !== step));
      setAt((before) => Math.max(0, Math.min(before, left.length - 2)));
      return;
    }
    element.scrollIntoView({ block: "center", behavior: "instant" });
    const { top, bottom } = element.getBoundingClientRect();
    setSpot({ element, side: innerHeight - bottom >= top ? "bottom" : "top" });
  }, [step, left.length]);
  useEffect(() => {
    look();
    // "Back" is gone on the first step, and it may have had the focus.
    next.current?.focus({ preventScroll: true });
    addEventListener("resize", look);
    return () => removeEventListener("resize", look);
  }, [look]);

  // Only once the page is there, because the tour may be drawn together with it.
  const start = useRef(steps);
  useEffect(() => setLeft(start.current.filter(elementOf)), []);

  const ended = useRef(onEnd);
  const isEmpty = left.length === 0;
  useEffect(() => {
    if (!isEmpty) return;
    ended.current({ finished: false, step: 0 });
    requestAnimationFrame(() => focusHeading());
  }, [isEmpty]);
  if (!step || !spot) return null;

  const isLast = at === left.length - 1;
  const end = (finished: boolean) => {
    onEnd({ finished, step: at });
    // After the tour is gone, because until then it holds the focus.
    requestAnimationFrame(() => focusHeading());
  };
  const goOn = () => (isLast ? end(true) : setAt(at + 1));
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowRight" && !isLast) setAt(at + 1);
    if (event.key === "ArrowLeft" && at > 0) setAt(at - 1);
  };

  return (
    <Popover.Root
      open
      modal
      onOpenChange={(_open, { reason }) => {
        // A press beside the step is often a slip, so it does nothing.
        if (reason === "escape-key") end(false);
      }}
    >
      <Popover.Portal>
        <Light element={spot.element} onLost={look} />
        <Popover.Positioner
          anchor={spot.element}
          side={spot.side}
          sideOffset={16}
          collisionPadding={16}
          // Without enough room, such as on a phone on its side, the step lies on top of the element.
          collisionAvoidance={{ side: "shift", fallbackAxisSide: "none" }}
          className="z-50 transition-[top,left,right,bottom,transform] duration-200"
        >
          <Popover.Popup
            initialFocus={next}
            finalFocus={false}
            onKeyDown={onKeyDown}
            className="max-h-[80dvh] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-card bg-paper p-5 text-ink forced-colors:border"
          >
            <div aria-live="polite">
              <p className="font-medium text-ink-quiet">{labels.progress(at + 1, left.length)}</p>
              <Popover.Title className="type-display mt-1 text-2xl leading-tight">{step.title}</Popover.Title>
              <Popover.Description className="mt-1.5">{step.text}</Popover.Description>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              {!isLast && (
                <button
                  type="button"
                  onClick={() => end(false)}
                  className="-ms-3 me-auto min-h-12 cursor-pointer rounded-control px-3 font-semibold hover:bg-sunken"
                >
                  {labels.skip}
                </button>
              )}
              {at > 0 && (
                <Button look="quiet" onClick={() => setAt(at - 1)}>
                  {labels.back}
                </Button>
              )}
              {/* Base UI keeps the focus inside only when it finds its own `Close`. */}
              <Popover.Close
                render={
                  <Button ref={next} onClick={goOn}>
                    {isLast ? labels.finish : labels.next}
                  </Button>
                }
              />
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Leaves one element bright and darkens the rest, which cannot be pressed meanwhile. */
function Light({ element, onLost }: { element: HTMLElement; onLost: () => void }) {
  const light = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const place = () => {
      if (element.getClientRects().length === 0) return onLost();
      const { top, left, width, height } = element.getBoundingClientRect();
      const edge = 6;
      Object.assign(light.current!.style, {
        top: `${top - edge}px`,
        left: `${left - edge}px`,
        width: `${width + 2 * edge}px`,
        height: `${height + 2 * edge}px`,
      });
    };
    place();
    const size = new ResizeObserver(place);
    size.observe(element);
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => {
      size.disconnect();
      removeEventListener("resize", place);
      removeEventListener("scroll", place, true);
    };
  }, [element, onLost]);
  return (
    // A press here would take the focus, and with it the arrow keys, out of the step.
    <div className="fixed inset-0 z-40 overflow-hidden" onMouseDown={(event) => event.preventDefault()}>
      <div
        ref={light}
        data-testid="light"
        className="absolute rounded-card shadow-[0_0_0_3px_var(--scene-action),0_0_0_200vmax_var(--shade)] transition-[top,left,width,height] duration-200 forced-colors:border-4"
      />
    </div>
  );
}
