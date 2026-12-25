import { Button, TextField } from "@app/ui";
import { useRouter, useSearch } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { useLanguage } from "../language.tsx";
import { Page } from "../page.tsx";
import { phoneZone } from "../say.ts";
import { accountChanged } from "../session.ts";
import { Trouble, useFieldError, useWork } from "../work.tsx";

const submit = (work: () => Promise<void>) => (event: FormEvent) => {
  event.preventDefault();
  void work();
};

export function SignInPage() {
  const t = useTranslations("goingAway");
  const { ended } = useSearch({ from: "/sign-in" });
  return ended ? <SignIn title={t("done")} text={t("after")} /> : <SignIn />;
}

/** Stands on its own page, or on the page of an invitation, which then has another title and text. */
export function SignIn({ title, text }: { title?: string; text?: string }) {
  const t = useTranslations("signIn");
  const notYet = useTranslations("start")("notYet");
  const { locale } = useLanguage();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [asked, setAsked] = useState(false);
  const [again, setAgain] = useState(false);
  const [code, setCode] = useState("");
  const { busy, problem, run } = useWork();
  const wrong = useFieldError(problem);

  const ask = () =>
    run(async () => {
      await api.askCode(email, locale);
      setCode("");
      setAgain(asked);
      setAsked(true);
    });
  const enter = () =>
    run(async () => {
      setAgain(false);
      const timeZone = phoneZone();
      await api.signIn({ code, locale, ...(timeZone && { timeZone }) });
      accountChanged();
      await router.invalidate(); // and then this page has nothing to do any more
    });

  if (!asked)
    return (
      <Page title={title ?? t("title")}>
        {text && <p className="mt-4 text-lg">{text}</p>}
        <p className="mt-4">{t("text")}</p>
        <form noValidate onSubmit={submit(ask)} className="mt-6 grid max-w-md gap-5">
          <TextField
            label={t("email")}
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            value={email}
            onValueChange={setEmail}
            error={wrong("email")}
          />
          {!wrong("email") && <Trouble problem={problem} />}
          <Button type="submit" disabled={busy}>
            {t("send")}
          </Button>
          <p className="text-ink-quiet">{notYet}</p>
        </form>
      </Page>
    );
  return (
    <Page title={t("codeTitle")}>
      <p className="mt-4 wrap-anywhere">{t("codeText", { email })}</p>
      <form noValidate onSubmit={submit(enter)} className="mt-6 grid max-w-md gap-5">
        <TextField
          key="code"
          label={t("code")}
          name="code"
          // The phone offers the code from the email.
          autoComplete="one-time-code"
          inputMode="numeric"
          autoFocus
          value={code}
          onValueChange={setCode}
          error={wrong("code")}
        />
        {!wrong("code") &&
          (problem?.code === "gone" ? (
            <p role="alert" className="font-semibold text-late">
              {t("gone")}
            </p>
          ) : (
            <Trouble problem={problem} />
          ))}
        <p role="status" className="empty:hidden">
          {again && t("sentAgain")}
        </p>
        <Button type="submit" disabled={busy}>
          {t("go")}
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button look="quiet" disabled={busy} onClick={() => void ask()}>
            {t("again")}
          </Button>
          <Button look="quiet" onClick={() => setAsked(false)}>
            {t("other")}
          </Button>
        </div>
      </form>
    </Page>
  );
}
