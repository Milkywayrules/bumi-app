import { brand, type DeletionItem, type DeletionRequest, limits } from "@app/contract";
import { Button, ButtonLink } from "@app/ui";
import { Link, useLoaderData, useParams, useRouteContext, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useFormatter, useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Page } from "../page.tsx";
import { SureDialog } from "../parts/sure-dialog.tsx";
import { useWords } from "../say.ts";
import { chooseHome, type Session } from "../session.ts";
import { Trouble, useWork } from "../work.tsx";
import { SignIn } from "./sign-in.tsx";

/** Where somebody says yes or no to what a program wants to delete. */
export function Deletion() {
  const t = useTranslations("deletion");
  const { session } = useRouteContext({ from: "__root__" });
  const found = useLoaderData({ from: "/deletion/$homeId/$requestId" });
  const { homeId, requestId } = useParams({ from: "/deletion/$homeId/$requestId" });
  if (!session) return <SignIn title={t("signIn")} text={t("signInText")} />;
  if (found === null) return null; // just signed in, and the request is on its way
  if (found === "unknown")
    return (
      <Page title={t("unknown")}>
        <p className="mt-4 max-w-lg wrap-anywhere">{t("unknownText", { email: session.me.email })}</p>
        <ToStart />
      </Page>
    );
  return <Ask key={requestId} session={session} homeId={homeId} asked={found} />;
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

function useNameOf() {
  const t = useTranslations("bin");
  const words = useWords();
  return ({ title, thing: { name: thing }, entry }: DeletionItem) => {
    if (entry) return t(`entries.${entry.kind}`, { thing, day: words.shortDay(entry.happenedOn) });
    return title === null ? thing : t("schedule", { name: title, thing });
  };
}

type AskProps = { session: Session; homeId: string; asked: DeletionRequest };

function Ask({ session: { me, homes, personal }, homeId, asked }: AskProps) {
  const t = useTranslations("deletion");
  const connect = useTranslations("connect");
  const mine = useTranslations("private")("title");
  const nameOf = useNameOf();
  const router = useRouter();
  const { busy, problem, run } = useWork();
  const [answer, setAnswer] = useState<DeletionRequest | null>(null);
  const [isSure, setIsSure] = useState(false);
  const { id, status, items, reason, program } = answer ?? asked;
  const isPrivate = homeId === personal?.id;
  if (status !== "waiting")
    return (
      <Page title={t(status)}>
        <p className="mt-4 max-w-lg">{t(`${status}Text`)}</p>
        {status === "confirmed" ? (
          <div className="mt-6">
            <ButtonLink
              look="quiet"
              icon="bin"
              // The bin shows the home that is open, and this can be another one.
              link={
                <Link
                  to="/settings/bin"
                  search={isPrivate ? { private: true } : {}}
                  onClick={() => isPrivate || chooseHome(homeId)}
                />
              }
            >
              {t("toBin")}
            </ButtonLink>
          </div>
        ) : (
          <ToStart />
        )}
      </Page>
    );
  const decide = async (what: "confirm" | "refuse") => {
    setAnswer(await api.answerDeletion(homeId, id, what));
    // Every other page may have shown it.
    await router.invalidate();
  };
  const isMuch = items.length > limits.deletionsWithoutCode;
  const named =
    program === null || program.personId !== me.id
      ? t("somebody")
      : program.from === null
        ? connect("terminal", { name: brand.name })
        : connect("app.from", { from: program.from });
  const [first] = items;
  return (
    <Page
      title={
        items.length === 1 ? t("title", { name: nameOf(first!) }) : t("titleMany", { count: items.length })
      }
    >
      <div className="mt-4 grid max-w-xl gap-6">
        <p className="wrap-anywhere">
          {t("text", {
            program: named,
            home: isPrivate ? mine : (homes.find((one) => one.id === homeId)?.name ?? ""),
          })}
        </p>
        <ul className="grid list-none gap-2">
          {items.map((item) => (
            <Item key={item.id} item={item} name={nameOf(item)} />
          ))}
        </ul>
        {reason !== null && (
          <figure className="grid gap-1">
            <figcaption className="text-ink-quiet">{t("reason")}</figcaption>
            <blockquote className="wrap-anywhere" dir="auto">
              “{reason}”
            </blockquote>
          </figure>
        )}
        <p>{t("careful")}</p>
        <p className="text-ink-quiet">{t("back")}</p>
        <Trouble problem={problem} />
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={busy}
            onClick={() => (isMuch ? setIsSure(true) : void run(() => decide("confirm")))}
          >
            {t("confirm")}
          </Button>
          <Button look="quiet" disabled={busy} onClick={() => void run(() => decide("refuse"))}>
            {t("refuse")}
          </Button>
        </div>
      </div>
      {isSure && (
        <SureDialog
          title={t("titleMany", { count: items.length })}
          text={t("back")}
          action={t("confirm")}
          work={() => decide("confirm")}
          onClose={() => setIsSure(false)}
        />
      )}
    </Page>
  );
}

function Item({ item, name }: { item: DeletionItem; name: string }) {
  const t = useTranslations("deletion");
  const format = useFormatter();
  const words = useWords();
  const { entry, byProgram, formerNames } = item;
  const along = (["schedules", "entries", "proofs"] as const).flatMap((key) =>
    item[key] > 0 ? t(key, { count: item[key] }) : [],
  );
  return (
    <li className="grid rounded-card bg-raised p-3.5 leading-snug wrap-anywhere">
      <span className="font-semibold">{name}</span>
      {entry !== null && entry.amountIdr !== null && <span>{words.money(entry.amountIdr)}</span>}
      {/* Somebody else's words, so they stand apart from ours. */}
      {entry?.note && <span className="line-clamp-3 text-ink-quiet">{t("note", { note: entry.note })}</span>}
      {along.length > 0 && (
        <span className="text-ink-quiet">
          {t("goesToo", { what: format.list(along, { type: "conjunction" }) })}
        </span>
      )}
      {byProgram && (
        <span className="mt-1.5">
          {formerNames.length > 0
            ? t("formerNames", { names: format.list(formerNames.map((one) => `“${one}”`)) })
            : t("byProgram")}
        </span>
      )}
    </li>
  );
}
