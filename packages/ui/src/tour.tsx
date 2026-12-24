import { Popover } from "@base-ui/react/popover";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Button } from "./button.tsx";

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

type Found = TourStep & { element: HTMLElement };

/** Only what is seen, because the menu has its button twice and hides one. */
const find = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].find((one) => one.getClientRects().length > 0);

/** Draw it when the person asks for the tour, on a page that is already drawn. */
export function Tour({ steps, labels, onEnd }: Props) {
  const [found, setFound] = useState<readonly Found[]>([]);
  const [at, setAt] = useState(0);
  const next = useRef<HTMLButtonElement>(null);
  const start = useRef({ steps, onEnd });

  useEffect(() => {
    const here = start.current.steps.flatMap((step) => {
      const element = find(`[data-tour="${step.target}"]`);
      return element ? [{ ...step, element }] : [];
    });
    if (here.length > 0) setFound(here);
    else start.current.onEnd({ finished: false, step: 0 });
  }, []);

  const step = found[at];
  const element = step?.element;
  useEffect(() => {
    element?.scrollIntoView({ block: "center", behavior: "instant" });
    // "Back" is gone on the first step, and it may have had the focus.
    next.current?.focus({ preventScroll: true });
  }, [element]);
  if (!step) return null;

  const isLast = at === found.length - 1;
  const end = (finished: boolean) => {
    onEnd({ finished, step: at });
    const heading = find("h1");
    heading?.setAttribute("tabindex", "-1");
    // After the tour is gone, because until then it holds the focus.
    requestAnimationFrame(() => heading?.focus());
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
        <Light element={step.element} />
        <Popover.Positioner
          anchor={step.element}
          sideOffset={16}
          collisionPadding={16}
          // Beside a tall element there is no room, so there the step may lie on top of it.
          collisionAvoidance={{
            side: step.element.offsetHeight > innerHeight / 2 ? "shift" : "flip",
            fallbackAxisSide: "none",
          }}
          className="z-50 transition-[top,left,right,bottom,transform] duration-200"
        >
          <Popover.Popup
            initialFocus={next}
            finalFocus={false}
            onKeyDown={onKeyDown}
            className="max-h-[80dvh] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-card bg-paper p-5 text-ink forced-colors:border"
          >
            <div aria-live="polite">
              <p className="font-medium text-ink-quiet">{labels.progress(at + 1, found.length)}</p>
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
function Light({ element }: { element: Element }) {
  const light = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const place = () => {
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
  }, [element]);
  return (
    <div className="fixed inset-0 z-40 overflow-hidden">
      <div
        ref={light}
        className="absolute rounded-card shadow-[0_0_0_3px_var(--scene-action),0_0_0_200vmax_var(--shade)] transition-[top,left,width,height] duration-200 forced-colors:border-4"
      />
    </div>
  );
}
