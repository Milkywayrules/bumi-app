import { brand } from "@app/contract";
import { ButtonLink, Scene } from "@app/ui";
import { Link } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { PageTitle } from "../page.tsx";

export function Start() {
  const t = useTranslations("start");
  return (
    <>
      <Scene
        item="electricity"
        title={<PageTitle title={t("title")} />}
        detail={t("intro", { name: brand.name })}
        actions={
          <>
            <ButtonLink look="scene" link={<Link to="/sign-in" />}>
              {t("signIn")}
            </ButtonLink>
            <ButtonLink look="scene-quiet" link={<Link to="/contoh" />}>
              {t("example")}
            </ButtonLink>
          </>
        }
      />
      <p className="mt-6 text-ink-quiet">{t("notYet")}</p>
      <Link to="/pajak-kendaraan" className="mt-4 inline-flex min-h-11 items-center font-bold underline">
        {t("vehicleTax")}
      </Link>
    </>
  );
}
