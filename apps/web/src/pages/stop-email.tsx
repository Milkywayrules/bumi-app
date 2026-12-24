import { Button } from "@app/ui";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { Page } from "../page.tsx";

/** Behind the link in a reminder. Opening it changes nothing, because some mail programs open every link. */
export function StopEmail() {
  const t = useTranslations("stopEmail");
  // It stands behind the #, so that no server writes it into a log.
  const [token] = useState(() => location.hash.slice(1));
  const [state, setState] = useState<"asking" | "busy" | "done" | "failed" | "wrong">(
    token ? "asking" : "wrong",
  );

  const stop = async () => {
    setState("busy");
    const address = `/api/v1/mail/unsubscribe?${new URLSearchParams({ token })}`;
    const answer = await fetch(address, { method: "POST" }).catch(() => null);
    setState(answer?.ok ? "done" : answer?.status === 410 || answer?.status === 400 ? "wrong" : "failed");
  };

  const open = state === "asking" || state === "busy" || state === "failed";
  return (
    <Page title={t("title")}>
      {open && <p className="mt-4 text-lg">{t("text")}</p>}
      <p role="status" className="mt-4 text-lg empty:hidden">
        {!open && t(state)}
        {state === "failed" && t("failed")}
      </p>
      {open && (
        <div className="mt-6">
          <Button disabled={state === "busy"} onClick={() => void stop()}>
            {t("stop")}
          </Button>
        </div>
      )}
    </Page>
  );
}
