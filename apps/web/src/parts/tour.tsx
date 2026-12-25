import { type TourAnswer, tourVersion } from "@app/contract";
import { Button, focusHeading, Tour } from "@app/ui";
import { useNavigate, useRouteContext, useRouter, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading } from "../page.tsx";
import { refreshSession } from "../session.ts";

type Step = "first" | "next" | "calendar" | "add" | "own";
const steps = {
  home: ["first", "next", "calendar", "add"],
  example: ["first", "next", "calendar", "own"],
} as const satisfies Record<string, readonly Step[]>;

/** The tour of a page. It starts from a press, or right away when `?tour=true` stands in the address. */
export function useTour(which: keyof typeof steps) {
  const t = useTranslations("tour");
  const { session } = useRouteContext({ from: "__root__" });
  const { tour: isAsked } = useSearch({ strict: false }) as { tour?: true };
  const [runs, setRuns] = useState(isAsked === true);
  const [hasAnswered, setHasAnswered] = useState(false);
  const navigate = useNavigate();
  const router = useRouter();

  const answer = async (status: TourAnswer["status"], step = 0) => {
    if (!session) return;
    setHasAnswered(true);
    // Without a connection the page stays as it is, and we ask again another time.
    await api.changeMe({ tour: { version: tourVersion, status, step } }).catch(() => undefined);
    if (await refreshSession()) await router.invalidate();
  };
  const tour = runs && (
    <Tour
      steps={steps[which].map((target) => ({
        target,
        title: t(`steps.${target}.title`),
        text: t(`steps.${target}.text`),
      }))}
      labels={{
        next: t("next"),
        back: t("back"),
        skip: t("skip"),
        finish: t("finish"),
        progress: (step, of) => t("progress", { step: String(step), of: String(of) }),
      }}
      onEnd={({ finished, step }) => {
        setRuns(false);
        // Or it would start again with the next look at this address.
        if (isAsked) void navigate({ to: ".", search: {}, replace: true });
        void answer(finished ? "done" : "skipped", step);
      }}
    />
  );
  return {
    tour,
    start: () => setRuns(true),
    later: () => {
      void answer("later");
      // The button that had the focus is gone now.
      requestAnimationFrame(() => focusHeading({ preventScroll: true }));
    },
    /** Whoever answered once is not asked again. */
    isOffered: !runs && !hasAnswered && session !== null && session.me.tour?.version !== tourVersion,
  };
}

/** Asks once, when there is something of their own to look at. */
export function TourOffer({ start, later }: Pick<ReturnType<typeof useTour>, "start" | "later">) {
  const t = useTranslations("tour");
  return (
    <section className="grid max-w-2xl gap-3 rounded-card bg-raised p-4">
      <Heading>{t("offer")}</Heading>
      <p>{t("offerText")}</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={start}>{t("yes")}</Button>
        <Button look="quiet" onClick={later}>
          {t("later")}
        </Button>
      </div>
    </section>
  );
}
