import type { DueDate, Member } from "@app/contract";
import { useRouteContext } from "@tanstack/react-router";
import { useTranslations } from "use-intl";

/** The people around a bill. Somebody who lives alone sees nothing of it. */
export function useHousehold(members: Member[]) {
  const t = useTranslations("charge");
  const { session } = useRouteContext({ from: "__root__" });
  const myId = session!.me.id;
  const atHome = members.filter(({ state }) => state === "at_home");
  const nameOf = (id: string) =>
    id === myId ? t("me") : (members.find(({ personId }) => personId === id)?.name ?? t("somebody"));
  return {
    myId,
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
