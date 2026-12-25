import { z } from "zod";
import { id, moment, shortText } from "../values.ts";

/** A copy of everything in one home, as one file for the person who asked, or who has left. */
export const download = z.object({
  id,
  homeId: id,
  /** The name of the home. Null for the private space. */
  home: shortText.nullable(),
  /** The worker makes it, which takes a minute or a few. After many tries it gives up. */
  status: z.enum(["waiting", "ready", "failed"]),
  askedAt: moment,
  /** Until then it can be downloaded. */
  until: moment,
  /** Null until it is ready. */
  bytes: z.int().positive().nullable(),
});
export type Download = z.infer<typeof download>;

/** Where the file is, on our own site. It opens only for the same person, and only right after a code. */
export const downloadLink = z.object({ address: z.string() });
