import {
  logoColorNames,
  type LogoExtra,
  logoExtrasOn,
  logoFaceNames,
  type LogoLook,
  logoRoofNames,
  logoStyles,
  officialLogo,
} from "@app/contract";
import { Button, ButtonLink, Choice, Logo } from "@app/ui";
import { Link, useRouteContext, useRouter } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading, Page } from "../page.tsx";
import { todayAt } from "../say.ts";
import { forgetSession } from "../session.ts";
import { Trouble, useWork } from "../work.tsx";

type Change = { logo?: LogoLook; logoExtra?: LogoExtra | null };

export function LogoPage() {
  const t = useTranslations("logo");
  const back = useTranslations("app")("back");
  const { me } = useRouteContext({ from: "/inside" }).session;
  const router = useRouter();
  const { problem, run } = useWork();
  // It shows at once, and what the server says counts in the end.
  const [wanted, setWanted] = useState<Change>({});
  const waiting = useRef<Change | null>(null);
  const look = wanted.logo ?? me.logo;
  const extra = wanted.logoExtra === undefined ? me.logoExtra : wanted.logoExtra;
  const offered = logoExtrasOn(todayAt(me.timeZone)).map((one) => one.extra);

  const change = (next: Change) => {
    setWanted((before) => ({ ...before, ...next }));
    waiting.current = { ...waiting.current, ...next };
    // While one is on its way, `run` starts nothing new, and the loop below takes what was chosen since.
    void run(async () => {
      try {
        while (waiting.current) {
          const chosen = waiting.current;
          waiting.current = null;
          await api.changeMe(chosen);
          forgetSession();
          await router.invalidate();
        }
      } finally {
        waiting.current = null;
        setWanted({});
      }
    });
  };
  const wear = (part: Partial<LogoLook>) => change({ logo: { ...look, ...part } });
  const isOfficial = Object.entries(officialLogo).every(
    ([key, value]) => look[key as keyof LogoLook] === value,
  );

  return (
    <Page title={t("title")}>
      <p className="mt-3 text-ink-quiet">{t("text")}</p>
      <div className="mt-6 grid items-start gap-8 md:grid-cols-[14rem_1fr]">
        <div className="flex flex-wrap items-center gap-4 md:sticky md:top-5 md:grid">
          <Logo look={look} extra={extra ?? undefined} label={t("now")} className="size-28 md:size-52" />
          <div className="grid gap-3">
            <Choice
              label={t("style")}
              options={logoStyles.map((value) => ({ value, label: t(`styles.${value}`) }))}
              value={look.style}
              onChange={(style) => wear({ style })}
            />
            <Trouble problem={problem} />
          </div>
        </div>
        <div className="grid gap-8">
          {offered.length > 0 && (
            <Pictures
              title={t("extra")}
              text={t("extraText")}
              value={extra ?? "none"}
              options={["none" as const, ...offered].map((value) => ({
                value,
                name: value === "none" ? t("none") : t(`extras.${value}`),
                look,
                extra: value === "none" ? undefined : value,
              }))}
              onChange={(value) => change({ logoExtra: value === "none" ? null : value })}
            />
          )}
          <Pictures
            title={t("color")}
            value={look.color}
            options={logoColorNames.map((color) => ({
              value: color,
              name: t(`colors.${color}`),
              look: { ...look, color },
            }))}
            onChange={(color) => wear({ color })}
          />
          {look.style === "3d" ? (
            <p className="text-ink-quiet">{t("only3d")}</p>
          ) : (
            <>
              <Pictures
                title={t("face")}
                value={look.face}
                options={logoFaceNames.map((face) => ({
                  value: face,
                  name: t(`faces.${face}`),
                  look: { ...look, face },
                }))}
                onChange={(face) => wear({ face })}
              />
              <Pictures
                title={t("roof")}
                value={look.roof}
                options={logoRoofNames.map((roof) => ({
                  value: roof,
                  name: t(`roofs.${roof}`),
                  look: { ...look, roof },
                }))}
                onChange={(roof) => wear({ roof })}
              />
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {!isOfficial && (
              <Button look="quiet" onClick={() => change({ logo: officialLogo })}>
                {t("reset")}
              </Button>
            )}
            <ButtonLink look="quiet" link={<Link to="/settings" />}>
              {back}
            </ButtonLink>
          </div>
        </div>
      </div>
    </Page>
  );
}

type Picture<Value> = { value: Value; name: string; look: LogoLook; extra?: LogoExtra | undefined };
type Props<Value> = {
  title: string;
  text?: string;
  value: Value;
  options: Picture<Value>[];
  onChange: (value: Value) => void;
};

/** One of a few pictures. Each shows the whole logo, as it would look. */
function Pictures<Value extends string>({ title, text, value, options, onChange }: Props<Value>) {
  const id = useId();
  return (
    <fieldset aria-describedby={text && `${id}-text`}>
      <legend>
        <Heading>{title}</Heading>
      </legend>
      {text && (
        <p id={`${id}-text`} className="text-ink-quiet">
          {text}
        </p>
      )}
      <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="relative flex cursor-pointer flex-col items-center gap-1.5 rounded-card border-3 border-transparent p-1.5 text-center leading-tight hover:bg-sunken has-checked:border-ink has-checked:font-bold has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name={id}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            <Logo look={option.look} extra={option.extra} className="size-16" />
            {option.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
