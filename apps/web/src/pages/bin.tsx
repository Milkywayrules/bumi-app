import type { BinItem, Home } from "@app/contract";
import { Button, Empty } from "@app/ui";
import { useLoaderData } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Page } from "../page.tsx";
import { SureDialog } from "../parts/sure-dialog.tsx";
import { homeZone, phoneZone, todayAt, useWords } from "../say.ts";
import { useSave } from "../work.tsx";

/** What was deleted at home in the last 30 days. */
export function Bin() {
  const { home, items } = useLoaderData({ from: "/inside/settings/bin" });
  return <List key={home.id} home={home} items={items} />;
}

function List({ home, items }: { home: Home; items: BinItem[] }) {
  const t = useTranslations("bin");
  const onlyMe = useTranslations("private")("title");
  const words = useWords();
  const [asked, setAsked] = useState<BinItem | null>(null);
  const zone = phoneZone() ?? homeZone();
  const { busy, save } = useSave({ inMessage: true });
  const nameOf = ({ type, name, thing: { name: thing }, entry }: BinItem) => {
    if (entry) return t(`entries.${entry.kind}`, { thing, day: words.shortDay(entry.happenedOn) });
    if (type === "schedules") return t("schedule", { name: name ?? "", thing });
    return type === "files" ? t("file", { thing }) : thing;
  };
  return (
    <Page title={t("title")}>
      <p className="mt-3 text-lg text-ink-quiet">{home.personal ? onlyMe : home.name}</p>
      {items.length > 0 ? (
        <p className="mt-3 max-w-2xl text-ink-quiet">{t("text")}</p>
      ) : (
        <div className="mt-6">
          <Empty face="asleep">{t("empty")}</Empty>
        </div>
      )}
      <ul className="mt-6 grid max-w-2xl list-none gap-2">
        {items.map((item) => {
          const { id, type, version, goneAt, entry } = item;
          const amount = entry?.amountIdr ?? null;
          return (
            <li key={id} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card bg-raised p-3.5">
              <span className="grid flex-[1_1_12rem] leading-snug">
                <span id={`item-${id}`} className="font-semibold wrap-anywhere">
                  {nameOf(item)}
                </span>
                <span className="text-ink-quiet">
                  {amount !== null && `${words.money(amount)}, `}
                  {t("until", { day: words.day(todayAt(zone, new Date(goneAt))) })}
                </span>
              </span>
              <span className="flex flex-wrap gap-2">
                <Button
                  look="quiet"
                  disabled={busy}
                  aria-describedby={`item-${id}`}
                  onClick={() =>
                    void save(
                      () => api.restore(home.id, type, id, version),
                      t("restored", { name: nameOf(item) }),
                    )
                  }
                >
                  {t("restore")}
                </Button>
                {home.role === "owner" && (
                  <Button look="quiet" aria-describedby={`item-${id}`} onClick={() => setAsked(item)}>
                    {t("erase")}
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {asked && (
        <SureDialog
          title={t("eraseTitle", { name: nameOf(asked) })}
          text={t(asked.type === "things" ? "eraseThing" : "eraseText")}
          action={t("erase")}
          done={t("erased", { name: nameOf(asked) })}
          work={() => api.erase(home.id, asked.type, asked.id)}
          onClose={() => setAsked(null)}
        />
      )}
    </Page>
  );
}
