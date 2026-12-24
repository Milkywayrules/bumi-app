import type { Day, EveryUnit, Locale } from "@app/contract";
import { loadMessages } from "@app/messages";
import { createFormatter, createTranslator } from "use-intl/core";

type Row = { id: string };
/** What `app.household_snapshot` gives, as far as the page shows it. A list without rows is null. */
export type Snapshot = {
  people: (Row & { name: string | null })[] | null;
  things:
    | (Row & { name: string; for_whom: string | null; note: string | null; archived_at: string | null })[]
    | null;
  schedules:
    | (Row & {
        thing_id: string;
        title: string;
        mode: string;
        every_n: number | null;
        every_unit: EveryUnit | null;
        expected_idr: number | null;
      })[]
    | null;
  dates: (Row & { schedule_id: string; status: string; due_on: Day | null; moved_to: Day | null })[] | null;
  entries:
    | (Row & {
        thing_id: string;
        kind: "payment" | "fuel" | "service" | "odometer" | "note";
        happened_on: Day;
        amount_idr: number | null;
        odometer_km: number | null;
        paid_by: string | null;
        note: string | null;
      })[]
    | null;
  files:
    | (Row & {
        thing_id: string | null;
        entry_id: string | null;
        name: string;
        media_type: string;
        bytes: number;
      })[]
    | null;
};

type About = {
  locale: Locale;
  day: Day;
  /** Null for the private space. */
  home: string | null;
  /** Where each proof is in the download. One that is missing could not be read. */
  proofs: Map<string, string>;
};

/** The first thing somebody opens. It works without us, without the internet, and in many years. */
export async function pageOf(snapshot: Snapshot, { locale, day, home, proofs }: About): Promise<string> {
  const messages = await loadMessages[locale]();
  const t = createTranslator({ locale, messages, namespace: "copy" });
  const thing = createTranslator({ locale, messages, namespace: "thing" });
  const format = createFormatter({ locale });
  const money = (amount: number) =>
    format.number(amount, { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
  const written = (one: Day) =>
    format.dateTime(new Date(`${one}T00:00:00Z`), { dateStyle: "long", timeZone: "UTC" });
  const nameOf = new Map((snapshot.people ?? []).map(({ id, name }) => [id, name]));
  const { things, schedules, dates, entries, files } = snapshot;

  const links = (of: "thing_id" | "entry_id", id: string) =>
    (files ?? [])
      .filter((file) => file[of] === id)
      .map((file) => {
        const path = proofs.get(file.id);
        if (!path) return `<li>${safe(t("missing", { name: file.name }))}</li>`;
        return `<li><a href="${safe(path.split("/").map(encodeURIComponent).join("/"))}">${safe(file.name)}</a></li>`;
      })
      .join("");

  const sections = (things ?? [])
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .map((one) => {
      const rules = (schedules ?? [])
        .filter(({ thing_id: of }) => of === one.id)
        .map((rule) => {
          const often =
            rule.mode === "once" || rule.every_n === null || rule.every_unit === null
              ? thing("rule.once")
              : thing(`rule.${rule.every_unit}`, { count: rule.every_n });
          const next = (dates ?? [])
            .filter(({ schedule_id: of, status }) => of === rule.id && status === "open")
            .map((date) => date.moved_to ?? date.due_on)
            .filter((date) => date !== null)
            .toSorted()[0];
          const parts = [
            often,
            rule.expected_idr !== null && thing("usual", { amount: money(rule.expected_idr) }),
            next && t("next", { day: written(next) }),
          ].filter(Boolean);
          return `<li><strong>${safe(rule.title)}</strong>: ${safe(parts.join(", "))}</li>`;
        })
        .join("");
      const lines = (entries ?? [])
        .filter(({ thing_id: of }) => of === one.id)
        .toSorted((a, b) => b.happened_on.localeCompare(a.happened_on))
        .map((entry) => {
          const paidBy = entry.paid_by && nameOf.get(entry.paid_by);
          const amount =
            entry.amount_idr === null
              ? entry.kind === "payment"
                ? thing("noAmount")
                : ""
              : money(entry.amount_idr);
          const more = [
            paidBy && t("paidBy", { name: paidBy }),
            entry.odometer_km !== null && t("km", { count: entry.odometer_km }),
            entry.note,
          ].filter(Boolean);
          return `<tr><td>${safe(written(entry.happened_on))}</td><td>${safe(thing(`kinds.${entry.kind}`))}</td><td class="money">${safe(amount)}</td><td>${safe(more.join(". "))}${list(links("entry_id", entry.id))}</td></tr>`;
        })
        .join("");
      return [
        `<section><h2>${safe(one.name)}</h2>`,
        one.archived_at && `<p>${safe(t("archived"))}</p>`,
        one.for_whom && `<p>${safe(t("forWhom", { name: one.for_whom }))}</p>`,
        one.note && `<p class="note">${safe(one.note)}</p>`,
        list(rules),
        list(links("thing_id", one.id)),
        lines &&
          `<table><thead><tr>${(["day", "what", "amount", "more"] as const).map((key) => `<th scope="col">${safe(t(key))}</th>`).join("")}</tr></thead><tbody>${lines}</tbody></table>`,
        "</section>",
      ]
        .filter(Boolean)
        .join("\n");
    });

  const title = home ?? messages.private.title;
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${safe(title)}</title>
<style>${style}</style>
</head>
<body>
<main>
<h1>${safe(title)}</h1>
<p>${safe(t("made", { day: written(day), folder: messages.copy.folder }))}</p>
${sections.join("\n") || `<p>${safe(t("nothing"))}</p>`}
</main>
</body>
</html>
`;
}

const list = (items: string) => (items ? `<ul>${items}</ul>` : "");

/** What people typed is text and never becomes a part of the page. */
const safe = (text: string) => text.replaceAll(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);

const style = `
:root { color-scheme: light dark; }
body { max-width: 50rem; margin: 2rem auto; padding: 0 1rem; font: 1rem/1.5 system-ui, sans-serif; overflow-wrap: anywhere; }
section { margin-top: 2.5rem; border-top: 1px solid #8888; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: .4rem .5rem .4rem 0; border-bottom: 1px solid #8884; text-align: start; vertical-align: top; }
.money { white-space: nowrap; }
.note, td { white-space: pre-line; }
ul { margin: .5rem 0; padding-inline-start: 1.2rem; }
`;
