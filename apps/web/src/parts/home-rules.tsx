import { type Day, type TemplateId, templateOn, type Thing } from "@app/contract";
import { TextField } from "@app/ui";
import { useTranslations } from "use-intl";
import { NumberField } from "./amount-field.tsx";
import { isPurchase, type HomeThing } from "./choose-bill.tsx";
import { type Rules, useRules } from "./rules.ts";
import { IntervalFields } from "./vehicle-rules.tsx";

/** Regular work, a warranty, or something that is bought again and again. */
export type HomeRule = "upkeep" | "warranty" | "purchase";

const upkeep = {
  "air-conditioner": "air-conditioner-cleaning",
  fridge: "fridge-cleaning",
  "washing-machine": "washing-machine-cleaning",
  "water-filter": "water-filter-change",
  "water-heater": "water-heater-service",
  "water-tank": "water-tank-cleaning",
  "water-pump": "water-pump-service",
  "gas-hose": "gas-hose-check",
  "septic-tank": "septic-tank-emptying",
  "other-appliance": "appliance-service",
} as const satisfies Record<Exclude<HomeThing, "electricity-token" | "gas-cylinder">, TemplateId>;

/** Nobody sells a warranty for these, nor asks for their brand. */
const isPlain = (what: HomeThing) => what === "gas-hose" || what === "septic-tank";
export const hasBrand = (what: HomeThing) => !isPurchase(what) && !isPlain(what);
/** Also what came from outside this page can have them. */
export const hasDetails = ({ template }: Pick<Thing, "template">) =>
  template !== "gas-hose" && template !== "septic-tank";
export const homeRulesOf = (what: HomeThing): readonly HomeRule[] =>
  isPurchase(what) ? ["purchase"] : isPlain(what) ? ["upkeep"] : ["upkeep", "warranty"];

export const homeTemplateOf = (what: HomeThing, name: HomeRule): TemplateId =>
  isPurchase(what) ? what : name === "warranty" ? "warranty" : upkeep[what];

/** Such as "Cuci" for an air conditioner and "Kuras" for a water tank. */
export function useHomeTitle(what: HomeThing) {
  const t = useTranslations("appliance");
  return (name: HomeRule) => (name === "warranty" ? t("warranty") : t(`titles.${what}`));
}

export function useHomeRules(what: HomeThing, today: Day) {
  return useRules<HomeRule>({
    names: homeRulesOf(what),
    today,
    templateOf: (name) => templateOn(homeTemplateOf(what, name), today)!,
    titleOf: useHomeTitle(what),
  });
}

type Props = {
  what: HomeThing;
  name: HomeRule;
  /** All that are saved together. */
  chosen: readonly HomeRule[];
  rules: Rules<HomeRule>;
  /** What the server says about one part of this rule. */
  wrong: (part: string) => string | undefined;
};

export function HomeRuleFields({ what, name, chosen, rules, wrong }: Props) {
  const t = useTranslations("appliance");
  const add = useTranslations("add");
  const required = useTranslations("fields")("required");
  const titleOf = useHomeTitle(what);
  const { typed, tried, today, change } = rules;
  const { day, everyN, everyKm } = typed[name];
  const doubt = rules.doubtOf(name, chosen);
  const dayField = {
    name: `${name}-day`,
    type: "date",
    value: day,
    onValueChange: (value: string) => change(name, { day: value }),
    error: tried && day === "" ? required : doubt ? add(`doubt.${doubt}`) : wrong("anchorDate"),
  };
  return (
    <div role="group" aria-label={titleOf(name)} className="grid gap-4">
      {name === "warranty" && <TextField label={t("until")} help={t("untilHelp")} {...dayField} />}
      {name === "upkeep" && (
        <>
          <TextField label={t("last")} help={t("lastHelp")} max={today} {...dayField} />
          <IntervalFields
            name={name}
            countsKm={false}
            everyN={everyN}
            everyKm={everyKm}
            onChange={(values) => change(name, values)}
            tried={tried}
            wrong={wrong}
          />
          <p className="text-ink-quiet">{t("everyHelp")}</p>
        </>
      )}
      {name === "purchase" && (
        <>
          <TextField label={t("lastBought")} max={today} {...dayField} />
          <NumberField
            label={t("lasts")}
            help={t("lastsHelp")}
            name="lasts"
            value={everyN}
            onChange={(value) => change(name, { everyN: value })}
            error={tried && everyN.trim() === "" ? required : wrong("everyN")}
          />
        </>
      )}
    </div>
  );
}
