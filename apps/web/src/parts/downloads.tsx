import type { Download } from "@app/contract";
import { Button } from "@app/ui";
import { useLoaderData, useRouteContext } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { homeZone, phoneZone, todayAt, useWords } from "../say.ts";
import { Trouble, useSave } from "../work.tsx";
import { SureDialog } from "./sure-dialog.tsx";

/** A copy of a home to keep. It is also here for somebody who has left that home. */
export function Downloads() {
  const t = useTranslations("downloads");
  const mine = useTranslations("private")("title");
  const words = useWords();
  const { places } = useRouteContext({ from: "/inside" }).session;
  const loaded = useLoaderData({ from: "/inside/settings" }).downloads;
  // What the page learned since it was loaded.
  const [newer, setNewer] = useState({ than: loaded, downloads: loaded });
  const { downloads } = newer.than === loaded ? newer : { downloads: loaded };
  const [asked, setAsked] = useState<Download | null>(null);
  const { busy, problem, save } = useSave();
  const isWaiting = downloads.some(({ status }) => status === "waiting");
  const nameOf = ({ home }: Download) => home ?? mine;

  useEffect(() => {
    if (!isWaiting) return;
    // Only the list, so that a bad connection or an open form loses nothing. The next look is soon.
    const look = async () => {
      if (document.hidden) return;
      const answer = await api.downloads().catch(() => null);
      if (answer) setNewer({ than: loaded, downloads: answer.items });
    };
    const timer = setInterval(() => void look(), 10_000);
    return () => clearInterval(timer);
  }, [isWaiting, loaded]);

  return (
    <>
      <p className="text-ink-quiet">{t("text")}</p>
      {downloads.length > 0 && (
        <ul className="grid list-none gap-3">
          {downloads.map((one) => (
            <li key={one.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <span>
                <span id={`download-${one.id}`} className="font-semibold wrap-anywhere">
                  {nameOf(one)}
                </span>
                <br />
                <span className="text-ink-quiet">
                  {one.bytes === null
                    ? t(one.status === "failed" ? "failed" : "waiting")
                    : t("ready", {
                        day: words.day(todayAt(phoneZone() ?? homeZone(), new Date(one.until))),
                        size: t("size", { size: Math.max(0.1, Math.round(one.bytes / 100_000) / 10) }),
                      })}
                </span>
              </span>
              {one.status === "ready" && (
                <Button look="quiet" aria-describedby={`download-${one.id}`} onClick={() => setAsked(one)}>
                  {t("open")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {places.map(({ id, name, personal }) => (
          <Button
            key={id}
            look="quiet"
            disabled={busy || downloads.some((one) => one.homeId === id && one.status === "waiting")}
            onClick={() => void save(() => api.askDownload(id), t("waiting"))}
          >
            {t("ask", { home: personal ? mine : name })}
          </Button>
        ))}
      </div>
      <Trouble problem={problem} />
      {asked && (
        <SureDialog
          title={t("openTitle", { home: nameOf(asked) })}
          text={t("openText")}
          action={t("open")}
          done={t("started")}
          work={async () => startDownload((await api.linkOfDownload(asked.id)).address)}
          onClose={() => setAsked(null)}
        />
      )}
    </>
  );
}

/** As when somebody presses a link to a file, so the page stays. */
function startDownload(address: string) {
  const link = document.createElement("a");
  link.href = address;
  link.download = "";
  link.click();
}
