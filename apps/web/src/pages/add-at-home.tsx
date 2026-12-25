import { type Thing, templateOn } from "@app/contract";
import { TextField } from "@app/ui";
import { useParams, useRouteContext } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading, Page } from "../page.tsx";
import { AddForm, RuleSwitches, useAdded } from "../parts/add-form.tsx";
import { AmountField, useAmounts } from "../parts/amount-field.tsx";
import { type HomeThing, isPurchase } from "../parts/choose-bill.tsx";
import { DetailFields, detailsOf, noDetails } from "../parts/detail-fields.tsx";
import {
  hasBrand,
  type HomeRule,
  HomeRuleFields,
  homeRulesOf,
  homeTemplateOf,
  useHomeRules,
  useHomeTitle,
} from "../parts/home-rules.tsx";
import { useNewPlace } from "../parts/new-place.tsx";
import { todayIn } from "../say.ts";
import { useFieldError, useWork } from "../work.tsx";

/** An appliance with its upkeep and warranty, or something that runs out, such as gas. */
export function AddAtHome() {
  const { what } = useParams({ from: "/inside/add/home/$what" });
  // The route lets in only these names.
  return <Form key={what} what={what as HomeThing} />;
}

function Form({ what }: { what: HomeThing }) {
  const t = useTranslations("appliance");
  const vehicle = useTranslations("vehicle");
  const add = useTranslations("add");
  const required = useTranslations("fields")("required");
  const { read } = useAmounts();
  const { session } = useRouteContext({ from: "/inside" });
  const place = useNewPlace();
  const added = useAdded(place);
  const today = todayIn(session.places[0]);
  const names = homeRulesOf(what);
  const kind: Thing["kind"] = templateOn(homeTemplateOf(what, names[0]!), today)!.kind;

  // The same id again after a lost answer, so that one appliance never becomes two.
  const [clientId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(what === "other-appliance" ? "" : add(`names.${what}`));
  const [chosen, setChosen] = useState<readonly HomeRule[]>([names[0]!]);
  const [amount, setAmount] = useState("");
  const [details, setDetails] = useState(noDetails);
  const rules = useHomeRules(what, today);
  const titleOf = useHomeTitle(what);
  const [tried, setTried] = useState(false);
  const { busy, problem, run } = useWork();
  const wrong = useFieldError(problem);

  const save = () => {
    setTried(true);
    const canSave = rules.canSave(chosen);
    if (name.trim() === "" || chosen.length === 0 || !canSave) return;
    void run(async () => {
      const thing = await place.save((homeId) =>
        api.addThing(homeId, {
          clientId,
          kind,
          template: what,
          name,
          details: detailsOf(details),
          schedules: chosen.map((one) => ({
            ...rules.scheduleOf(one),
            // A warranty costs nothing when it ends.
            ...(one !== "warranty" && { expectedIdr: read(amount) }),
          })),
        }),
      );
      await added(thing.id, add("savedOnly", { name: thing.name }));
    });
  };
  const fields = (one: HomeRule) => (
    <HomeRuleFields
      what={what}
      name={one}
      chosen={chosen}
      rules={rules}
      wrong={(part) => wrong(`schedules.${chosen.indexOf(one)}.rule.${part}`)}
    />
  );

  return (
    <Page
      title={
        isPurchase(what)
          ? t(`asks.${what}`)
          : what === "other-appliance"
            ? t("askOther")
            : t("ask", { name: add(`names.${what}`) })
      }
    >
      <p className="mt-3 text-ink-quiet">{isPurchase(what) ? t("purchaseText") : vehicle("text")}</p>
      <AddForm of={{ template: what, kind }} place={place} busy={busy} problem={problem} onSave={save}>
        <TextField
          label={vehicle("name")}
          {...(!isPurchase(what) && { help: t("nameHelp") })}
          name="name"
          autoComplete="off"
          value={name}
          onValueChange={setName}
          error={tried && !name.trim() ? required : wrong("name")}
        />
        {names.length === 1 ? (
          fields(names[0]!)
        ) : (
          <RuleSwitches
            names={names}
            chosen={chosen}
            onChange={setChosen}
            labelOf={titleOf}
            detailOf={(one) => t(one === "warranty" ? "warrantyText" : "upkeepText")}
            tried={tried}
          >
            {fields}
          </RuleSwitches>
        )}
        {chosen.some((one) => one !== "warranty") && (
          <AmountField
            label={t(isPurchase(what) ? "price" : "cost")}
            help={add("amountHelp")}
            value={amount}
            onChange={setAmount}
            error={wrong("schedules.0.expectedIdr")}
          />
        )}
        {hasBrand(what) && (
          <section className="grid gap-4">
            <Heading>{t("more")}</Heading>
            <DetailFields value={details} onChange={setDetails} wrong={wrong} />
          </section>
        )}
      </AddForm>
    </Page>
  );
}
