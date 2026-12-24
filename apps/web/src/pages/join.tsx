import type { InvitedTo, Me } from "@app/contract";
import { Button, ButtonLink, TextField } from "@app/ui";
import { Link, useLoaderData, useLocation, useRouteContext, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Page } from "../page.tsx";
import { Waiting } from "../parts/waiting.tsx";
import { chooseHome, forgetSession } from "../session.ts";
import { Trouble, useFieldError, useWork } from "../work.tsx";
import { SignIn } from "./sign-in.tsx";

/** Where the link of an invitation leads. Signing in happens here too, so the link is never lost. */
export function Join() {
  const t = useTranslations("join");
  const { session } = useRouteContext({ from: "__root__" });
  const invited = useLoaderData({ from: "/join" });
  if (!session || !invited) return <SignIn title={t("title")} text={t("signIn")} />;
  if (invited === "gone")
    return (
      <Page title={t("gone")}>
        <p className="mt-4">{t("goneText")}</p>
        <div className="mt-6">
          <ButtonLink look="quiet" link={<Link to="/" />}>
            {t("toStart")}
          </ButtonLink>
        </div>
      </Page>
    );
  const { home, state } = invited;
  if (state === "waiting")
    return (
      <Page title={t("waiting")}>
        <div className="mt-4 max-w-lg">
          <Waiting personId={session.me.id} homes={[home]} />
        </div>
      </Page>
    );
  if (state === "at_home")
    return (
      <Page title={t("atHome", { home: home.name })}>
        <div className="mt-6">
          <ButtonLink link={<Link to="/" onClick={() => chooseHome(home.id)} />}>{t("open")}</ButtonLink>
        </div>
      </Page>
    );
  return <AskIn key={home.id} me={session.me} home={home} />;
}

/** The owner decides by the name alone, so nobody comes without one. */
function AskIn({ me, home }: { me: Me; home: InvitedTo["home"] }) {
  const t = useTranslations("join");
  const token = useLocation().hash;
  const router = useRouter();
  const [name, setName] = useState(me.name ?? "");
  const [missing, setMissing] = useState(false);
  const required = useTranslations("fields")("required");
  const { busy, problem, run } = useWork();
  const wrong = useFieldError(problem);
  return (
    <Page title={t("ask", { home: home.name })}>
      <p className="mt-4 max-w-lg">{t("askText")}</p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setMissing(name.trim() === "");
          if (name.trim() === "") return;
          void run(async () => {
            if (name.trim() !== me.name) await api.changeMe({ name });
            await api.acceptInvitation(token);
            forgetSession();
            await router.invalidate();
          });
        }}
        className="mt-6 grid max-w-md gap-5"
      >
        <TextField
          label={t("name")}
          help={t("nameHelp")}
          name="name"
          autoComplete="nickname"
          value={name}
          onValueChange={setName}
          error={(missing && name.trim() === "" && required) || wrong("name")}
        />
        {!wrong("name") && <Trouble problem={problem} full={t("full")} />}
        <Button type="submit" disabled={busy}>
          {t("askIn")}
        </Button>
      </form>
    </Page>
  );
}
