import { Toast } from "@base-ui/react/toast";
import type { ReactNode } from "react";
import { focusHeading } from "./focus.ts";
import { Icon } from "./icon.tsx";

export type Message = {
  text: string;
  undo?: { label: string; onClick: () => void };
};

type Props = {
  /** `region` is the name of the place, for a screen reader. */
  labels: { region: string; close: string };
  children: ReactNode;
};

/**
 * Wraps the whole app once, and holds the place where `useMessage` shows its line.
 * Give it a `key` made of the person and the household. Otherwise the next person on this phone
 * still sees the last line, and can undo it.
 */
export function Messages({ labels, children }: Props) {
  return (
    <Toast.Provider>
      {children}
      <Toast.Portal>
        <Toast.Viewport
          aria-label={labels.region}
          className="fixed inset-x-0 bottom-[calc(min(6rem,28vw)+env(safe-area-inset-bottom))] z-40 mx-auto w-[min(28rem,calc(100vw-2rem))] md:bottom-6"
        >
          <Lines labels={labels} />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}

function Lines({ labels }: Pick<Props, "labels">) {
  return Toast.useToastManager().toasts.map((toast) => (
    <Toast.Root
      key={toast.id}
      toast={toast}
      swipeDirection={[]}
      // To a screen reader each line is a small dialog, and that needs a name.
      aria-label={labels.region}
      data-message=""
      className="absolute inset-x-0 bottom-0 rounded-card bg-panel text-on-tint transition duration-150 data-ending-style:translate-y-3 data-ending-style:opacity-0 data-starting-style:translate-y-3 data-starting-style:opacity-0 forced-colors:border"
    >
      <Toast.Content className="flex flex-wrap items-center gap-x-2 p-1.5 ps-4">
        <Toast.Description className="min-w-0 flex-1 basis-40 py-2.5 font-medium" />
        <Toast.Action className="min-h-11 cursor-pointer rounded-control bg-scene-action px-4 font-bold text-on-scene-action focus-visible:outline-on-tint" />
        <Toast.Close
          aria-label={labels.close}
          // Base UI hides it from a screen reader until the message has the focus.
          aria-hidden={false}
          className="grid size-11 cursor-pointer place-items-center rounded-control hover:bg-scene-quiet focus-visible:outline-on-tint"
        >
          <Icon name="close" />
        </Toast.Close>
      </Toast.Content>
    </Toast.Root>
  ));
}

/**
 * Shows one line after an action, such as "Air ditandai lunas". A new line replaces the last one.
 * With `undo` it stays until it is used, closed or replaced, because nobody should have to hurry.
 */
export function useMessage() {
  const { add, close } = Toast.useToastManager();
  return ({ text, undo }: Message) => {
    const before = document.activeElement;
    let isUsed = false;
    close(); // all of them, so that the same line twice is also read twice
    const id = add({
      description: text,
      timeout: undo ? 0 : 6000,
      onClose: () => {
        isUsed = true; // it can still be pressed while it fades
        if (!document.activeElement?.closest("[data-message]")) return;
        // The person may have scrolled on since then, and the page should stay where it is.
        const stay = { preventScroll: true };
        if (before instanceof HTMLElement && before !== document.body) before.focus(stay);
        if (document.activeElement !== before) focusHeading(stay);
      },
      actionProps: undo && {
        children: undo.label,
        onClick: () => {
          if (isUsed) return;
          isUsed = true;
          close(id);
          undo.onClick();
        },
      },
    });
  };
}
