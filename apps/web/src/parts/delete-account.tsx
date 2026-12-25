import type { GoingAway } from "@app/contract";
import { Button, ButtonLink } from "@app/ui";
import { Link, useLoaderData, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useFormatter, useTranslations } from "use-intl";
import { api } from "../api.ts";
import { forgetPush } from "../push.ts";
import { accountChanged } from "../session.ts";
import { SureDialog } from "./sure-dialog.tsx";

type Ending = GoingAway["homes"][number]["ending"];

/** It cannot be undone, so it says which homes go along and which ones stay with the others. */
export function DeleteAccount() {
  const t = useTranslations("goingAway");
  const format = useFormatter();
  const { ends } = useLoaderData({ from: "/inside/settings" });
  const router = useRouter();
  const [asked, setAsked] = useState(false);
  const about = (key: "needsOwner" | "erase" | "leave", wanted: Ending) => {
    const names = ends.filter(({ ending }) => ending === wanted).map(({ name }) => name);
    return names.length > 0 ? t(key, { homes: format.list(names) }) : null;
  };
  const needsOwner = about("needsOwner", "needs_owner");
  return (
    <>
      <p>{needsOwner ?? t("text")}</p>
      <div>
        {needsOwner ? (
          <ButtonLink look="quiet" icon="people" link={<Link to="/settings/people" />}>
            {t("people")}
          </ButtonLink>
        ) : (
          <Button look="quiet" onClick={() => setAsked(true)}>
            {t("action")}
          </Button>
        )}
      </div>
      {asked && (
        <SureDialog
          title={t("title")}
          text={[t("now"), about("erase", "erase"), about("leave", "leave")].filter(Boolean).join(" ")}
          action={t("action")}
          done={t("done")}
          work={async () => {
            await api.deleteMe();
            void forgetPush().catch(() => undefined);
            accountChanged();
            // A message would go away with the person whom it is for, so the next page says it.
            await router.navigate({ to: "/sign-in", search: { ended: true }, replace: true });
          }}
          onClose={() => setAsked(false)}
        />
      )}
    </>
  );
}
