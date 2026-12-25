import type { Day } from "@app/contract";
import { and, isNotNull, isNull, sql } from "drizzle-orm";
import { memberships, occurrences } from "./tables.ts";

/** An owner let them in, and they did not leave. */
export const livesThere = and(isNotNull(memberships.approvedAt), isNull(memberships.leftAt));

/** The day that counts, as `dayThatCounts` of the contract says it. The database has an index for it. */
export const theDay = sql<Day | null>`coalesce(${occurrences.movedTo}, least(${occurrences.dueOn}, ${occurrences.guessOn}))`;
