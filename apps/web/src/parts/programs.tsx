import { brand } from "@app/contract";
import { Button, TextField, useMessage } from "@app/ui";
import { useLoaderData, useRouteContext } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { homeZone, phoneZone, todayAt, useWords } from "../say.ts";
import { Trouble, useSave } from "../work.tsx";

/** An AI app asks for this address, and then sends its person to the page where they let it in. */
export function AddressForAi() {
  const t = useTranslations("connect");
  const say = useMessage();
  const address = `${location.origin}/mcp`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      say({ text: t("copied") });
    } catch {
      say({ text: t("copyFailed") });
    }
  };
  return (
    <>
      <p className="text-ink-quiet">{t("forAiText")}</p>
      <TextField label={t("address")} readOnly value={address} onFocus={(event) => event.target.select()} />
      <div>
        <Button look="quiet" onClick={() => void copy()}>
          {t("copy")}
        </Button>
      </div>
    </>
  );
}

/** What somebody let in, and at the home of an owner also what the others let in. */
export function Programs() {
  const t = useTranslations("connect");
  const mine = useTranslations("private")("title");
  const somebody = useTranslations("history")("somebody");
  const words = useWords();
  const { me, homes, personal } = useRouteContext({ from: "/inside" }).session;
  const { programs, people } = useLoaderData({ from: "/inside/settings" });
  const { busy, problem, save } = useSave();
  return (
    <>
      <p className="text-ink-quiet">{t("listText")}</p>
      <ul className="grid list-none gap-3">
        {programs.map(({ id, homeId, personId, name, from, canWrite, usedAt }) => {
          const person = people.find((one) => one.personId === personId)?.name;
          const details = [
            personId !== me.id && t("ofPerson", { person: person ?? somebody }),
            name && `“${name}”`,
            homeId === personal?.id ? mine : homes.find((one) => one.id === homeId)?.name,
            t(canWrite ? "canChange" : "onlyLooks"),
            usedAt === null
              ? t("neverUsed")
              : t("used", { day: words.day(todayAt(phoneZone() ?? homeZone(), new Date(usedAt))) }),
          ];
          return (
            <li key={id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <span className="min-w-0 flex-1 basis-52 wrap-anywhere">
                <span id={`program-${id}`} className="font-semibold">
                  {from === null ? t("terminal", { name: brand.name }) : t("app.from", { from })}
                </span>
                <br />
                <span className="text-ink-quiet">{details.filter(Boolean).join(", ")}</span>
              </span>
              <Button
                look="quiet"
                disabled={busy}
                aria-describedby={`program-${id}`}
                onClick={() => void save(() => api.switchOffProgram(id), t("isOff"))}
              >
                {t("off")}
              </Button>
            </li>
          );
        })}
      </ul>
      <Trouble problem={problem} />
    </>
  );
}
