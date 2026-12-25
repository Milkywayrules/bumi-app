import { brand } from "@app/contract";
import { ButtonLink, type ItemName, ItemPicture } from "@app/ui";
import { Link } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { Page } from "../page.tsx";

const some: ItemName[] = ["electricity", "water", "router"];

export function Start() {
  const t = useTranslations("start");
  return (
    <Page title={t("title")}>
      <p className="mt-4 text-lg">{t("intro", { name: brand.name })}</p>
      {/* Only to look at. The sentence above says what the app is for. */}
      <div aria-hidden="true" className="mt-6 grid grid-cols-3 gap-3">
        {some.map((item) => (
          <span key={item} data-item={item} className="rounded-scene bg-tint-soft p-3 md:p-6">
            <ItemPicture item={item} />
          </span>
        ))}
      </div>
      <div className="mt-6">
        <ButtonLink link={<Link to="/sign-in" />}>{t("signIn")}</ButtonLink>
      </div>
      <p className="mt-6 text-ink-quiet">{t("notYet")}</p>
      <Link to="/pajak-kendaraan" className="mt-4 inline-flex min-h-11 items-center font-bold underline">
        {t("vehicleTax")}
      </Link>
    </Page>
  );
}
