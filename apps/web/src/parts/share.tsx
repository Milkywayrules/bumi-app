import type { Home, WholeThing } from "@app/contract";
import { Button, Choice, Dialog, useMessage } from "@app/ui";
import { useNavigate, useRouteContext, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { chooseHome, forgetSession } from "../session.ts";
import { Trouble, useWork } from "../work.tsx";
import { usePrivate } from "./private.ts";

type Props = { homeId: string; thing: WholeThing };
type Asked = Props & { onClose: () => void };
const ways = ["everything", "fresh_start"] as const;

/** From "Hanya saya" to a shared home, or a copy the other way. */
export function Share({ homeId, thing }: Props) {
  const t = useTranslations("private");
  const { homes } = useRouteContext({ from: "/inside" }).session;
  const { isPrivate } = usePrivate();
  const [open, setOpen] = useState(false);
  const theirs = homes.filter(({ erasedOn }) => erasedOn === null);
  const isMine = isPrivate(homeId);
  if (isMine && theirs.length === 0) return null;
  const asked = { homeId, thing, onClose: () => setOpen(false) };
  return (
    <>
      <Button look="quiet" onClick={() => setOpen(true)}>
        {t(isMine ? "share.action" : "copy.action")}
      </Button>
      {open && (isMine ? <ShareDialog {...asked} homes={theirs} /> : <CopyDialog {...asked} />)}
    </>
  );
}

/** Goes to the thing where it is now, and says what happened. */
function useArrive() {
  const navigate = useNavigate();
  const router = useRouter();
  const say = useMessage();
  return async (thingId: string, isMine: boolean, text: string) => {
    forgetSession();
    await navigate({ to: "/things/$thingId", params: { thingId }, search: isMine ? { private: true } : {} });
    await router.invalidate({ sync: true });
    say({ text });
  };
}

/** Nobody can take this back, so it says first what the others will see. */
function ShareDialog({
  homeId,
  thing: { id, name: thing, version },
  homes,
  onClose,
}: Asked & { homes: Home[] }) {
  const t = useTranslations("private.share");
  const app = useTranslations("app");
  const arrive = useArrive();
  const chosen = useRouteContext({ from: "/inside" }).session.home;
  const [to, setTo] = useState(homes.find((one) => one.id === chosen?.id)?.id ?? homes[0]!.id);
  const [keep, setKeep] = useState<(typeof ways)[number]>("everything");
  const [clientId] = useState(() => crypto.randomUUID());
  const { busy, problem, run } = useWork({ onOld: onClose });
  const home = homes.find((one) => one.id === to)!.name;
  const isBinFull = keep === "everything" && problem?.code === "bin_not_empty";

  const share = () =>
    run(async () => {
      const place = await api.shareThing(
        homeId,
        id,
        keep === "everything" ? { keep, version, to, eraseBin: isBinFull } : { keep, version, to, clientId },
      );
      chooseHome(place.homeId);
      await arrive(place.thingId, false, t("done", { thing, home }));
    });
  return (
    <Dialog
      open
      onOpenChange={(next) => !next && !busy && onClose()}
      title={t("title", { thing })}
      description={t("text", { home })}
      closeLabel={app("close")}
    >
      {homes.length > 1 && (
        <div className="grid gap-2">
          <span aria-hidden="true" className="font-semibold">
            {t("where")}
          </span>
          <Choice
            label={t("where")}
            options={homes.map((one) => ({ value: one.id, label: one.name }))}
            value={to}
            onChange={setTo}
          />
        </div>
      )}
      <div className="grid gap-2">
        <span aria-hidden="true" className="font-semibold">
          {t("what")}
        </span>
        <Choice
          label={t("what")}
          options={ways.map((value) => ({ value, label: t(`ways.${value}`) }))}
          value={keep}
          onChange={setKeep}
        />
        <p className="text-ink-quiet">{t(`texts.${keep}`)}</p>
      </div>
      {isBinFull ? (
        <p role="alert">{t("bin", { thing })}</p>
      ) : (
        <Trouble problem={problem} full={t("full", { home })} />
      )}
      <Button wide disabled={busy} onClick={() => void share()}>
        {t(isBinFull ? "goAndErase" : "go", { home })}
      </Button>
    </Dialog>
  );
}

function CopyDialog({ homeId, thing: { id, name: thing }, onClose }: Asked) {
  const t = useTranslations("private.copy");
  const app = useTranslations("app");
  const arrive = useArrive();
  const [clientId] = useState(() => crypto.randomUUID());
  const { busy, problem, run } = useWork({ onOld: onClose });
  const copy = () =>
    run(async () => {
      const place = await api.copyThing(homeId, id, { clientId });
      await arrive(place.thingId, true, t("done", { thing }));
    });
  return (
    <Dialog
      open
      onOpenChange={(next) => !next && !busy && onClose()}
      title={t("title", { thing })}
      description={t("text")}
      closeLabel={app("close")}
    >
      <Trouble problem={problem} />
      <Button wide disabled={busy} onClick={() => void copy()}>
        {t("go")}
      </Button>
    </Dialog>
  );
}
