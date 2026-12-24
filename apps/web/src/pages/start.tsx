import { brand } from "@app/contract";
import { useTranslations } from "use-intl";
import { Page } from "../page.tsx";

export function Start() {
  const t = useTranslations("start");
  return (
    <Page title={t("title")}>
      <p className="mt-4 text-lg">{t("intro", { name: brand.name })}</p>
      <p className="mt-4 text-ink-quiet">{t("notYet")}</p>
    </Page>
  );
}
