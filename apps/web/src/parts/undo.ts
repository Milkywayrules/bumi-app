import { useRouter } from "@tanstack/react-router";
import { useMessage } from "@app/ui";
import { useTranslations } from "use-intl";
import { api, ApiError } from "../api.ts";
import { forgetSession } from "../session.ts";
import { outdated, useErrorText } from "../work.tsx";

/**
 * The button in a message that takes back what was just done. `changes` are the steps in the order they
 * were made. One that changed nothing is null. The page that did it can be gone by the time somebody presses
 * it, so what goes wrong stands in a message, with the button again.
 */
export function useUndo(homeId: string) {
  const app = useTranslations("app");
  const say = useMessage();
  const errorText = useErrorText();
  const router = useRouter();
  return function undoOf(changes: (string | null)[], done = app("undone")) {
    const steps = changes.filter((one) => one !== null);
    if (steps.length === 0) return {};
    const onClick = async () => {
      try {
        while (steps.length > 0) {
          await api.undo(homeId, steps.at(-1)!);
          steps.pop();
        }
        await router.invalidate({ sync: true });
        say({ text: done });
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        const isOld = outdated.includes(error.code);
        if (isOld) {
          forgetSession();
          await router.invalidate();
        }
        say({ text: errorText(error), ...(!isOld && undoOf(steps, done)) });
      }
    };
    return { undo: { label: app("undo"), onClick: () => void onClick() } };
  };
}
