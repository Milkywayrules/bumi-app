import { type Locale, locales } from "@app/contract";
import { loadMessages, type Messages } from "@app/messages";
import { createContext, type ReactNode, use, useEffect, useMemo, useState } from "react";
import { IntlProvider } from "use-intl";

const place = "language";
const isLocale = (text: string | null | undefined): text is Locale =>
  locales.some((locale) => locale === text);

/** What the person chose here before, else the language of the browser, else Indonesian. */
function firstLocale(): Locale {
  try {
    const chosen = localStorage.getItem(place);
    if (isLocale(chosen)) return chosen;
  } catch {
    // Some browsers forbid storage. Then the choice lasts until the page closes.
  }
  return navigator.languages.map((tag) => tag.split("-")[0]).find(isLocale) ?? "id";
}

function remember(locale: Locale) {
  try {
    localStorage.setItem(place, locale);
  } catch {
    // See above.
  }
}

type Language = { locale: Locale; choose: (locale: Locale) => void };
const LanguageContext = createContext<Language | null>(null);

export function useLanguage(): Language {
  const language = use(LanguageContext);
  if (!language) throw new Error("useLanguage needs a LanguageProvider");
  return language;
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [wanted, want] = useState(firstLocale);
  // The old language stays on the screen until the new one is here.
  const [shown, show] = useState<{ locale: Locale; messages: Messages }>();

  useEffect(() => {
    if (shown?.locale === wanted) return;
    let current = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const load = async (isSecond = false) => {
      const messages = await loadMessages[wanted]().catch(() => null);
      if (!current) return;
      // The download failed. The language before stays, and the next click tries again.
      if (!messages && (shown || wanted !== "id")) return want(shown?.locale ?? "id");
      // Without any language there is nothing to show yet, so it goes on trying. Some browsers remember that a
      // download failed, and forget it only with the page. That can repeat for hours, so it is not quick.
      if (!messages)
        return void (again = isSecond
          ? setTimeout(() => location.reload(), 10_000)
          : setTimeout(() => void load(true), 2_000));
      document.documentElement.lang = wanted;
      show({ locale: wanted, messages });
    };
    void load();
    return () => {
      current = false;
      clearTimeout(again);
    };
  }, [wanted, shown]);

  const language = useMemo(
    () => ({
      // Already while it loads, so that a quick second thought still counts as a change.
      locale: wanted,
      choose: (locale: Locale) => {
        want(locale);
        remember(locale);
      },
    }),
    [wanted],
  );
  if (!shown) return null;
  return (
    <LanguageContext value={language}>
      {/* Both languages have the same sentences, which a test checks. */}
      <IntlProvider locale={shown.locale} messages={shown.messages as never} timeZone="Asia/Jakarta">
        {children}
      </IntlProvider>
    </LanguageContext>
  );
}
