import { Link } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { Page } from "../page.tsx";

export function NotFound() {
  const t = useTranslations("notFound");
  return (
    <Page title={t("title")}>
      <p className="mt-4">{t("text")}</p>
      <Link to="/" className="mt-4 inline-flex min-h-11 items-center font-medium underline">
        {t("back")}
      </Link>
    </Page>
  );
}
