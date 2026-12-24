import type { DueDate, Member } from "@app/contract";
import { useRouteContext } from "@tanstack/react-router";
import { useTranslations } from "use-intl";

/** The people around a bill. Somebody who lives alone sees nothing of it. */
export function useHousehold(members: Member[]) {
  const t = useTranslations("charge");
  const { session } = useRouteContext({ from: "__root__" });
  const myId = session!.me.id;
  const atHome = members.filter(({ state }) => state === "at_home");
  const nameOf = (id: string) => {
    if (id === myId) return t("me");
    const member = members.find(({ personId }) => personId === id);
    const name = member?.name ?? t("somebody");
    // People can change their name after they left, so it must not pass for somebody who lives here.
    return member?.state === "at_home" ? name : t("left", { name });
  };
  return {
    myId,
    isMuted: session!.home?.muted === true,
    several: atHome.length > 1,
    nameOf,
    /** For a choice, with this person first. */
    options: atHome
      .toSorted((a, b) => Number(b.personId === myId) - Number(a.personId === myId))
      .map(({ personId }) => ({ value: personId, label: nameOf(personId) })),
    /** Who takes care of this date, or null when nobody said so. */
    whoFor: ({ claimedBy, schedule }: DueDate) => {
      const id = claimedBy ?? schedule.assigneeId;
      return id === null ? null : t("takesCare", { name: nameOf(id) });
    },
  };
}
export type Household = ReturnType<typeof useHousehold>;

/** The people around a bill of any place that the lists show. In the private space there is only this person. */
export function useHouseholds(members: Member[]) {
  const personal = useRouteContext({ from: "__root__" }).session?.personal;
  const [shared, alone] = [useHousehold(members), useHousehold([])];
  return (homeId: string): Household => (homeId === personal?.id ? alone : shared);
}
