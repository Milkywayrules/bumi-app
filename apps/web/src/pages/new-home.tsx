import { Button, ButtonLink, SwitchRow, TextField, useMessage } from "@app/ui";
import { Link, useLoaderData, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading, Page } from "../page.tsx";
import { chooseHome } from "../session.ts";
import { Trouble, useFieldError, useWork } from "../work.tsx";

/** For somebody who goes their own way: a new home that starts with a copy of what they choose here. */
export function NewHome() {
  const { home } = useLoaderData({ from: "/inside/settings/new-home" });
  return <Form key={home.id} />;
}

function Form() {
  const t = useTranslations("newHome");
  const app = useTranslations("app");
  const required = useTranslations("fields")("required");
  const { home, things } = useLoaderData({ from: "/inside/settings/new-home" });
  const say = useMessage();
  const router = useRouter();
  const navigate = useNavigate();
  // The same id again after a lost answer, so that nobody gets two new homes.
  const [clientId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState("");
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
  const [tried, setTried] = useState(false);
  const { busy, problem, run } = useWork();
  const wrong = useFieldError(problem);
  const chosen = things.filter(({ id }) => !leftOut.has(id));

  const turn = (id: string, on: boolean) => {
    const next = new Set(leftOut);
    if (on) next.delete(id);
    else next.add(id);
    setLeftOut(next);
  };
  const make = () => {
    setTried(true);
    if (name.trim() === "" || chosen.length === 0) return;
    void run(async () => {
      const made = await api.copyHome(home.id, { clientId, name, thingIds: chosen.map(({ id }) => id) });
      chooseHome(made.id);
      await navigate({ to: "/things" });
      await router.invalidate({ sync: true });
      say({ text: t("done", { home: made.name }) });
    });
  };
  const back = (
    <ButtonLink look="quiet" link={<Link to="/settings/people" />}>
      {app("back")}
    </ButtonLink>
  );
  if (things.length === 0)
    return (
      <Page title={t("title", { home: home.name })}>
        <p className="mt-3 text-ink-quiet">{t("none", { home: home.name })}</p>
        <div className="mt-6">{back}</div>
      </Page>
    );
  return (
    <Page title={t("title", { home: home.name })}>
      <p className="mt-3 max-w-lg text-ink-quiet">{t("text")}</p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          make();
        }}
        className="mt-6 grid max-w-lg gap-6"
      >
        <TextField
          label={t("name")}
          name="homeName"
          autoComplete="off"
          value={name}
          onValueChange={setName}
          error={tried && !name.trim() ? required : wrong("name")}
        />
        <section className="grid gap-2">
          <Heading>{t("what")}</Heading>
          <p className="text-ink-quiet">{t("comes")}</p>
          <ul className="list-none">
            {things
              .toSorted((a, b) => a.name.localeCompare(b.name))
              .map(({ id, name: thing, details: { room, plate, brand }, forWhom }) => (
                <li key={id} className="border-t border-hairline first:border-t-0">
                  <SwitchRow
                    label={thing}
                    detail={[room, plate, brand, forWhom].filter(Boolean).join(", ")}
                    checked={!leftOut.has(id)}
                    disabled={busy}
                    onChange={(on) => turn(id, on)}
                  />
                </li>
              ))}
          </ul>
          <p role="alert" className="font-semibold text-late empty:hidden">
            {tried && chosen.length === 0 && t("needsOne")}
          </p>
        </section>
        <p>{t(home.erasedOn ? "stayClosing" : "stay", { home: home.name })}</p>
        {!wrong("name") && <Trouble problem={problem} full={t("full")} />}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            {t("go")}
          </Button>
          {back}
        </div>
      </form>
    </Page>
  );
}
