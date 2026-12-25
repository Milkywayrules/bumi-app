/// <reference types="use-intl" />
import type { Locale } from "@app/contract";
import type { id } from "./id.ts";

export type Sentences<T> = { readonly [Key in keyof T]: T[Key] extends string ? string : Sentences<T[Key]> };

/** The shape that every language has to fill. A missing sentence is a type error. */
export type Messages = Sentences<typeof id>;

/** Loads one language only, so that nobody downloads the other one. */
export const loadMessages: Record<Locale, () => Promise<Messages>> = {
  id: async () => (await import("./id.ts")).id,
  en: async () => (await import("./en.ts")).en,
};

// So that t("…") knows every key, and which values a sentence needs.
declare module "use-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof id;
  }
}
