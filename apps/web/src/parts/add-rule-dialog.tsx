import type { Day, WholeThing } from "@app/contract";
import { Button, Choice, Dialog } from "@app/ui";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api, lastChange } from "../api.ts";
import { Trouble, useFieldError, useSave } from "../work.tsx";
import { type VehicleName, vehicles } from "./choose-bill.tsx";
import { useUndo } from "./undo.ts";
import {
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
  const [wanted, setName] = useState(missing[0]!);
  // Somebody else at home can add the same one meanwhile.
  const name = missing.includes(wanted) ? wanted : missing[0]!;
  const rules = useVehicleRules(vehicleOf(thing)!, today, provinceOf(thing.details.province));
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
            const { title } = await api.addSchedule(homeId, thing.id, rules.scheduleOf(name));
            const change = lastChange();
            await show(t("ruleAdded", { title }), undoOf([change]));
            onClose();
          });
        }}
        className="grid gap-5"
      >
        <Choice
          label={t("addRuleWhat")}
          options={missing.map((value) => ({ value, label: t(`rules.${value}`) }))}
          value={name}
          onChange={setName}
        />
        <RuleFields name={name} chosen={[name]} rules={rules} wrong={wrong} />
        <Trouble problem={problem} />
        <Button type="submit" wide disabled={busy}>
          {app("save")}
        </Button>
      </form>
    </Dialog>
  );
}
