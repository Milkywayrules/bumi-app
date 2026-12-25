import { ButtonLink } from "@app/ui";
import { Link } from "@tanstack/react-router";
import { useTranslations } from "use-intl";

/** The way out of a page that somebody reached through a link, and that has nothing for them. */
export function ToStart() {
  const t = useTranslations("connect");
  return (
    <div className="mt-6">
      <ButtonLink look="quiet" link={<Link to="/" />}>
        {t("toStart")}
      </ButtonLink>
    </div>
  );
}
