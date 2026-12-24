import type { HomesOfPerson } from "@app/contract";
import { Button } from "@app/ui";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Trouble, useSave } from "../work.tsx";

/** Homes where an owner still has to say yes. Until then they show only their name. */
export function Waiting({ personId, homes }: { personId: string; homes: HomesOfPerson["waiting"] }) {
  const t = useTranslations("join");
  const { busy, problem, save } = useSave();
  return (
    <>
      <ul className="grid list-none gap-4">
        {homes.map(({ id, name }) => (
          <li key={id} className="grid gap-3">
            <p>{t("waitingText", { home: name })}</p>
            <div className="flex flex-wrap gap-2">
              <Button look="quiet" disabled={busy} onClick={() => void save(async () => {}, t("checked"))}>
                {t("check")}
              </Button>
              <Button
                look="quiet"
                disabled={busy}
                onClick={() => void save(() => api.leaveHome(id, personId), t("takenBack"))}
              >
                {t("takeBack")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Trouble problem={problem} />
    </>
  );
}
