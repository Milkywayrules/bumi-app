import type { Day, EveryUnit, Locale } from "@app/contract";
import { loadMessages } from "@app/messages";
import { createFormatter, createTranslator } from "use-intl/core";

type Row = { id: string };
type DateRow = Row & {
  schedule_id: string;
  status: "open" | "done" | "skipped";
  due_on: Day | null;
  guess_on: Day | null;
  moved_to: Day | null;
  billed_idr: number | null;
  settled_on: Day | null;
  /** Null for a skipped one that only marks how far the bills went before the thing was shared. */
  settled_by: string | null;
};
/** What `app.household_snapshot` gives, as far as the page shows it. A list without rows is null. */
export type Snapshot = {
  people: (Row & { name: string | null })[] | null;
  things:
    | (Row & {
        name: string;
        for_whom: string | null;
        details: {
          plate?: string | null;
          brand?: string | null;
          room?: string | null;
          boughtOn?: string | null;
        };
        note: string | null;
        archived_at: string | null;
      })[]
    | null;
  schedules:
    | (Row & {
        thing_id: string;
        title: string;
        mode: string;
        every_n: number | null;
        every_unit: EveryUnit | null;
        every_km: number | null;
        expected_idr: number | null;
      })[]
    | null;
  dates: DateRow[] | null;
  entries:
    | (Row & {
        thing_id: string;
        occurrence_id: string | null;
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

const dayOf = (date: DateRow) => date.moved_to ?? date.due_on ?? date.guess_on;
const newestFirst = (a: { day: Day }, b: { day: Day }) => b.day.localeCompare(a.day);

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

  // Grouped once, because a home can have thousands of each.
  const schedulesOf = Map.groupBy(schedules ?? [], (one) => one.thing_id);
  const datesOf = Map.groupBy(dates ?? [], (one) => one.schedule_id);
  const entriesOf = Map.groupBy(entries ?? [], (one) => one.thing_id);
  const filesOf = Map.groupBy(files ?? [], (one) => one.entry_id ?? one.thing_id);
  const noted = new Set((entries ?? []).map((one) => one.occurrence_id));

  const links = (id: string) =>
    (filesOf.get(id) ?? [])
      .map((file) => {
        const path = proofs.get(file.id);
        if (!path) return `<li>${safe(t("missing", { name: file.name }))}</li>`;
        return `<li><a href="${safe(path.split("/").map(encodeURIComponent).join("/"))}">${safe(file.name)}</a></li>`;
      })
      .join("");
  const row = (on: Day, what: string, amount: string, more: (string | null | false)[], under = "") =>
    `<tr><td>${safe(written(on))}</td><td>${safe(what)}</td><td class="money">${safe(amount)}</td><td>${safe(more.filter(Boolean).join(". "))}${list(under)}</td></tr>`;

  const sections = (things ?? [])
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .map((one) => {
      const itsSchedules = schedulesOf.get(one.id) ?? [];
      const rules = itsSchedules
        .map((rule) => {
          const often =
            rule.every_n !== null && rule.every_unit !== null
              ? thing(`rule.${rule.every_unit}`, { count: rule.every_n })
              : rule.every_km === null
                ? thing("rule.once")
                : null;
          const open = (datesOf.get(rule.id) ?? [])
            .filter(({ status }) => status === "open")
            .map((date) => ({ day: dayOf(date), billed: date.billed_idr }))
            .filter((date): date is { day: Day; billed: number | null } => date.day !== null)
            .toSorted((a, b) => a.day.localeCompare(b.day))
            .map(({ day: due, billed }) =>
              billed === null ? written(due) : `${written(due)} (${money(billed)})`,
            );
          const parts = [
            often,
            rule.every_km !== null && t("everyKm", { count: rule.every_km }),
            rule.expected_idr !== null && thing("usual", { amount: money(rule.expected_idr) }),
          ].filter(Boolean);
          const due = open.length > 0 ? `. ${t("due", { days: open.join(", ") })}` : "";
          return `<li><strong>${safe(rule.title)}</strong>: ${safe(parts.join(", ") + due)}</li>`;
        })
        .join("");
      const paid = (entriesOf.get(one.id) ?? []).map((entry) => {
        const amount =
          entry.amount_idr === null
            ? entry.kind === "payment"
              ? thing("noAmount")
              : ""
            : money(entry.amount_idr);
        const paidBy = entry.paid_by && nameOf.get(entry.paid_by);
        const more = [
          paidBy ? t("paidBy", { name: paidBy }) : null,
          entry.odometer_km !== null && t("km", { count: entry.odometer_km }),
          entry.note,
        ];
        const on = entry.happened_on;
        return { day: on, line: row(on, thing(`kinds.${entry.kind}`), amount, more, links(entry.id)) };
      });
      // Done or left out, without a payment that would tell of it.
      const closed = itsSchedules.flatMap((rule) =>
        (datesOf.get(rule.id) ?? []).flatMap((date) => {
          const on = date.settled_on ?? dayOf(date);
          const isMark = date.status === "skipped" && date.settled_by === null;
          if (date.status === "open" || isMark || noted.has(date.id) || on === null) return [];
          return [{ day: on, line: row(on, t(date.status), "", [rule.title]) }];
        }),
      );
      const lines = [...paid, ...closed]
        .toSorted(newestFirst)
        .map(({ line }) => line)
        .join("");
      return [
        `<section><h2>${safe(one.name)}</h2>`,
        one.archived_at && `<p>${safe(t("archived"))}</p>`,
        one.for_whom && `<p>${safe(t("forWhom", { name: one.for_whom }))}</p>`,
        one.details.plate && `<p>${safe(t("plate", { plate: one.details.plate }))}</p>`,
        ...(["brand", "room"] as const).map(
          (key) => one.details[key] && `<p>${safe(t(key, { [key]: one.details[key] }))}</p>`,
        ),
        one.details.boughtOn && `<p>${safe(t("boughtOn", { day: written(one.details.boughtOn) }))}</p>`,
        one.note && `<p class="note">${safe(one.note)}</p>`,
        list(rules),
        list(links(one.id)),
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
