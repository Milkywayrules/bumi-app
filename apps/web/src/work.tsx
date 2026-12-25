import { type FieldProblem, limits } from "@app/contract";
import { Icon, type Message, useMessage } from "@app/ui";
import { useRouter } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { ApiError } from "./api.ts";
import { forgetSession } from "./session.ts";

// Somebody else at home was faster, so what this page shows is old.
export const outdated = ["stale", "already_closed", "not_found", "home_is_closing"];

/**
 * Runs one thing at a time, and keeps what went wrong until the next try. When the page turns out to be old,
 * it fetches everything again and says so in a message. `onOld` closes the form with the old values.
 * `inMessage` is for a button that has no place for what went wrong.
 */
type How = { onOld?: () => void; inMessage?: boolean };
export function useWork({ onOld, inMessage = false }: How = {}) {
  const t = useTranslations("errors");
  const say = useMessage();
  const errorText = useErrorText();
  const router = useRouter();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ApiError | null>(null);
  const run = async (work: () => Promise<void>) => {
    if (running.current) return; // the second press of a quick thumb
    running.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (outdated.includes(error.code)) {
        forgetSession();
        await router.invalidate({ sync: true });
        onOld?.();
        say({ text: t(error.code as "stale") });
        return;
      }
      if (inMessage) say({ text: errorText(error) });
      else setProblem(error);
      if (error.code === "sign_in_needed") {
        forgetSession();
        await router.invalidate();
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, problem, run };
}

/** Saves something and shows it everywhere at once. */
export function useSave(how: How = {}) {
  const router = useRouter();
  const say = useMessage();
  const saved = useTranslations("settings")("saved");
  const work = useWork(how);
  const show = async (text = saved, more: Pick<Message, "undo"> = {}) => {
    forgetSession();
    await router.invalidate({ sync: true });
    say({ text, ...more });
  };
  const save = (change: () => Promise<unknown>, text?: string) =>
    work.run(async () => {
      await change();
      await show(text);
    });
  return { ...work, save, show };
}

/** What went wrong, as a sentence. */
export function useErrorText() {
  const t = useTranslations();
  return ({ code }: ApiError) =>
    code === "offline" ? t("app.offline") : t(`errors.${code}`, { most: limits.proofs });
}

export type Says = Partial<Record<ApiError["code"], string>> | undefined;
type TroubleProps = { problem: ApiError | null; full?: string; says?: Says };
/** What went wrong with the whole form, read out as soon as it appears. `full` and `says` tell what helps here. */
export function Trouble({ problem, full, says = full ? { full } : {} }: TroubleProps) {
  const say = useErrorText();
  return (
    <p role="alert" className="flex items-start gap-1.5 font-semibold text-late empty:hidden">
      {problem && (
        <>
          <Icon name="alert" className="mt-0.5 size-[1.1em]" />
          {says[problem.code] ?? say(problem)}
        </>
      )}
    </p>
  );
}

/** The sentence below one field, when the server refused it. */
export function useFieldError(problem: ApiError | null) {
  const t = useTranslations("fields");
  return (path: string) => {
    const found: FieldProblem | undefined = problem?.fields.find((one) => one.path.endsWith(path));
    return found && t(found.code);
  };
}
