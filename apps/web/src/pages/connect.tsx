import { type AskingApp, brand } from "@app/contract";
import { Button, ButtonLink, Choice } from "@app/ui";
import { Link, useLoaderData, useRouteContext } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api, ApiError } from "../api.ts";
import { Heading, Page } from "../page.tsx";
import { SureDialog } from "../parts/sure-dialog.tsx";
import type { Session } from "../session.ts";
import { Trouble, useWork } from "../work.tsx";
import { SignIn } from "./sign-in.tsx";

/**
 * Where the answer goes, if it is the only form that our command line tool has. Anybody can write a link to
 * this page, and the server looks at it only when somebody answers, so no other word may come from there.
 */
const addressIn = (asked: URLSearchParams) =>
  /^http:\/\/(127\.0\.0\.1:\d{1,5})\/return$/.exec(asked.get("redirect_uri") ?? "")?.[1];

/** Where a program sends somebody who has to let it in. */
export function Connect() {
  const t = useTranslations("connect");
  const { session } = useRouteContext({ from: "__root__" });
  const { request, isAiApp, app } = useLoaderData({ from: "/connect" });
  const [isOver, setIsOver] = useState(false);
  const asked = new URLSearchParams(request);
  const address = addressIn(asked);
  const isOurs = address && !asked.has("error") && asked.get("client_id") === "cli";
  if (isOver || !(isOurs || isAiApp))
    return (
      <Page title={t("over")}>
        <p className="mt-4 max-w-lg">{t("overText")}</p>
        <ToStart />
      </Page>
    );
  if (!session) return <SignIn title={t("signIn")} text={t("signInText")} />;
  if (isAiApp && !app) return null; // just signed in, and the server is still looking
  return (
    <Ask session={session} request={request} address={address} app={app} onOver={() => setIsOver(true)} />
  );
}

function ToStart() {
  const t = useTranslations("connect");
  return (
    <div className="mt-6">
      <ButtonLink look="quiet" link={<Link to="/" />}>
        {t("toStart")}
      </ButtonLink>
    </div>
  );
}

type AskProps = {
  session: Session;
  request: string;
  /** Where our own tool waits for the answer. */
  address: string | undefined;
  /** Null for our own tool. */
  app: AskingApp | null;
  onOver: () => void;
};

function Ask({
  session: { me, home, homes, waiting, personal },
  request,
  address = "",
  app,
  onOver,
}: AskProps) {
  const t = useTranslations("connect");
  const mine = useTranslations("private")("title");
  const { busy, problem, run } = useWork();
  const places = [
    ...homes.filter(({ erasedOn }) => !erasedOn).map(({ id, name }) => ({ value: id, label: name })),
    ...(personal ? [{ value: personal.id, label: mine }] : []),
  ];
  // Never the private space by itself, when there is something else to choose. A home can also go away meanwhile.
  const [wanted, setWanted] = useState(home?.id);
  const chosen = places.find(({ value }) => value === wanted) ?? places[0];
  const [may, setMay] = useState<"look" | "change">("look");
  const [isSure, setIsSure] = useState(false);
  const asked = new URLSearchParams(request);
  const canAskToChange = asked.get("scope")?.split(" ").includes("write");
  const isMember = homes.some(({ id, role }) => id === chosen?.value && role !== "owner");

  /** The server says where to go, back to the program. */
  const goBack = async (answer: () => Promise<{ url: string }>) => {
    try {
      // In place of this page, so that nobody comes back to a question that they have answered.
      window.location.replace((await answer()).url);
      await new Promise(() => {}); // and until then nothing here can be pressed again
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "gone") throw error;
      onOver();
    }
  };
  if (!chosen)
    return (
      <Page title={t("noHome")}>
        <p className="mt-4 max-w-lg">
          {t(homes.length > 0 ? "closingText" : waiting.length > 0 ? "waitingText" : "noHomeText")}
        </p>
        <ToStart />
      </Page>
    );
  return (
    <Page title={t("title")}>
      <div className="mt-4 grid max-w-xl gap-7">
        <div className="grid gap-2 wrap-anywhere">
          <p>
            {app
              ? t("app.text", { from: app.from, name: brand.name, email: me.email })
              : t("text", { name: brand.name, email: me.email })}
          </p>
          {app && <p>{t("app.address", { address: app.address })}</p>}
          {app?.name && <p>{t("app.calls", { name: app.name })}</p>}
        </div>
        <section className="grid gap-3">
          <Heading>{t("whichHome")}</Heading>
          <Choice label={t("whichHome")} options={places} value={chosen.value} onChange={setWanted} />
          {chosen.value === personal?.id && (
            <p className="font-semibold">{t(app ? "app.private" : "private")}</p>
          )}
          {isMember && <p>{t("ownerSees")}</p>}
        </section>
        <section className="grid gap-3">
          <Heading>{t("may")}</Heading>
          <Choice
            label={t("may")}
            options={(canAskToChange ? (["look", "change"] as const) : (["look"] as const)).map((value) => ({
              value,
              label: t(value),
            }))}
            value={may}
            onChange={setMay}
          />
          <p>{t(may === "change" ? "changeText" : app ? "app.lookText" : "lookText")}</p>
          <p>{t(app ? "app.ai" : "ai")}</p>
        </section>
        <p className="rounded-card bg-raised p-3.5 wrap-anywhere">
          {app ? t(app.onComputer ? "app.onComputer" : "app.where", app) : t("where", { address })}
        </p>
        <Trouble problem={problem} />
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => setIsSure(true)}>
            {t("allow")}
          </Button>
          <Button
            look="quiet"
            disabled={busy}
            onClick={() => void run(() => goBack(() => api.refuseProgram(request)))}
          >
            {t("refuse")}
          </Button>
        </div>
      </div>
      {isSure && (
        <SureDialog
          title={t("sure", { home: chosen.label })}
          text={t(may === "look" ? "sureLook" : "sureChange")}
          action={t("allow")}
          says={{ full: t("full"), too_many: t("tooMany") }}
          work={() =>
            goBack(() => api.allowProgram({ request, homeId: chosen.value, canWrite: may === "change" }))
          }
          onClose={() => setIsSure(false)}
        />
      )}
    </Page>
  );
}
