import type { Entry, File as Proof } from "@app/contract";
import { Button, Dialog, Icon } from "@app/ui";
import { useState } from "react";
import { useFormatter, useTranslations } from "use-intl";
import { addressOfProof, api, lastChange } from "../api.ts";
import { Heading } from "../page.tsx";
import { useWords } from "../say.ts";
import { Trouble, useSave } from "../work.tsx";
import type { Household } from "./household.ts";
import { useMore } from "./more.tsx";
import { AddProof } from "./pay-dialog.tsx";
import { useUndo } from "./undo.ts";

/** What each date was for, for a history with several rules. Empty for a bill. */
type Titles = ReadonlyMap<string, string>;
type HistoryPage = { items: Entry[]; next: string | null };

/** What was done and paid for one thing, with its proofs. */
export function ThingHistory({
  homeId,
  thingId,
  first,
  household,
  titles,
}: {
  homeId: string;
  thingId: string;
  first: HistoryPage;
  household: Household;
  titles: Titles;
}) {
  const t = useTranslations("thing");
  const { items: entries, more } = useMore(first, (after) => api.entries(homeId, thingId, after), t("more"));
  return (
    <section className="grid content-start gap-3">
      <Heading>{t("history")}</Heading>
      {entries.length === 0 && <p className="text-ink-quiet">{t("noHistory")}</p>}
      <ul className="list-none">
        {entries.map((entry) => (
          <Line key={entry.id} homeId={homeId} entry={entry} household={household} titles={titles} />
        ))}
      </ul>
      {more}
    </section>
  );
}

function Line({
  homeId,
  entry,
  household,
  titles,
}: {
  homeId: string;
  entry: Entry;
  household: Household;
  titles: Titles;
}) {
  const t = useTranslations("thing");
  const vehicle = useTranslations("vehicle");
  const format = useFormatter();
  const addPhoto = useTranslations("pay")("addPhoto");
  const close = useTranslations("app")("close");
  const words = useWords();
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState<Proof | null>(null);
  const [open, setOpen] = useState(false);
  const { content, files } = entry;
  const amount = "amountIdr" in content ? content.amountIdr : undefined;
  const measured = [
    "litreMilli" in content &&
      content.litreMilli !== null &&
      vehicle("litresShort", { litres: format.number(content.litreMilli / 1000) }),
    "odometerKm" in content &&
      content.odometerKm !== null &&
      vehicle("kmShort", { km: format.number(content.odometerKm) }),
  ].filter(Boolean);
  const paidBy = household.several && "paidBy" in content ? content.paidBy : null;
  const day = words.shortDay(content.happenedOn);
  const link = "inline-flex min-h-11 cursor-pointer items-center gap-1.5 font-semibold underline";
  return (
    <li className="border-t border-hairline py-3">
      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span>
          <span className="font-semibold">
            {(entry.dateId !== null && titles.get(entry.dateId)) || t(`kinds.${content.kind}`)}
          </span>{" "}
          <span className="text-ink-quiet">
            {day}
            {paidBy && `, ${household.nameOf(paidBy)}`}
          </span>
        </span>
        {amount !== undefined && (
          <span className={amount === null ? "text-ink-quiet" : "type-figure font-bold"}>
            {amount === null ? t("noAmount") : words.money(amount)}
          </span>
        )}
      </p>
      {measured.length > 0 && <p>{measured.join(", ")}</p>}
      {content.note && <p className="wrap-anywhere">{content.note}</p>}
      <div className="flex flex-wrap gap-x-5">
        {files.map((file) => (
          <button
            key={file.id}
            type="button"
            className={link}
            onClick={() => {
              setShown(file);
              setOpen(true);
            }}
          >
            <Icon name="clip" />
            {t(file.mediaType === "application/pdf" ? "proofPdf" : "proof", { day })}
          </button>
        ))}
        {amount !== undefined && (
          <button type="button" className={link} onClick={() => setAdding(true)}>
            <Icon name="plus" />
            {addPhoto}
          </button>
        )}
      </div>
      <AddProof
        key={files.length} // empty again after each one
        homeId={homeId}
        entry={entry}
        open={adding}
        onOpenChange={setAdding}
      />
      <Dialog open={open} onOpenChange={setOpen} title={t("proofTitle", { day })} closeLabel={close}>
        {shown && <ProofBody homeId={homeId} proof={shown} day={day} onGone={() => setOpen(false)} />}
      </Dialog>
    </li>
  );
}

/** One proof, and the way to throw it away. A PDF never opens inside our page. */
function ProofBody({
  homeId,
  proof,
  day,
  onGone,
}: {
  homeId: string;
  proof: Proof;
  day: string;
  onGone: () => void;
}) {
  const t = useTranslations("thing");
  const undoOf = useUndo(homeId);
  const { busy, problem, run, show } = useSave({ onOld: onGone });
  const address = addressOfProof(homeId, proof.id);
  return (
    <div className="grid gap-4">
      {proof.mediaType === "application/pdf" ? (
        <a href={address} className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline">
          <Icon name="clip" />
          {t("download")}
        </a>
      ) : (
        <img
          src={address}
          alt={t("proofTitle", { day })}
          className="min-h-40 w-full rounded-card bg-sunken"
        />
      )}
      <Trouble problem={problem} />
      <div>
        <Button
          look="quiet"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await api.deleteFile(homeId, proof.id);
              const change = lastChange();
              await show(t("proofDeleted"), undoOf([change], t("proofRestored")));
              onGone();
            })
          }
        >
          {t("deleteProof")}
        </Button>
      </div>
    </div>
  );
}
