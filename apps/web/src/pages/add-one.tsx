import { addDays, type Day, doubtAbout, type EveryUnit, firstDueDay, type Thing } from "@app/contract";
import { Button, ButtonLink, Choice, ItemPicture, itemOf, SwitchRow, TextField, useMessage } from "@app/ui";
import { Link, useNavigate, useParams, useRouteContext, useRouter, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading, Page } from "../page.tsx";
import { AmountField, useAmounts } from "../parts/amount-field.tsx";
import { type BillName, templateOf } from "../parts/choose-bill.tsx";
import { todayIn, useWords } from "../say.ts";
import { chooseHome, homeOfPerson } from "../session.ts";
import { Trouble, useFieldError, useWork } from "../work.tsx";

const often = ["month", "year", "once"] as const;
type Often = (typeof often)[number];
const early = { week: -7, day: -1, same: 0 } as const;
type Early = keyof typeof early;

export function AddOne() {
  const { what } = useParams({ from: "/inside/add/$what" });
  // The route lets in only these names.
  return <Form key={what} what={what as BillName} />;
}

function Form({ what }: { what: BillName }) {
  const t = useTranslations("add");
  const back = useTranslations("app");
  const words = useWords();
  const { read } = useAmounts();
  const say = useMessage();
  const router = useRouter();
  const navigate = useNavigate();
  const { session } = useRouteContext({ from: "/inside" });
  // Another home can open its door while somebody types, and this bill is not for the people there.
  const [startedAt] = useState(session.home);
  const { on } = useSearch({ from: "/inside/add/$what" });
  const today = todayIn(session.home);
  const template = templateOf(what, today);
  const kind: Thing["kind"] = template?.kind ?? "utility";

  // The same id again after a lost answer, so that one bill never becomes two.
  const [ids] = useState(() => ({ thing: crypto.randomUUID(), schedule: crypto.randomUUID() }));
  const [name, setName] = useState(what === "other" ? "" : t(`names.${what}`));
  const [due, setDue] = useState<Day>(on ?? (template && firstDueDay(template, today)) ?? "");
  const [every, setEvery] = useState<Often>("month");
  const [amount, setAmount] = useState("");
  const [remind, setRemind] = useState<Record<Early, boolean>>({ week: true, day: true, same: true });
  const [missing, setMissing] = useState<{ name?: boolean; due?: boolean }>({});
  const [doubted, setDoubted] = useState<Day | null>(null);
  const { busy, problem, run } = useWork();
  const wrong = useFieldError(problem);
  const required = useTranslations("fields")("required");

  const doubt = due ? doubtAbout({ mode: "fixed", anchorDate: due }, today) : null;
  const save = () => {
    const missed = { name: name.trim() === "", due: due === "" };
    setMissing(missed);
    if (missed.name || missed.due) return;
    if (doubt && doubted !== due) return setDoubted(due);
    const remindDays = [
      ...Object.entries(early).flatMap(([key, days]) => (remind[key as Early] ? [days] : [])),
      ...(template?.remindDays ?? [1, 8, 15, 22]).filter((days) => days > 0),
    ];
    const everyUnit: EveryUnit = every === "year" ? "year" : "month";
    void run(async () => {
      const home = startedAt ?? (await homeOfPerson(t("homeName")));
      const { name: saved, schedules } = await api.addThing(home.id, {
        clientId: ids.thing,
        kind,
        template: template?.id ?? null,
        name,
        schedules: [
          {
            clientId: ids.schedule,
            template: template?.id ?? null,
            title: t(`billTitle.${every}`),
            rule:
              every === "once"
                ? { mode: "once", anchorDate: due }
                : { mode: "fixed", anchorDate: due, everyN: 1, everyUnit },
            expectedIdr: read(amount),
            remindDays,
          },
        ],
      });
      chooseHome(home.id); // so that they see what they just added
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
    <Page title={what === "other" ? t("askOther") : t("ask", { name })}>
      <p className="mt-3 text-ink-quiet">{what === "electricity" ? t("electricityHint") : t("hint")}</p>
      <div className="mt-6 grid items-start gap-6 md:grid-cols-[1fr_16rem]">
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
          className="grid max-w-lg gap-6"
        >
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
          {what === "other" && (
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
            {(Object.keys(early) as Early[]).map((key) => (
              <SwitchRow
                key={key}
                label={t(`remindDays.${key}`)}
                checked={remind[key]}
                onChange={(checked) => setRemind({ ...remind, [key]: checked })}
              />
            ))}
            <p className="mt-1 text-ink-quiet">{t("remindLate")}</p>
          </fieldset>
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
