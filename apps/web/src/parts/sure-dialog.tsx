import { Button, Dialog, TextField } from "@app/ui";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api, ApiError } from "../api.ts";
import { type Says, Trouble, useFieldError, useSave } from "../work.tsx";

type Props = {
  title: string;
  text: string;
  /** What the button says, such as "Keluarkan". */
  action: string;
  /** Without it nothing is said, because the next step says enough. */
  done?: string;
  /** It can answer with another sentence than `done`, when something else happened. */
  work: () => Promise<unknown>;
  onClose: () => void;
  /** What helps in this place, for some of what can go wrong. */
  says?: Says;
};

/**
 * Asks before a step that is hard to take back. When the server wants to know who is there, it sends a code
 * to the email of the account, and the same button then takes the code as well.
 */
export function SureDialog({ title, text, action, done, work, onClose, says }: Props) {
  const t = useTranslations("sure");
  const app = useTranslations("app");
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  const { busy, problem, run, show } = useSave({ onOld: onClose });
  const wrong = useFieldError(problem);

  const sendCode = async () => {
    await api.askCodeAgain();
    setCode("");
    setNeedsCode(true);
  };
  const go = async () => {
    if (needsCode) {
      await api.proveAgain(code);
      setNeedsCode(false); // It works once, and then for ten minutes nobody asks again.
    }
    let said: string | undefined = done;
    try {
      const answer = await work();
      if (typeof answer === "string") said = answer;
    } catch (error) {
      if (error instanceof ApiError && error.code === "fresh_code_needed") return sendCode();
      throw error;
    }
    if (said) await show(said);
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(next) => !next && !busy && onClose()}
      title={title}
      description={text}
      closeLabel={app("close")}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void run(go);
        }}
        className="grid gap-5"
      >
        {needsCode && (
          <TextField
            label={t("code")}
            help={t("codeHelp")}
            name="code"
            autoComplete="one-time-code"
            inputMode="numeric"
            autoFocus
            value={code}
            onValueChange={setCode}
            error={wrong("code")}
          />
        )}
        {!wrong("code") && <Trouble problem={problem} says={says} />}
        <div className="grid gap-2">
          <Button type="submit" wide disabled={busy}>
            {action}
          </Button>
          {needsCode && (
            <Button look="quiet" wide disabled={busy} onClick={() => void run(sendCode)}>
              {t("again")}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
