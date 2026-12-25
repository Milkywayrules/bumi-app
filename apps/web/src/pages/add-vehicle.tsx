import {
  type Day,
  doubtAbout,
  type Doubt,
  limits,
  provinceRules,
  type ScheduleRule,
  templateOn,
  vehicleTaxDates,
} from "@app/contract";
import { Button, ButtonLink, Choice, ItemPicture, itemOf, SwitchRow, TextField, useMessage } from "@app/ui";
import { Link, useNavigate, useParams, useRouteContext, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api, ApiError } from "../api.ts";
import { Heading, Page } from "../page.tsx";
import { NumberField, useAmounts } from "../parts/amount-field.tsx";
import type { VehicleName } from "../parts/choose-bill.tsx";
import { useNewPlace } from "../parts/new-place.tsx";
import { todayIn, useWords } from "../say.ts";
import { Trouble, useFieldError, useWork } from "../work.tsx";

const paid = ["vehicle-tax", "vehicle-plate", "vehicle-insurance"] as const;
const work = ["oil", "service"] as const;
type Work = (typeof work)[number];
type RuleName = (typeof paid)[number] | Work;
const names: readonly RuleName[] = ["vehicle-tax", "vehicle-plate", ...work, "vehicle-insurance"];
const isWork = (name: RuleName): name is Work => work.some((one) => one === name);

const otherProvince = "other";
type Province = "ID-JB" | "ID-KB" | typeof otherProvince;
const provinces: readonly Province[] = [
  ...provinceRules.map(({ province }) => province as Exclude<Province, typeof otherProvince>),
  otherProvince,
];

type Typed = { on: boolean; day: Day; km: string; everyN: string; everyKm: string };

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
  const words = useWords();
  const { readWhole: read, write } = useAmounts();
  const say = useMessage();
  const router = useRouter();
  const navigate = useNavigate();
  const { session } = useRouteContext({ from: "/inside" });
  const place = useNewPlace();
  const today = todayIn(session.places[0]);
  const templateOf = (name: RuleName) => templateOn(isWork(name) ? `${what}-${name}` : name, today)!;

  // The same ids again after a lost answer, so that one vehicle never becomes two.
  const [ids] = useState(() => ({
    thing: crypto.randomUUID(),
    reading: crypto.randomUUID(),
    rules: Object.fromEntries(names.map((name) => [name, crypto.randomUUID()])),
  }));
  const [name, setName] = useState(add(`names.${what}`));
  const [plate, setPlate] = useState("");
  const [km, setKm] = useState("");
  const [province, setProvince] = useState<Province>(otherProvince);
  const [typed, setTyped] = useState(() => {
    const empty = (one: RuleName): Typed => {
      const { everyN, everyKm } = templateOf(one);
      return { on: one === "vehicle-tax", day: "", km: "", everyN: write(everyN), everyKm: write(everyKm) };
    };
    return Object.fromEntries(names.map((one) => [one, empty(one)])) as Record<RuleName, Typed>;
  });
  const change = (one: RuleName, values: Partial<Typed>) =>
    setTyped((before) => ({ ...before, [one]: { ...before[one], ...values } }));
  const kmNow = read(km);
  const isTooFar = kmNow !== null && kmNow > limits.odometerKm;
  const [tried, setTried] = useState(false);
  const [doubted, setDoubted] = useState<string | null>(null);
  const { busy, problem, run } = useWork();
  const wrong = useFieldError(problem);

  const chosen = names.filter((one) => typed[one].on);
  const isMissing = (value: string) => tried && value.trim() === "";
  const knownProvince = province === otherProvince ? null : province;
  const tax = typed["vehicle-tax"].day ? vehicleTaxDates(typed["vehicle-tax"].day, knownProvince) : null;

  const ruleOf = (one: RuleName): ScheduleRule => {
    const { day, km: lastKm, everyN, everyKm } = typed[one];
    const template = templateOf(one);
    if (isWork(one)) {
      const anchorKm = read(lastKm);
      return {
        mode: "from_completion",
        anchorDate: day,
        everyN: read(everyN),
        everyUnit: "month",
        // Without a start there is nothing to count the kilometres from.
        ...(anchorKm === null ? { anchorKm: null, everyKm: null } : { anchorKm, everyKm: read(everyKm) }),
      };
    }
    const every = { everyN: template.everyN, everyUnit: template.everyUnit };
    if (template.mode === "from_document") return { mode: "from_document", anchorDate: day, ...every };
    const anchorDate = one === "vehicle-tax" ? tax!.dueOn : day;
    return { mode: "fixed", anchorDate, ...every, endsOn: null };
  };
  const doubtOf = (one: RuleName): Doubt | null => {
    const { day } = typed[one];
    return day ? doubtAbout({ mode: templateOf(one).mode, anchorDate: day }, today) : null;
  };
  const payFrom = (from: Day, dueOn: Day) => {
    const values = { day: words.day(from), from: words.day(from), due: words.day(dueOn) };
    const isEarlier = dueOn !== typed["vehicle-tax"].day;
    if (from <= today) return isEarlier ? t("payNowBefore", values) : t("payNow");
    return isEarlier ? t("payBefore", values) : t("payFrom", values);
  };
  // What somebody confirmed is confirmed for these days only.
  const days = chosen.map((one) => typed[one].day).join(" ");

  const isWhole = (one: RuleName) =>
    typed[one].day !== "" &&
    (!isWork(one) ||
      (read(typed[one].everyN) !== null &&
        (read(typed[one].km) === null || read(typed[one].everyKm) !== null)));

  const save = () => {
    setTried(true);
    if (name.trim() === "" || chosen.length === 0 || isTooFar || !chosen.every(isWhole)) return;
    if (chosen.some(doubtOf) && doubted !== days) return setDoubted(days);
    void run(async () => {
      let text = add("savedOnly", { name });
      const thing = await place.save(async (homeId) => {
        const saved = await api.addThing(homeId, {
          clientId: ids.thing,
          kind: "vehicle",
          template: what,
          name,
          details: { plate: plate.trim() || null, province: knownProvince },
          schedules: chosen.map((one) => ({
            clientId: ids.rules[one]!,
            template: templateOf(one).id,
            title: t(`rules.${one}`),
            rule: ruleOf(one),
            remindDays: [...templateOf(one).remindDays],
            thenWeekly: templateOf(one).thenWeekly,
          })),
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
            error={isMissing(name) ? required : wrong("name")}
          />
          <section className="grid gap-2">
            <Heading>{t("remind")}</Heading>
            <ul className="list-none">
              {names.map((one) => {
                const { on, day, km: lastKm, everyN, everyKm } = typed[one];
                const at = `schedules.${chosen.indexOf(one)}.rule`;
                const doubt = doubted === days ? doubtOf(one) : null;
                const dayField = {
                  name: `${one}-day`,
                  type: "date",
                  value: day,
                  onValueChange: (value: string) => change(one, { day: value }),
                  error: isMissing(day)
                    ? required
                    : doubt
                      ? add(`doubt.${doubt}`)
                      : wrong(`${at}.anchorDate`),
                };
                return (
                  <li key={one} className="border-t border-hairline first:border-t-0">
                    <SwitchRow
                      label={t(`rules.${one}`)}
                      detail={t(`details.${one}`)}
                      checked={on}
                      onChange={(checked) => change(one, { on: checked })}
                    />
                    {on && (
                      <div role="group" aria-label={t(`rules.${one}`)} className="grid gap-4 pt-1 pb-5">
                        {one === "vehicle-insurance" && <TextField label={t("premium")} {...dayField} />}
                        {(one === "vehicle-tax" || one === "vehicle-plate") && (
                          <TextField label={t(`until.${one}`)} help={t(`untilHelp.${one}`)} {...dayField} />
                        )}
                        {one === "vehicle-tax" && (
                          <div className="grid gap-2">
                            {/* The group below has the same name for a screen reader. */}
                            <span aria-hidden="true" className="font-semibold">
                              {t("province")}
                            </span>
                            <Choice
                              label={t("province")}
                              options={provinces.map((value) => ({ value, label: t(`provinces.${value}`) }))}
                              value={province}
                              onChange={setProvince}
                            />
                            {tax?.payFrom && (
                              <p className="text-ink-quiet">{payFrom(tax.payFrom, tax.dueOn)}</p>
                            )}
                          </div>
                        )}
                        {isWork(one) && (
                          <>
                            <TextField label={t(`last.${one}`)} max={today} {...dayField} />
                            <NumberField
                              label={t("lastKm")}
                              help={t("lastKmHelp")}
                              name={`${one}-km`}
                              value={lastKm}
                              onChange={(value) => change(one, { km: value })}
                              error={wrong(`${at}.anchorKm`)}
                            />
                            <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] items-end gap-4">
                              <NumberField
                                label={t("everyMonths")}
                                name={`${one}-months`}
                                value={everyN}
                                onChange={(value) => change(one, { everyN: value })}
                                error={isMissing(everyN) ? required : wrong(`${at}.everyN`)}
                              />
                              {read(lastKm) !== null && (
                                <NumberField
                                  label={t("everyKm")}
                                  name={`${one}-every-km`}
                                  value={everyKm}
                                  onChange={(value) => change(one, { everyKm: value })}
                                  error={isMissing(everyKm) ? required : wrong(`${at}.everyKm`)}
                                />
                              )}
                            </div>
                            <p className="text-ink-quiet">{t("everyHelp")}</p>
                          </>
                        )}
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
