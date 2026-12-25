import { addDays, type Day, doubtAbout, type EveryUnit, firstDueDay, type Thing } from "@app/contract";
import { Button, ButtonLink, Choice, ItemPicture, itemOf, SwitchRow, TextField, useMessage } from "@app/ui";
import { Link, useNavigate, useParams, useRouteContext, useRouter, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading, Page } from "../page.tsx";
import { AmountField, useAmounts } from "../parts/amount-field.tsx";
import { type BillName, templateOf, type Variant, variants } from "../parts/choose-bill.tsx";
import { homeZone, todayIn, useWords } from "../say.ts";
import { chooseHome, forgetSession, homeOfPerson } from "../session.ts";
import { Trouble, useFieldError, useWork } from "../work.tsx";

const often = ["month", "year", "once"] as const;
type Often = (typeof often)[number];
const early = { month: -30, week: -7, day: -1, same: 0 } as const;
type Early = keyof typeof early;

// These are asked for in their own words. The others are a bill with a due date.
const titles = {
  "bpjs-kesehatan": true,
  "piped-gas": true,
  "school-fees": true,
  "helper-pay": true,
  "property-tax": true,
  rent: true,
  insurance: true,
} as const satisfies Partial<Record<BillName, true>>;
type Titled = keyof typeof titles;

/** Some homes pay these every month and others once a year. */
const asksHowOften: readonly BillName[] = ["other", "rent", "insurance", "school-fees"];

export function AddOne() {
  const { what } = useParams({ from: "/inside/add/$what" });
  // The route lets in only these names.
  return <Form key={what} what={what as BillName} />;
}

const dayOf = (one: Variant, today: Day) => firstDueDay(templateOf(one, today), today);

function Form({ what }: { what: BillName }) {
  const t = useTranslations("add");
  const back = useTranslations("app");
  const mine = useTranslations("private");
  const words = useWords();
  const { read } = useAmounts();
  const say = useMessage();
  const router = useRouter();
  const navigate = useNavigate();
  const { session } = useRouteContext({ from: "/inside" });
  // Another home can open its door while somebody types, and this bill is not for the people there.
  const [startedAt] = useState(session.home);
  const isStillThere = session.homes.some(({ id, erasedOn }) => id === startedAt?.id && !erasedOn);
  const { on } = useSearch({ from: "/inside/add/$what" });
  const today = todayIn(session.places[0]);
  const [company, setCompany] = useState<BillName | Variant>(what);
  const known: readonly Variant[] = what in variants ? variants[what as keyof typeof variants] : [];
  const template = company === "other" ? undefined : templateOf(company, today);
  const kind: Thing["kind"] = template?.kind ?? "utility";

  // The same id again after a lost answer, so that one bill never becomes two.
  const [ids] = useState(() => ({ thing: crypto.randomUUID(), schedule: crypto.randomUUID() }));
  const [name, setName] = useState(what === "other" ? "" : t(`names.${what}`));
  const [due, setDue] = useState<Day>(on ?? (template && firstDueDay(template, today)) ?? "");
  const [every, setEvery] = useState<Often>(template?.everyUnit === "year" ? "year" : "month");
  const [amount, setAmount] = useState("");
  const [remind, setRemind] = useState<Record<Early, boolean | null>>({
    month: true,
    week: true,
    day: true,
    same: null,
  });
  // For something yearly the week and the day before are enough, until somebody says otherwise.
  const isOn = (key: Early) => remind[key] ?? every !== "year";
  const [onlyMe, setOnlyMe] = useState(false);
  const [missing, setMissing] = useState<{ name?: boolean; due?: boolean }>({});
  const [doubted, setDoubted] = useState<Day | null>(null);
  const { busy, problem, run } = useWork();
  const wrong = useFieldError(problem);
  const required = useTranslations("fields")("required");

  // A month ahead helps to put money aside for something yearly. For a monthly bill it is the bill before.
  const offered = (Object.keys(early) as Early[]).filter((key) => key !== "month" || every === "year");
  const choose = (next: Variant) => {
    setCompany(next);
    // The day of the company before must not stay, but one that somebody typed does.
    if (dayOf(next, today) || due === dayOf(company as Variant, today))
      setDue(dayOf(next, today) ?? on ?? "");
  };
  const doubt = due ? doubtAbout({ mode: "fixed", anchorDate: due }, today) : null;
  const save = () => {
    const missed = { name: name.trim() === "", due: due === "" };
    setMissing(missed);
    if (missed.name || missed.due) return;
    if (doubt && doubted !== due) return setDoubted(due);
    const remindDays = [
      ...offered.flatMap((key) => (isOn(key) ? [early[key]] : [])),
      ...(template?.remindDays ?? [1, 8, 15, 22]).filter((days) => days > 0),
    ];
    const everyUnit: EveryUnit = every === "year" ? "year" : "month";
    void run(async () => {
      const home = onlyMe
        ? await api.openPrivateSpace({ timeZone: session.home?.timeZone ?? homeZone() })
        : ((isStillThere ? startedAt : null) ?? (await homeOfPerson(t("homeName"))));
      const { name: saved, schedules } = await api.addThing(home.id, {
        clientId: ids.thing,
        kind,
        template: template?.id ?? null,
        name,
        schedules: [
          {
            clientId: ids.schedule,
            template: template?.id ?? null,
            title: what in titles ? t(`titles.${what as Titled}`) : t(`billTitle.${every}`),
            rule:
              every === "once"
                ? { mode: "once", anchorDate: due }
                : { mode: "fixed", anchorDate: due, everyN: 1, everyUnit },
            expectedIdr: read(amount),
            remindDays,
          },
        ],
      });
      if (onlyMe) forgetSession();
      else chooseHome(home.id); // so that they see what they just added
      await navigate({ to: "/" });
      await router.invalidate();
      // After a lost answer this can be what was typed the first time, so the answer counts.
      const first = schedules[0]?.rule.anchorDate ?? due;
      const next = addDays(first, remindDays[0]!);
      // One whose day is here or gone comes with the next message.
      say({
        text:
          next > today ? t("saved", { name: saved, day: words.day(next) }) : t("savedOnly", { name: saved }),
      });
    });
  };

  return (
    <Page
      title={
        what in titles ? t(`asks.${what as Titled}`) : what === "other" ? t("askOther") : t("ask", { name })
      }
    >
      <p className="mt-3 text-ink-quiet">
        {what in titles || what === "electricity" ? t(`hints.${what as Titled | "electricity"}`) : t("hint")}
      </p>
      <div className="mt-6 grid items-start gap-6 md:grid-cols-[1fr_16rem]">
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
          className="grid max-w-lg gap-6"
        >
          {known.length > 0 && (
            <div className="grid gap-2">
              {/* The group below has the same name for a screen reader. */}
              <span aria-hidden="true" className="font-semibold">
                {t("company")}
              </span>
              <Choice
                label={t("company")}
                options={known.map((value) => ({ value, label: t(`companies.${value}`) }))}
                value={company as Variant}
                onChange={choose}
              />
              {template?.consequence?.code === "blocked" && <p className="text-ink-quiet">{t("blocked")}</p>}
            </div>
          )}
          <TextField
            label={t("due")}
            name="due"
            type="date"
            value={due}
            onValueChange={setDue}
            error={
              (missing.due && !due && required) ||
              (doubt && doubted === due && t(`doubt.${doubt}`)) ||
              wrong("anchorDate")
            }
          />
          <TextField
            label={t("name")}
            name="name"
            autoComplete="off"
            {...(what === "other" && { help: t("nameHelp") })}
            value={name}
            onValueChange={setName}
            error={(missing.name && !name.trim() && required) || wrong("name")}
          />
          {asksHowOften.includes(what) && (
            <div className="grid gap-2">
              <span aria-hidden="true" className="font-semibold">
                {t("every")}
              </span>
              <Choice
                label={t("every")}
                options={often.map((value) => ({ value, label: t(`everyOptions.${value}`) }))}
                value={every}
                onChange={setEvery}
              />
            </div>
          )}
          <AmountField
            label={t("amount")}
            help={t("amountHelp")}
            value={amount}
            onChange={setAmount}
            error={wrong("expectedIdr")}
          />
          <fieldset>
            <legend>
              <Heading>{t("remind")}</Heading>
            </legend>
            {offered.map((key) => (
              <SwitchRow
                key={key}
                label={t(`remindDays.${key}`)}
                checked={isOn(key)}
                onChange={(checked) => setRemind({ ...remind, [key]: checked })}
              />
            ))}
            <p className="mt-1 text-ink-quiet">{t("remindLate")}</p>
          </fieldset>
          {/* Before the first bill there is nobody to hide it from, and one question less to answer. */}
          {session.places.length > 0 && (
            <SwitchRow label={mine("title")} detail={mine("switch")} checked={onlyMe} onChange={setOnlyMe} />
          )}
          <Trouble problem={problem} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              {t("save")}
            </Button>
            <ButtonLink look="quiet" link={<Link to="/add" />}>
              {back("back")}
            </ButtonLink>
          </div>
        </form>
        <div
          data-item={itemOf({ template: template?.id ?? null, kind })}
          className="hidden rounded-scene bg-tint-soft p-6 md:block"
        >
          <ItemPicture item={itemOf({ template: template?.id ?? null, kind })} size="large" />
        </div>
      </div>
    </Page>
  );
}
