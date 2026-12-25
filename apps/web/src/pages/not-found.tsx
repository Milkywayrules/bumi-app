import { ButtonLink, Empty } from "@app/ui";
import { Link } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { Page } from "../page.tsx";

export function NotFound() {
  const t = useTranslations("notFound");
  return (
    <Page title={t("title")}>
      <div className="mt-6">
        <Empty face="calm" action={<ButtonLink link={<Link to="/" />}>{t("back")}</ButtonLink>}>
          {t("text")}
        </Empty>
      </div>
    </Page>
  );
}
