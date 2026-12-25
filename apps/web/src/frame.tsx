import { brand, locales } from "@app/contract";
import { Icon, Logo, MainMenu, Messages, PicturePackProvider } from "@app/ui";
import {
  Link,
  Outlet,
  useLocation,
  useMatch,
  useNavigate,
  useRouteContext,
  useRouter,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslations } from "use-intl";
import { useLanguage } from "./language.tsx";
import { homeZone, phoneZone, todayAt, useWords } from "./say.ts";
import type { Session } from "./session.ts";

/** What stands around every page. */
export function Frame() {
  const t = useTranslations("app");
  const { session } = useRouteContext({ from: "__root__" });
  const { locale, choose } = useLanguage();
  // The account remembers the language, also on a new phone.
  const theirs = session?.me.locale;
  useEffect(() => {
    if (theirs && theirs !== locale) choose(theirs);
    // Only when the account says something new, or nobody could ever switch.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [theirs]);

  return (
    <PicturePackProvider pack={session?.me.iconPack ?? "3d"}>
      <Messages
        // Nobody after this person sees their last message, or takes something back for them.
        key={session?.me.id}
        labels={{ region: t("messages"), close: t("close") }}
      >
        <a
          href="#content"
          className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-paper focus:p-3 focus:underline"
        >
          {t("skipToContent")}
        </a>
        {session ? <Inside session={session} /> : <Outside />}
      </Messages>
    </PicturePackProvider>
  );
}

function Outside() {
  // The scene of the first page and of the example needs room beside its picture.
  const width = ["/", "/contoh"].includes(useLocation().pathname) ? "max-w-5xl" : "max-w-2xl";
  return (
    <>
      <header className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-x-4 gap-y-1 p-4`}>
        <Link to="/" className="inline-flex min-h-11 items-center gap-2.5 text-lg font-bold">
          <Logo className="size-10" />
          {brand.name}
        </Link>
        <LanguageChoice />
      </header>
      <main id="content" tabIndex={-1} className={`mx-auto ${width} p-4`}>
        <Outlet />
      </main>
    </>
  );
}

function Inside({ session: { me, home, waiting } }: { session: Session }) {
  const t = useTranslations("menu");
  const navigate = useNavigate();
  const router = useRouter();
  useEffect(() => {
    // Later is soon enough, and without a connection the next visit tries again.
    void import("./push.ts")
      .then(({ keepPush }) => keepPush(me.id))
      .then((changed) => (changed ? router.invalidate() : undefined))
      .catch(() => undefined);
  }, [me.id, router]);
  return (
    <div className="md:flex">
      <MainMenu
        label={t("label")}
        places={[
          { icon: "home", label: t("home"), link: <Link to="/" /> },
          { icon: "calendar", label: t("calendar"), link: <Link to="/calendar" data-tour="calendar" /> },
          { icon: "list", label: t("things"), link: <Link to="/things" /> },
          { icon: "people", label: t("settings"), link: <Link to="/settings" /> },
        ]}
        add={{ label: t("add"), onClick: () => void navigate({ to: "/add" }), tour: "add" }}
      />
      <div className="min-w-0 flex-1 pb-[calc(min(7rem,30vw)+env(safe-area-inset-bottom))] md:pb-10">
        <header className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-2.5 px-4 pt-3 md:px-8 md:pt-6">
          <Logo look={me.logo} extra={me.logoExtra ?? undefined} className="size-9" />
          <p className="flex-[1_1_6rem] font-bold wrap-anywhere">{home?.name ?? brand.name}</p>
          <ToReminders isWaiting={waiting.length > 0} />
        </header>
        <main id="content" tabIndex={-1} className="mx-auto max-w-5xl px-4 py-3 md:px-8 md:py-5">
          {home?.erasedOn && <Closing on={home.erasedOn} />}
          <Outlet />
        </main>
      </div>
    </div>
  );
}

/** Only on the first page. Somebody who was removed from their only home finds the reason there. */
function ToReminders({ isWaiting }: { isWaiting: boolean }) {
  const t = useTranslations("overview");
  const data = useMatch({ from: "/", shouldThrow: false })?.loaderData;
  // Somebody new, without a home, has nothing to read yet.
  if (!data || (!data.overview && !isWaiting && data.unread === 0)) return null;
  return (
    <Link to="/reminders" className="ms-auto inline-flex min-h-11 items-center gap-1.5 font-bold">
      <Icon name="bell" />
      {t("reminders", { count: data.unread })}
    </Link>
  );
}

/** On every page, because nothing here can be changed any more and the time to take a copy is short. */
function Closing({ on }: { on: string }) {
  const t = useTranslations("closing");
  const words = useWords();
  return (
    <p className="mb-5 flex flex-wrap items-center gap-x-4 rounded-card bg-raised p-3.5">
      <span className="flex-[1_1_14rem]">
        {t("banner", { day: words.day(todayAt(phoneZone() ?? homeZone(), new Date(on))) })}
      </span>
      <Link to="/settings" className="inline-flex min-h-11 items-center font-bold underline">
        {t("copy")}
      </Link>
    </p>
  );
}

function LanguageChoice() {
  const t = useTranslations("app");
  const { locale, choose } = useLanguage();
  return (
    <fieldset className="flex min-w-0 flex-wrap gap-1">
      <legend className="sr-only">{t("language")}</legend>
      {locales.map((one) => (
        <label
          key={one}
          lang={one}
          className="relative inline-flex min-h-11 cursor-pointer items-center rounded-control px-3 has-checked:bg-raised has-checked:font-semibold has-focus-visible:outline-3 has-focus-visible:outline-focus"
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
