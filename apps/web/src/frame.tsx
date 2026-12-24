import { brand, locales } from "@app/contract";
import { Link, Outlet } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { useLanguage } from "./language.tsx";

/** What stands around every page. */
export function Frame() {
  const t = useTranslations("app");
  return (
    <>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:bg-paper focus:p-3 focus:underline"
      >
        {t("skipToContent")}
      </a>
      <header className="mx-auto flex max-w-2xl items-center justify-between gap-4 p-4">
        <Link to="/" className="inline-flex min-h-11 items-center text-lg font-bold">
          {brand.name}
        </Link>
        <LanguageChoice />
      </header>
      <main id="content" tabIndex={-1} className="mx-auto max-w-2xl p-4">
        <Outlet />
      </main>
    </>
  );
}

function LanguageChoice() {
  const t = useTranslations("app");
  const { locale, choose } = useLanguage();
  return (
    <fieldset className="flex gap-1">
      <legend className="sr-only">{t("language")}</legend>
      {locales.map((one) => (
        <label
          key={one}
          lang={one}
          className="inline-flex min-h-11 cursor-pointer items-center rounded-control px-3 has-checked:bg-raised has-checked:font-semibold has-focus-visible:outline-3 has-focus-visible:outline-focus"
        >
          <input
            type="radio"
            name="language"
            className="sr-only"
            checked={one === locale}
            onChange={() => choose(one)}
          />
          {t(`languages.${one}`)}
        </label>
      ))}
    </fieldset>
  );
}
