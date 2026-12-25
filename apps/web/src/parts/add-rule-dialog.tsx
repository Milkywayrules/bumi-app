import type { Day, WholeThing } from "@app/contract";
import { Button, Choice, Dialog } from "@app/ui";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api, lastChange } from "../api.ts";
import { Trouble, useFieldError, useSave } from "../work.tsx";
import { type VehicleName, vehicles } from "./choose-bill.tsx";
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

/** What this vehicle does not remind of yet. */
export function missingRules(thing: WholeThing): RuleName[] {
  const what = vehicleOf(thing);
  if (!what || thing.archivedAt !== null) return [];
  const used = new Set(thing.schedules.map(({ template }) => template));
  return ruleNames.filter((name) => !used.has(templateIdOf(what, name)));
}

type Props = {
  homeId: string;
  thing: WholeThing;
  today: Day;
  /** At least one. */
  missing: readonly RuleName[];
  onClose: () => void;
};

export function AddRuleDialog({ homeId, thing, today, missing, onClose }: Props) {
  const t = useTranslations("vehicle");
  const app = useTranslations("app");
  // The page shows the new one before this form closes, and by then nothing may be missing.
  const [offered] = useState(missing);
  const [name, setName] = useState(offered[0]!);
  const [province, setProvince] = useState(provinceOf(thing.details.province));
  const rules = useVehicleRules(vehicleOf(thing)!, today, province);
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
            if (name === "vehicle-tax" && province !== provinceOf(thing.details.province)) {
              const details = { ...thing.details, province: provinceCode(province) };
              await api.changeThing(homeId, thing.id, { version: thing.version, details });
              changes.push(lastChange());
            }
            await show(
              t("ruleAdded", { title: saved.title }), // A step that was saved by the first try is not known here, and half an undo would mislead.
              undoOf(changes.includes(null) ? [] : changes),
            );
            onClose();
          });
        }}
        className="grid gap-5"
      >
        <Choice
          label={t("addRuleWhat")}
          options={offered.map((value) => ({ value, label: t(`rules.${value}`) }))}
          value={name}
          onChange={setName}
        />
        <RuleFields name={name} chosen={[name]} rules={rules} wrong={wrong} onProvince={setProvince} />
        <Trouble problem={problem} />
        <Button type="submit" wide disabled={busy}>
          {app("save")}
        </Button>
      </form>
    </Dialog>
  );
}
