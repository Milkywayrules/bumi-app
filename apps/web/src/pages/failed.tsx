import { Button } from "@app/ui";
import { useTranslations } from "use-intl";
import { Page } from "../page.tsx";

export function Failed() {
  const t = useTranslations("failed");
  return (
    <Page title={t("title")}>
      <p className="my-4">{t("text")}</p>
      <Button onClick={() => location.reload()}>{t("again")}</Button>
    </Page>
  );
}
