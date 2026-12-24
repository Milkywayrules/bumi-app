import { useTranslations } from "use-intl";

/** Only after a second, so that a fast answer does not flicker. */
export function Loading() {
  const t = useTranslations("app");
  return (
    <p role="status" className="py-10 text-center text-ink-quiet">
      {t("loading")}
    </p>
  );
}
