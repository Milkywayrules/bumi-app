import { z } from "zod";
import { entryKinds } from "./entries.ts";
import { id, localDate, moment, pageQuery, rupiah, shortText, version } from "../values.ts";

/** What one command did. The page has a sentence for each. */
export const changeKinds = [
  "home_added",
  "home_changed",
  "home_closing",
  "home_reopened",
  "person_joined",
  "person_left",
  "role_changed",
  "thing_added",
  "thing_changed",
  "thing_shared",
  "thing_archived",
  "thing_unarchived",
  "thing_deleted",
  "thing_restored",
  "schedule_added",
  "schedule_changed",
  "schedule_deleted",
  "schedule_restored",
  "in_charge_changed",
  "paid",
  "paid_in_part",
  "skipped",
  "reopened",
  "moved",
  "snoozed",
  "claimed",
  "released",
  "date_given",
  "bill_changed",
  "entry_added",
  "entry_changed",
  "entry_deleted",
  "entry_restored",
  "proof_added",
  "proof_deleted",
  "proof_restored",
] as const;
export type ChangeKind = (typeof changeKinds)[number];

/** One command is one change, taken back as a whole. Only a yes to several deletions is one for each item. */
export const changeId = z.string().regex(/^\d{1,20}-\d{1,12}(\.\d{1,8})?$/);

export const change = z.object({
  id: changeId,
  at: moment,
  kind: z.enum(changeKinds),
  /** Null when the app did it. */
  personId: id.nullable(),
  /** An AI did it for them. */
  byAi: z.boolean(),
  thing: z.object({ id, name: shortText }).nullable(),
  /** Who came, left, got another role or is in charge now. */
  aboutId: id.nullable(),
  amountIdr: rupiah.nullable(),
  /** The day that something moved to, or waits for. */
  day: localDate.nullable(),
  canUndo: z.boolean(),
});
export type Change = z.infer<typeof change>;
export const changeQuery = pageQuery.extend({ after: id.optional() });

/** Something that was deleted and can still come back. */
export const binItem = z.object({
  type: z.enum(["things", "schedules", "entries", "files"]),
  id,
  /** Of the thing, the schedule or the file. An entry has none. */
  name: z.string().nullable(),
  thing: z.object({ id, name: shortText }),
  /** What an entry says. */
  entry: z
    .object({ kind: z.enum(entryKinds), happenedOn: localDate, amountIdr: rupiah.nullable() })
    .nullable(),
  /** A file never changes, so it has none. */
  version: version.nullable(),
  deletedAt: moment,
  /** From then on it is gone for good. */
  goneAt: moment,
});
export type BinItem = z.infer<typeof binItem>;
