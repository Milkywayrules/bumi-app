import {
  calendar,
  type Day,
  daysBetween,
  isClosedDay,
  isYearlyHoliday,
  lateTaxInterest,
  lateTaxMonths,
  lateTaxRule,
  paidLate,
  vehicleTaxDates,
} from "@app/contract";
import { ButtonLink, TextField } from "@app/ui";
import { Link, useRouteContext } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { Heading, Page } from "../page.tsx";
import { AboutTax } from "../parts/about-tax.tsx";
import { AmountField, useAmounts } from "../parts/amount-field.tsx";
import { type Province, provinceCode, ProvinceField } from "../parts/vehicle-rules.tsx";
import { isDay, todayIn, useWords } from "../say.ts";

/**
 * When the vehicle tax is due and what being late costs, for somebody without an account. Everything is worked
 * out here in the page. What people type goes to no server and into no address.
 */
export function VehicleTax() {
  const t = useTranslations("vehicleTax");
  const vehicle = useTranslations("vehicle");
  const { session } = useRouteContext({ from: "__root__" });
  const [until, setUntil] = useState("");
  const [province, setProvince] = useState<Province>("other");
  const [amount, setAmount] = useState("");
  return (
    <Page title={t("title")}>
      <meta name="description" content={t("intro")} />
      <p className="mt-4 text-lg">{t("intro")}</p>
      <div className="mt-6 grid gap-5">
        <TextField
          label={vehicle("until.vehicle-tax")}
          help={vehicle("untilHelp.vehicle-tax")}
          type="date"
          autoComplete="off"
          value={until}
          onValueChange={setUntil}
        />
        <ProvinceField value={province} onChange={setProvince} />
        <AmountField
          label={t("amount")}
          help={t("amountHelp")}
          value={amount}
          onChange={setAmount}
          error={undefined}
        />
      </div>
      <section role="status" className="mt-6 grid gap-2 rounded-card bg-raised p-4 empty:hidden">
        {isDay(until) && (
          <Answer until={until} province={province} amount={amount} today={todayIn(session?.home)} />
        )}
      </section>
      <p className="mt-4 text-ink-quiet">{t("private")}</p>
      <section className="mt-8 grid justify-items-start gap-3">
        <Heading>{t("remindTitle")}</Heading>
        <p>{t("remind")}</p>
        <ButtonLink link={<Link to={session ? "/add" : "/"} />}>{t(session ? "add" : "more")}</ButtonLink>
      </section>
    </Page>
  );
}

// Tax runs for a year and can be paid some months before. A later day comes from the plate, which runs for five.
const farthest = 550;

function Answer({
  until,
  province,
  amount,
  today,
}: {
  until: Day;
  province: Province;
  amount: string;
  today: Day;
}) {
  const t = useTranslations("vehicleTax");
  const vehicle = useTranslations("vehicle");
  const words = useWords();
  const { read } = useAmounts();
  const code = provinceCode(province);
  const { dueOn, onClosedDay } = vehicleTaxDates(until, code);
  const day = words.day(dueOn);
  if (daysBetween(today, until) > farthest) return <p className="text-lg font-bold">{t("tooFar")}</p>;
  if (today <= dueOn)
    return (
      <>
        <p className="text-lg font-bold">{t("due", { day })}</p>
        {code === null && <p>{t("unknownProvince")}</p>}
        <AboutTax dueOn={dueOn} province={code} today={today} />
      </>
    );
  // On the first days after a closed day, paying can still be in time.
  const isClosed = isClosedDay(dueOn, calendar) || isYearlyHoliday(dueOn);
  if (isClosed && paidLate(dueOn, today, onClosedDay, calendar) !== true)
    return (
      <>
        <p className="text-lg font-bold">{t("over", { day })}</p>
        <p>{vehicle("closedAsk")}</p>
      </>
    );
  const months = lateTaxMonths(dueOn, today);
  const tax = read(amount);
  return (
    <>
      <p className="text-lg font-bold">{t("over", { day })}</p>
      <p>
        {t(months === lateTaxRule.mostMonths ? "monthsMost" : "months", {
          percent: String(lateTaxRule.percentPerMonth),
          months: String(months),
        })}
      </p>
      {tax !== null && (
        <p className="type-figure text-lg font-bold">
          {t("interest", { amount: words.money(lateTaxInterest(tax, months)) })}
        </p>
      )}
      <p className="text-ink-quiet">
        {t("estimate")} {months > 12 && t("moreYears")} {dueOn < lateTaxRule.validFrom && t("olderRule")}{" "}
        <a href={lateTaxRule.source.url} rel="noreferrer" className="underline">
          {t("source", { rule: lateTaxRule.source.title })}
        </a>
      </p>
    </>
  );
}
