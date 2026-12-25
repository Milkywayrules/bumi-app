import { Button, ButtonLink, Dialog, useMessage } from "@app/ui";
import { useLoaderData, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Trouble, useSave, useWork } from "../work.tsx";
import { QrCode } from "./qr-code.tsx";

/** Messages in a chat, for a person who agreed to that. It is not here when the server has no bot. */
export function Telegram() {
  const t = useTranslations("settings");
  const { channels } = useLoaderData({ from: "/inside/settings" });
  const [asked, setAsked] = useState(false);
  const { busy, problem, save } = useSave();
  const channel = channels.items.find(({ kind }) => kind === "telegram");
  if (!channel && !channels.offers.includes("telegram")) return null;
  const person = channel?.label ?? "Telegram";
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-52">
          <span className="font-semibold">{t("telegram")}</span>
          <br />
          <span className="wrap-anywhere text-ink-quiet">
            {!channel
              ? t("telegramDetail")
              : t(channel.status === "broken" ? "telegramBroken" : "telegramOn", { person })}
          </span>
        </p>
        {channel ? (
          <Button
            look="quiet"
            disabled={busy}
            onClick={() => void save(() => api.disconnect(channel.id), t("telegramIsOff"))}
          >
            {t("telegramOff")}
          </Button>
        ) : (
          <Button look="quiet" onClick={() => setAsked(true)}>
            {t("telegramConnect")}
          </Button>
        )}
      </div>
      <Trouble problem={problem} />
      {asked && <Connect onClose={() => setAsked(false)} />}
    </>
  );
}

function Connect({ onClose }: { onClose: () => void }) {
  const t = useTranslations("settings");
  const app = useTranslations("app");
  const say = useMessage();
  const router = useRouter();
  const [address, setAddress] = useState<string | null>(null);
  const { busy, problem, run } = useWork();

  // The answer is given in Telegram, maybe on another device, so the page looks for it.
  useEffect(() => {
    if (!address) return;
    let isOver = false;
    const look = async () => {
      if (document.hidden) return;
      const answer = await api.channels().catch(() => null);
      if (isOver || !answer?.items.some(({ kind }) => kind === "telegram")) return;
      isOver = true;
      await router.invalidate({ sync: true });
      onClose();
      say({ text: t("telegramDone") });
    };
    const timer = setInterval(() => void look(), 3_000);
    const onReturn = () => void look();
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      isOver = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [address, onClose, router, say, t]);

  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t(address ? "telegramOpenTitle" : "telegramAsk")}
      description={t(address ? "telegramOpenText" : "telegramAskText")}
      closeLabel={app("close")}
    >
      {address ? (
        <>
          <ButtonLink wide link={<a href={address} target="_blank" rel="noreferrer" />}>
            {t("telegramOpen")}
          </ButtonLink>
          <QrCode text={address} label={t("telegramQr")} />
          <p role="status" className="text-center text-ink-quiet">
            {t("telegramWaiting")}
          </p>
        </>
      ) : (
        <>
          <Trouble problem={problem} />
          <Button
            wide
            disabled={busy}
            onClick={() => void run(async () => setAddress((await api.linkTelegram()).address))}
          >
            {t("telegramAgree")}
          </Button>
        </>
      )}
    </Dialog>
  );
}
