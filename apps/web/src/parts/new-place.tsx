import type { Home } from "@app/contract";
import { SwitchRow } from "@app/ui";
import { useRouteContext } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { homeZone } from "../say.ts";
import { chooseHome, forgetSession, homeOfPerson } from "../session.ts";

/** Where something new goes: the home that was open when the form began, or the private space. */
export function useNewPlace() {
  const homeName = useTranslations("add")("homeName");
  const mine = useTranslations("private");
  const { session } = useRouteContext({ from: "/inside" });
  // Another home can open its door while somebody types, and this is not for the people there.
  const [startedAt] = useState(session.home);
  const isStillThere = session.homes.some(({ id, erasedOn }) => id === startedAt?.id && !erasedOn);
  const [onlyMe, setOnlyMe] = useState(false);
  return {
    onlyMe,
    find: async (): Promise<Pick<Home, "id">> =>
      onlyMe
        ? api.openPrivateSpace({ timeZone: session.home?.timeZone ?? homeZone() })
        : ((isStillThere ? startedAt : null) ?? homeOfPerson(homeName)),
    /** So that they see what they just added. */
    show: (homeId: string) => (onlyMe ? forgetSession() : chooseHome(homeId)),
    // Before the first bill there is nobody to hide it from, and one question less to answer.
    question: session.places.length > 0 && (
      <SwitchRow label={mine("title")} detail={mine("switch")} checked={onlyMe} onChange={setOnlyMe} />
    ),
  };
}
