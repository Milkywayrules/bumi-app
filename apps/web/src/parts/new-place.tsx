import { Button, SwitchRow } from "@app/ui";
import { useRouteContext } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api, ApiError } from "../api.ts";
import { homeZone } from "../say.ts";
import { chooseHome, forgetSession, homeOfPerson } from "../session.ts";

/** After these nobody knows whether the server saved it. */
const unsure = ["offline", "broken", "not_ready"];

/** Where something new goes: the home that was open when the form began, or the private space. */
export function useNewPlace() {
  const homeName = useTranslations("add")("homeName");
  const t = useTranslations("private");
  const { session } = useRouteContext({ from: "/inside" });
  // Another home can open its door while somebody types, and this is not for the people there.
  const [startedAt, setStartedAt] = useState(session.home);
  const isOpen = (homeId: string | undefined) =>
    session.homes.some(({ id, erasedOn }) => id === homeId && !erasedOn);
  const [wantsOnlyMe, setOnlyMe] = useState(false);
  // Once it may be saved somewhere, the next try goes there too. The server knows a repeat only within one
  // home, so another place would get a second one, and the first would stay where others see it.
  const [settled, setSettled] = useState<{ homeId: string; onlyMe: boolean } | null>(null);
  const onlyMe = settled?.onlyMe ?? wantsOnlyMe;
  // The home closed, or somebody took this person out of it. Who lives in the next one is another question.
  const isGone = startedAt !== null && !isOpen(startedAt.id) && !onlyMe && settled === null;
  // The same choice as in `homeOfPerson`, so that the button names the home that it means.
  const mine = session.homes.find(({ role, erasedOn }) => role === "owner" && !erasedOn);
  const other = session.home && isOpen(session.home.id) ? session.home : (mine ?? null);
  // The home that may have the first try, when this person cannot go there any more.
  const [leftIn, setLeftIn] = useState<string | null>(null);

  return {
    onlyMe,
    /** The person has to choose a place first. */
    isGone,
    /** Saves it there, and gives back what the server answers. */
    save: async <Saved,>(work: (homeId: string) => Promise<Saved>): Promise<Saved> => {
      const homeId =
        settled?.homeId ??
        (onlyMe
          ? await api.openPrivateSpace({ timeZone: session.home?.timeZone ?? homeZone() })
          : (startedAt ?? (await homeOfPerson(homeName)))
        ).id;
      setSettled({ homeId, onlyMe });
      try {
        const saved = await work(homeId);
        // So that they see what they just added.
        if (onlyMe) forgetSession();
        else chooseHome(homeId);
        return saved;
      } catch (error) {
        // A clear no to the first try means that nothing is there. Later, the first one can still be there.
        const isNo = error instanceof ApiError && !unsure.includes(error.code);
        const isShut = isNo && ["not_found", "home_is_closing"].includes(error.code);
        if (isNo && (settled === null || isShut)) setSettled(null);
        if (isShut && settled !== null && !onlyMe) setLeftIn(startedAt?.name ?? homeName);
        throw error;
      }
    },
    question: (busy: boolean) => (
      <>
        {leftIn && <p role="alert">{t("leftIn", { home: leftIn })}</p>}
        {isGone && (
          <div role="alert" className="grid justify-items-start gap-2">
            <p className="font-semibold">{t("placeGone", { home: startedAt.name })}</p>
            <Button look="quiet" onClick={() => setStartedAt(other)}>
              {t("placeInstead", { home: other?.name ?? homeName })}
            </Button>
          </div>
        )}
        {/* Before the first bill there is nobody to hide it from, and one question less to answer. */}
        {session.places.length > 0 && (
          <SwitchRow
            label={t("title")}
            detail={t(settled && !busy ? "settled" : "switch")}
            checked={onlyMe}
            disabled={busy || settled !== null}
            onChange={setOnlyMe}
          />
        )}
      </>
    ),
  };
}
