import { type Thing, templateOn } from "@app/contract";
import { Button, ButtonLink, ItemPicture, itemOf, SwitchRow, TextField, useMessage } from "@app/ui";
import { Link, useNavigate, useParams, useRouteContext, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading, Page } from "../page.tsx";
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
import { Trouble, useFieldError, useWork } from "../work.tsx";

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
  const app = useTranslations("app");
  const required = useTranslations("fields")("required");
  const { read } = useAmounts();
  const say = useMessage();
  const router = useRouter();
  const navigate = useNavigate();
  const { session } = useRouteContext({ from: "/inside" });
  const place = useNewPlace();
  const today = todayIn(session.places[0]);
  const names = homeRulesOf(what);
  const kind: Thing["kind"] = templateOn(homeTemplateOf(what, names[0]!), today)!.kind;
  const item = itemOf({ template: what, kind });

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
      await navigate({
        to: "/things/$thingId",
        params: { thingId: thing.id },
        search: place.onlyMe ? { private: true } : {},
      });
      await router.invalidate();
      say({ text: add("savedOnly", { name: thing.name }) });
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
            <section className="grid gap-2">
              <Heading>{vehicle("remind")}</Heading>
              <ul className="list-none">
                {names.map((one) => {
                  const isOn = chosen.includes(one);
                  return (
                    <li key={one} className="border-t border-hairline first:border-t-0">
                      <SwitchRow
                        label={titleOf(one)}
                        detail={t(one === "warranty" ? "warrantyText" : "upkeepText")}
                        checked={isOn}
                        onChange={(on) =>
                          setChosen(names.filter((each) => (each === one ? on : chosen.includes(each))))
                        }
                      />
                      {isOn && <div className="pt-1 pb-5">{fields(one)}</div>}
                    </li>
                  );
                })}
              </ul>
              <p role="alert" className="font-semibold text-late empty:hidden">
                {tried && chosen.length === 0 && vehicle("needsOne")}
              </p>
            </section>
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
          {place.question(busy)}
          <Trouble problem={problem} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || place.isGone}>
              {add("save")}
            </Button>
            <ButtonLink look="quiet" link={<Link to="/add" />}>
              {app("back")}
            </ButtonLink>
          </div>
        </form>
        <div data-item={item} className="hidden rounded-scene bg-tint-soft p-6 md:block">
          <ItemPicture item={item} size="large" />
        </div>
      </div>
    </Page>
  );
}
