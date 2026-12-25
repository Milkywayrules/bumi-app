import { limits } from "@app/contract";
import { Button, ButtonLink, ItemPicture, itemOf, SwitchRow, TextField, useMessage } from "@app/ui";
import { Link, useNavigate, useParams, useRouteContext, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api, ApiError } from "../api.ts";
import { Heading, Page } from "../page.tsx";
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
import { Trouble, useFieldError, useWork } from "../work.tsx";

export function AddVehicle() {
  const { what } = useParams({ from: "/inside/add/vehicle/$what" });
  // The route lets in only these names.
  return <Form key={what} what={what as VehicleName} />;
}

function Form({ what }: { what: VehicleName }) {
  const t = useTranslations("vehicle");
  const add = useTranslations("add");
  const app = useTranslations("app");
  const fields = useTranslations("fields");
  const required = fields("required");
  const { readWhole: read } = useAmounts();
  const say = useMessage();
  const router = useRouter();
  const navigate = useNavigate();
  const { session } = useRouteContext({ from: "/inside" });
  const place = useNewPlace();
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
      await navigate({
        to: "/things/$thingId",
        params: { thingId: thing.id },
        search: place.onlyMe ? { private: true } : {},
      });
      await router.invalidate();
      say({ text });
    });
  };

  return (
    <Page title={t(`asks.${what}`)}>
      <p className="mt-3 text-ink-quiet">{t("text")}</p>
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
            label={t("name")}
            help={t("nameHelp")}
            name="name"
            autoComplete="off"
            value={name}
            onValueChange={setName}
            error={tried && !name.trim() ? required : wrong("name")}
          />
          <section className="grid gap-2">
            <Heading>{t("remind")}</Heading>
            <ul className="list-none">
              {ruleNames.map((one) => {
                const isOn = chosen.includes(one);
                return (
                  <li key={one} className="border-t border-hairline first:border-t-0">
                    <SwitchRow
                      label={t(`rules.${one}`)}
                      detail={t(`details.${one}`)}
                      checked={isOn}
                      onChange={(on) =>
                        setChosen(ruleNames.filter((each) => (each === one ? on : chosen.includes(each))))
                      }
                    />
                    {isOn && (
                      <div className="pt-1 pb-5">
                        <RuleFields
                          name={one}
                          chosen={chosen}
                          rules={rules}
                          wrong={(part) => wrong(`schedules.${chosen.indexOf(one)}.rule.${part}`)}
                          onProvince={setProvince}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <p role="alert" className="font-semibold text-late empty:hidden">
              {tried && chosen.length === 0 && t("needsOne")}
            </p>
          </section>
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
        <div
          data-item={itemOf({ template: what, kind: "vehicle" })}
          className="hidden rounded-scene bg-tint-soft p-6 md:block"
        >
          <ItemPicture item={itemOf({ template: what, kind: "vehicle" })} size="large" />
        </div>
      </div>
    </Page>
  );
}
