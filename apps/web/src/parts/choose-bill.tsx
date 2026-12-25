import { type Day, type TemplateId, templateOn } from "@app/contract";
import { ButtonLink, itemOf, SoftCard } from "@app/ui";
import { Link } from "@tanstack/react-router";
import { useTranslations } from "use-intl";

// Nearly every home has the first ones, so they get a picture.
const common = ["electricity", "water", "internet", "ipl"] as const;
const more = [
  "bpjs-kesehatan",
  "piped-gas",
  "school-fees",
  "helper-pay",
  "property-tax",
  "rent",
  "insurance",
  "driving-licence",
  "other",
] as const;
/** What somebody can add now. The other templates follow with the pages that they need. */
export const billNames = [...common, ...more] as const;
export type BillName = (typeof billNames)[number];

/** Companies whose rule we know. The last answer is always "another one", and it is chosen first. */
export const variants = {
  water: ["water-bandung", "water-aetra-tangerang", "water"],
  internet: ["internet-indihome-10", "internet-indihome-20", "internet"],
} as const satisfies Partial<Record<BillName, readonly TemplateId[]>>;
export type Variant = (typeof variants)[keyof typeof variants][number];

export const templateOf = (name: Exclude<BillName, "other"> | Variant, day: Day) => templateOn(name, day)!;

/** They ask for more than a date, so each has a longer form. */
export const vehicles = ["motorcycle", "car"] as const;
export type VehicleName = (typeof vehicles)[number];

export function ChooseBill({ on }: { on?: Day | undefined }) {
  const t = useTranslations("add");
  const link = (what: BillName) => <Link to="/add/$what" params={{ what }} search={on ? { on } : {}} />;
  return (
    <>
      <ul className="mt-6 grid list-none grid-cols-2 gap-3 md:grid-cols-4">
        {common.map((name) => (
          <SoftCard
            key={name}
            item={itemOf({ template: name, kind: "utility" })}
            name={t(`names.${name}`)}
            link={link(name)}
          />
        ))}
        {vehicles.map((name) => (
          <SoftCard
            key={name}
            item={itemOf({ template: name, kind: "vehicle" })}
            name={t(`names.${name}`)}
            link={<Link to="/add/vehicle/$what" params={{ what: name }} />}
          />
        ))}
      </ul>
      <ul aria-label={t("more")} className="mt-4 flex list-none flex-wrap gap-2">
        {more.map((name) => (
          <li key={name}>
            <ButtonLink look="quiet" link={link(name)}>
              {t(`names.${name}`)}
            </ButtonLink>
          </li>
        ))}
      </ul>
    </>
  );
}
