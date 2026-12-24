import type { file } from "@app/contract";
import type { z } from "zod";
import type { files } from "../db/tables.ts";

export type FileRow = typeof files.$inferSelect;

export const toFile = ({ id, name, mediaType, bytes, createdAt }: FileRow): z.input<typeof file> => ({
  id,
  name,
  mediaType,
  bytes,
  createdAt: createdAt.toISOString(),
});
