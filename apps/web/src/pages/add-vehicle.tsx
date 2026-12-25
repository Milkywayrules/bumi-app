import { limits } from "@app/contract";
import { TextField } from "@app/ui";
import { useParams, useRouteContext } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api, ApiError } from "../api.ts";
import { Page } from "../page.tsx";
import { AddForm, RuleSwitches, useAdded } from "../parts/add-form.tsx";
import { NumberField, useAmounts } from "../parts/amount-field.tsx";
import type { VehicleName } from "../parts/choose-bill.tsx";
import { useNewPlace } from "../parts/new-place.tsx";
import {
  type Province,
  provinceCode,
  RuleFields,
  type RuleName,
  ruleNames,
  useVehicleRules,
} from "../parts/vehicle-rules.tsx";
import { todayIn } from "../say.ts";
import { useFieldError, useWork } from "../work.tsx";

export function AddVehicle() {
  const { what } = useParams({ from: "/inside/add/vehicle/$what" });
  // The route lets in only these names.
  return <Form key={what} what={what as VehicleName} />;
}

function Form({ what }: { what: VehicleName }) {
  const t = useTranslations("vehicle");
  const add = useTranslations("add");
  const fields = useTranslations("fields");
  const required = fields("required");
  const { readWhole: read } = useAmounts();
  const { session } = useRouteContext({ from: "/inside" });
  const place = useNewPlace();
  const added = useAdded(place);
  const today = todayIn(session.places[0]);

  // The same ids again after a lost answer, so that one vehicle never becomes two.
  const [ids] = useState(() => ({
    thing: crypto.randomUUID(),
    reading: crypto.randomUUID(),
  }));
  const [name, setName] = useState(add(`names.${what}`));
  const [plate, setPlate] = useState("");
  const [km, setKm] = useState("");
  const [province, setProvince] = useState<Province>("other");
  const [chosen, setChosen] = useState<readonly RuleName[]>(["vehicle-tax"]);
  const rules = useVehicleRules(what, today, province);
  const kmNow = read(km);
  const isTooFar = kmNow !== null && kmNow > limits.odometerKm;
  const [tried, setTried] = useState(false);
  const { busy, problem, run } = useWork();
  const wrong = useFieldError(problem);

  const save = () => {
    setTried(true);
    const canSave = rules.canSave(chosen);
    if (name.trim() === "" || chosen.length === 0 || isTooFar || !canSave) return;
    void run(async () => {
      let text = add("savedOnly", { name });
      const thing = await place.save(async (homeId) => {
        const saved = await api.addThing(homeId, {
          clientId: ids.thing,
          kind: "vehicle",
          template: what,
          name,
          details: { plate: plate.trim() || null, province: provinceCode(province) },
          schedules: chosen.map(rules.scheduleOf),
        });
        text = add("savedOnly", { name: saved.name });
        if (kmNow !== null)
          await api
            .addEntry(homeId, {
              clientId: ids.reading,
              thingId: saved.id,
              content: { kind: "odometer", happenedOn: today, odometerKm: kmNow },
            })
            .catch((error: unknown) => {
              // The vehicle is there, so the form must not look as if nothing was saved.
              if (!(error instanceof ApiError)) throw error;
              text = t("kmMissed", { name: saved.name });
            });
        return saved;
      });
      await added(thing.id, text);
    });
  };

  return (
    <Page title={t(`asks.${what}`)}>
      <p className="mt-3 text-ink-quiet">{t("text")}</p>
      <AddForm
        of={{ template: what, kind: "vehicle" }}
        place={place}
        busy={busy}
        problem={problem}
        onSave={save}
      >
        <TextField
          label={t("name")}
          help={t("nameHelp")}
          name="name"
          autoComplete="off"
          value={name}
          onValueChange={setName}
          error={tried && !name.trim() ? required : wrong("name")}
        />
        <RuleSwitches
          names={ruleNames}
          chosen={chosen}
          onChange={setChosen}
          labelOf={(one) => t(`rules.${one}`)}
          detailOf={(one) => t(`details.${one}`)}
          tried={tried}
        >
          {(one) => (
            <RuleFields
              name={one}
              chosen={chosen}
              rules={rules}
              wrong={(part) => wrong(`schedules.${chosen.indexOf(one)}.rule.${part}`)}
              onProvince={setProvince}
            />
          )}
        </RuleSwitches>
        <NumberField
          label={t("km")}
          help={t("kmHelp")}
          name="km"
          value={km}
          onChange={setKm}
          error={isTooFar ? fields("too_big") : undefined}
        />
        <TextField
          label={t("plate")}
          help={t("optional")}
          name="plate"
          autoComplete="off"
          autoCapitalize="characters"
          value={plate}
          onValueChange={setPlate}
          error={wrong("details.plate")}
        />
      </AddForm>
    </Page>
  );
}
