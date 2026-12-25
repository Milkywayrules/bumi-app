import type { Day, WholeThing } from "@app/contract";
import { Button, Choice, Dialog } from "@app/ui";
import { type ReactNode, useState } from "react";
import { useTranslations } from "use-intl";
import { api, lastChange } from "../api.ts";
import { Trouble, useFieldError, useSave } from "../work.tsx";
import { type HomeThing, homeThings, type VehicleName, vehicles } from "./choose-bill.tsx";
import {
  type HomeRule,
  HomeRuleFields,
  homeRulesOf,
  homeTemplateOf,
  useHomeRules,
  useHomeTitle,
} from "./home-rules.tsx";
import type { Rules } from "./rules.ts";
import { useUndo } from "./undo.ts";
import {
  provinceCode,
  provinceOf,
  RuleFields,
  type RuleName,
  ruleNames,
  templateIdOf,
  useVehicleRules,
} from "./vehicle-rules.tsx";

const vehicleOf = ({ template }: Pick<WholeThing, "template">): VehicleName | undefined =>
  vehicles.find((one) => one === template);
const homeThingOf = ({ template }: Pick<WholeThing, "template">): HomeThing | undefined =>
  homeThings.find((one) => one === template);

/** What this vehicle or appliance does not remind of yet. */
export function missingRules(thing: WholeThing): (RuleName | HomeRule)[] {
  if (thing.archivedAt !== null) return [];
  const used = new Set<string | null>(thing.schedules.map(({ template }) => template));
  const vehicle = vehicleOf(thing);
  if (vehicle) return ruleNames.filter((name) => !used.has(templateIdOf(vehicle, name)));
  const what = homeThingOf(thing);
  return what ? homeRulesOf(what).filter((name) => !used.has(homeTemplateOf(what, name))) : [];
}

type Props = {
  homeId: string;
  thing: WholeThing;
  today: Day;
  /** At least one. */
  missing: readonly (RuleName | HomeRule)[];
  onClose: () => void;
};

export function AddRuleDialog({ missing, ...props }: Props) {
  return vehicleOf(props.thing) ? (
    <ForVehicle {...props} missing={missing as readonly RuleName[]} />
  ) : (
    <ForAppliance {...props} missing={missing as readonly HomeRule[]} />
  );
}

type Asked<Name> = Omit<Props, "missing"> & { missing: readonly Name[] };

function ForVehicle(props: Asked<RuleName>) {
  const { homeId, thing, today } = props;
  const t = useTranslations("vehicle");
  const [province, setProvince] = useState(provinceOf(thing.details.province));
  const rules = useVehicleRules(vehicleOf(thing)!, today, province);
  return (
    <RuleDialog
      {...props}
      rules={rules}
      titleOf={(name) => t(`rules.${name}`)}
      alsoSave={async (name) => {
        if (name !== "vehicle-tax" || province === provinceOf(thing.details.province)) return false;
        const details = { province: provinceCode(province) };
        await api.changeThing(homeId, thing.id, { version: thing.version, details });
        return true;
      }}
    >
      {(name, wrong) => (
        <RuleFields name={name} chosen={[name]} rules={rules} wrong={wrong} onProvince={setProvince} />
      )}
    </RuleDialog>
  );
}

function ForAppliance(props: Asked<HomeRule>) {
  const what = homeThingOf(props.thing)!;
  const rules = useHomeRules(what, props.today);
  return (
    <RuleDialog {...props} rules={rules} titleOf={useHomeTitle(what)}>
      {(name, wrong) => (
        <HomeRuleFields what={what} name={name} chosen={[name]} rules={rules} wrong={wrong} />
      )}
    </RuleDialog>
  );
}

function RuleDialog<Name extends string>({
  homeId,
  thing,
  missing,
  onClose,
  rules,
  titleOf,
  alsoSave,
  children,
}: Asked<Name> & {
  rules: Pick<Rules<Name>, "canSave" | "scheduleOf">;
  titleOf: (name: Name) => string;
  /** A second step, and whether it changed something. */
  alsoSave?: (name: Name) => Promise<boolean>;
  children: (name: Name, wrong: (part: string) => string | undefined) => ReactNode;
}) {
  const t = useTranslations("vehicle");
  const app = useTranslations("app");
  // The page shows the new one before this form closes, and by then nothing may be missing.
  const [offered] = useState(missing);
  const [name, setName] = useState(offered[0]!);
  const { busy, problem, run, show } = useSave({ onOld: onClose });
  const wrong = useFieldError(problem);
  const undoOf = useUndo(homeId);
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={t("addRuleTitle", { thing: thing.name })}
      closeLabel={app("close")}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!rules.canSave([name])) return;
          void run(async () => {
            const wanted = rules.scheduleOf(name);
            const saved = await api.addSchedule(homeId, thing.id, wanted);
            const changes = [lastChange()];
            // After a lost answer the first try is there already, maybe with another day than the one typed now.
            const { mode: _, ...rule } = wanted.rule;
            if (
              Object.entries(rule).some(
                ([key, value]) => saved.rule[key as keyof typeof saved.rule] !== value,
              )
            ) {
              await api.changeSchedule(homeId, saved.id, { version: saved.version, rule });
              changes.push(lastChange());
            }
            if (await alsoSave?.(name)) changes.push(lastChange());
            // A step that was saved by the first try is not known here, and half an undo would mislead.
            await show(t("ruleAdded", { title: saved.title }), undoOf(changes.includes(null) ? [] : changes));
            onClose();
          });
        }}
        className="grid gap-5"
      >
        <Choice
          label={t("addRuleWhat")}
          options={offered.map((value) => ({ value, label: titleOf(value) }))}
          value={name}
          onChange={setName}
        />
        {children(name, wrong)}
        <Trouble problem={problem} />
        <Button type="submit" wide disabled={busy}>
          {app("save")}
        </Button>
      </form>
    </Dialog>
  );
}
