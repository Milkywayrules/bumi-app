import type { DueDate } from "@app/contract";
import { Button } from "@app/ui";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { useSave } from "../work.tsx";
import type { Household } from "./household.ts";

type Props = { homeId: string; date: DueDate; household: Household; look: "quiet" | "scene-quiet" };

/** "Saya urus": the others at home are not reminded of this date any more. */
export function Claim({ homeId, date, household: { several, myId, isMuted }, look }: Props) {
  const t = useTranslations("charge");
  const { busy, save } = useSave({ inMessage: true });
  if (!several) return null;
  const isMine = date.claimedBy === myId;
  return (
    <Button
      look={look}
      disabled={busy}
      onClick={() =>
        void save(
          () => api.changeDate(homeId, date.id, { version: date.version, claimed: !isMine }),
          t(isMine ? "released" : isMuted ? "claimedMuted" : "claimed"),
        )
      }
    >
      {t(isMine ? "release" : "claim")}
    </Button>
  );
}
