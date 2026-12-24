import { Toast } from "@base-ui/react/toast";
import type { ReactNode } from "react";
import { Icon } from "./icon.tsx";

export type Message = {
  text: string;
  undo?: { label: string; onClick: () => void };
};

/** Wraps the whole app once, and holds the place where `useMessage` shows its line. */
export function Messages({ closeLabel, children }: { closeLabel: string; children: ReactNode }) {
  return (
    <Toast.Provider>
      {children}
      <Toast.Portal>
        <Toast.Viewport className="fixed inset-x-0 bottom-[calc(min(6rem,28vw)+env(safe-area-inset-bottom))] z-40 mx-auto w-[min(28rem,calc(100vw-2rem))] md:bottom-6">
          <Current closeLabel={closeLabel} />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}

function Current({ closeLabel }: { closeLabel: string }) {
  return Toast.useToastManager().toasts.map((toast) => (
    <Toast.Root
      key={toast.id}
      toast={toast}
      swipeDirection={[]}
      className="rounded-card bg-panel text-on-tint transition duration-150 data-ending-style:translate-y-3 data-ending-style:opacity-0 data-starting-style:translate-y-3 data-starting-style:opacity-0 forced-colors:border"
    >
      <Toast.Content className="flex flex-wrap items-center gap-x-2 p-1.5 ps-4">
        <Toast.Description className="min-w-0 flex-1 basis-40 py-2.5 font-medium" />
        <Toast.Action className="min-h-11 cursor-pointer rounded-control bg-scene-action px-4 font-bold text-on-scene-action focus-visible:outline-on-tint" />
        <Toast.Close
          aria-label={closeLabel}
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
    add({
      id: "message",
      description: text,
      timeout: undo ? 0 : 6000,
      actionProps: undo && {
        children: undo.label,
        onClick: () => {
          close("message");
          undo.onClick();
        },
      },
    });
  };
}
