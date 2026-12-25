import type { ClaimState, Home, Member } from "@app/contract";
import { Button, Choice } from "@app/ui";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading } from "../page.tsx";
import { homeZone, phoneZone, todayAt, useWords } from "../say.ts";
import { Trouble, useSave } from "../work.tsx";
import { SureDialog } from "./sure-dialog.tsx";

const steps = { claim: api.claimHome, cancel: api.cancelClaim, takeBack: api.takeHomeBack };

type Props = { home: Home; myId: string; claim: ClaimState };

/** What happens when the owner of a home is gone, for whoever wants to take over and for whoever comes back. */
export function Ownership({ home, myId, claim: { mayClaim, waiting, taken } }: Props) {
  const t = useTranslations("ownership");
  const people = useTranslations("people");
  const words = useWords();
  const [asked, setAsked] = useState<"claim" | "cancel" | "takeBack" | null>(null);
  const dayOf = (moment: string) => words.day(todayAt(phoneZone() ?? homeZone(), new Date(moment)));
  const nameOf = (name: string | null) => name ?? people("noName");
  const mine = waiting.find(({ isMine }) => isMine);
  if (!mayClaim && waiting.length === 0 && !taken) return null;
  const values = {
    home: home.name,
    name: nameOf(taken?.name ?? null),
    days: home.successorId === myId ? "14" : "30",
  };
  return (
    <section className="grid gap-3">
      <Heading>{t(taken ? "takenTitle" : "title")}</Heading>
      {waiting.map(({ name, isMine, on }) => (
        <p key={on}>{t(isMine ? "waitingMine" : "waiting", { name: nameOf(name), day: dayOf(on) })}</p>
      ))}
      {taken && (
        <p>
          {t(taken.isMine ? "takenMine" : home.role === "owner" ? "takenFromMe" : "taken", {
            name: values.name,
            day: dayOf(taken.until),
          })}
        </p>
      )}
      {mayClaim && <p>{t("text")}</p>}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {mayClaim && <Button onClick={() => setAsked("claim")}>{t("claim.action")}</Button>}
        {mine && (
          <Button look="quiet" onClick={() => setAsked("cancel")}>
            {t("cancel.action")}
          </Button>
        )}
        {taken && !taken.isMine && home.role === "owner" && (
          <Button onClick={() => setAsked("takeBack")}>{t("takeBack.action")}</Button>
        )}
      </div>
      {asked && (
        <SureDialog
          title={t(`${asked}.title`, values)}
          text={t(`${asked}.text`, values)}
          action={t(`${asked}.action`)}
          done={t(`${asked}.done`, values)}
          work={() => steps[asked](home.id)}
          onClose={() => setAsked(null)}
        />
      )}
    </section>
  );
}

/** Who may take over sooner. An owner chooses it while they are still here. */
export function Successor({ home, members }: { home: Home; members: Member[] }) {
  const t = useTranslations("ownership");
  const people = useTranslations("people");
  const { problem, save } = useSave();
  const nobody = "nobody";
  // Whoever was chosen can have become an owner since then.
  const chosen = members.find(({ personId }) => personId === home.successorId)?.personId ?? nobody;
  return (
    <section className="grid gap-3">
      <Heading>{t("successor")}</Heading>
      <p>{t("successorText")}</p>
      <Choice
        label={t("successor")}
        options={[
          { value: nobody, label: t("nobody") },
          ...members.map(({ personId, name }) => ({ value: personId, label: name ?? people("noName") })),
        ]}
        value={chosen}
        onChange={(next) =>
          void save(() =>
            api.changeHome(home.id, {
              version: home.version,
              successorId: next === nobody ? null : next,
            }),
          )
        }
      />
      <Trouble problem={problem} />
    </section>
  );
}
