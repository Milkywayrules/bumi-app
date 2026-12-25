import { brand, type ChannelList } from "@app/contract";
import { Button, useMessage } from "@app/ui";
import { useRouteContext } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading } from "../page.tsx";
import { forgetPush, type PushNeeds, pushNeeds, turnOnPush } from "../push.ts";
import { Trouble, useSave } from "../work.tsx";

const app = { app: brand.name };

function usePush({ items, pushKey }: ChannelList) {
  const t = useTranslations("push");
  const { session } = useRouteContext({ from: "/inside" });
  const say = useMessage();
  const { busy, problem, run, save, show } = useSave();
  const [needs, setNeeds] = useState<PushNeeds>(pushNeeds);
  const turnOn = () =>
    void run(async () => {
      const how = await turnOnPush(session.me.id, pushKey!);
      setNeeds(pushNeeds());
      if (how === "on") await show(t("isOn"));
      else if (how === "failed") say({ text: t("failed") });
    });
  return {
    channel: items.find(({ isThis }) => isThis),
    needs: pushKey ? needs : null,
    busy,
    problem,
    turnOn,
    save,
  };
}

/** The reminders of this one browser. The others are switched off by signing them out. */
export function Push({ channels }: { channels: ChannelList }) {
  const t = useTranslations("push");
  const { channel, needs, busy, problem, turnOn, save } = usePush(channels);
  if (!needs) return null;
  const isOn = channel?.status === "on" && needs === "nothing";
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-52">
          <span className="font-semibold">{t("title")}</span>
          <br />
          <span className="text-ink-quiet">
            {t(needs !== "nothing" ? needs : isOn ? "on" : channel ? "broken" : "detail", app)}
          </span>
        </p>
        {needs === "nothing" && !isOn && (
          <Button look="quiet" disabled={busy} onClick={turnOn}>
            {t("turnOn")}
          </Button>
        )}
        {isOn && (
          <div className="flex flex-wrap gap-2">
            <Button
              look="quiet"
              disabled={busy}
              onClick={() => void save(() => api.testChannel(channel.id), t("tested"))}
            >
              {t("test")}
            </Button>
            <Button
              look="quiet"
              disabled={busy}
              onClick={() =>
                void save(async () => {
                  await api.disconnect(channel.id);
                  await forgetPush().catch(() => undefined);
                }, t("isOff"))
              }
            >
              {t("turnOff")}
            </Button>
          </div>
        )}
      </div>
      <Trouble problem={problem} says={{ full: t("full") }} />
    </>
  );
}

const place = "push-asked";
function wasAsked() {
  try {
    return localStorage.getItem(place) !== null;
  } catch {
    return true; // It could not remember a no, so it does not ask.
  }
}

/** Asks once in each browser, next to the first reminder, when somebody can see what it is about. */
export function PushOffer({ channels }: { channels: ChannelList }) {
  const t = useTranslations("push");
  const [isClosed, setClosed] = useState(wasAsked);
  const { channel, needs, busy, problem, turnOn } = usePush(channels);
  if (isClosed || channel || !needs || needs === "permission") return null;
  const close = () => {
    localStorage.setItem(place, "1");
    setClosed(true);
  };
  return (
    <section className="mt-6 grid max-w-2xl gap-3 rounded-card bg-raised p-4">
      <Heading>{t("offer")}</Heading>
      <p>{t(needs === "home_screen" ? needs : "offerText", app)}</p>
      <div className="flex flex-wrap gap-2">
        {needs === "nothing" && (
          <Button disabled={busy} onClick={turnOn}>
            {t("turnOn")}
          </Button>
        )}
        <Button look="quiet" onClick={close}>
          {t(needs === "nothing" ? "notNow" : "understood")}
        </Button>
      </div>
      <Trouble problem={problem} says={{ full: t("full") }} />
    </section>
  );
}
