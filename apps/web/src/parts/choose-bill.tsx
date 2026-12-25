import { type Day, type TemplateId, templateOn } from "@app/contract";
import { ButtonLink, itemOf, SoftCard } from "@app/ui";
import { Link } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";
import { useTranslations } from "use-intl";
import { Heading } from "../page.tsx";

// Nearly every home has the first ones, so they get a picture.
const common = ["electricity", "water", "internet", "ipl"] as const;
const more = [
  "bpjs-kesehatan",
  "piped-gas",
  "school-fees",
  "helper-pay",
  "holiday-allowance",
  "property-tax",
  "rent",
  "insurance",
  "driving-licence",
  "other",
] as const;
/** What asks for a day and an amount, and no more. */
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

/** Nobody knows when these run out, so they count from one purchase to the next. */
const purchases = ["electricity-token", "gas-cylinder"] as const;
const pictured = ["air-conditioner", "fridge"] as const;
const appliances = [
  "washing-machine",
  "water-filter",
  "water-heater",
  "water-tank",
  "water-pump",
  "gas-hose",
  "septic-tank",
  "other-appliance",
] as const;
export const homeThings = [...purchases, ...pictured, ...appliances] as const;
export type HomeThing = (typeof homeThings)[number];
export const isPurchase = (what: HomeThing): what is (typeof purchases)[number] =>
  purchases.some((one) => one === what);

const linkHome = (what: HomeThing) => <Link to="/add/home/$what" params={{ what }} />;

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
        {pictured.map((name) => (
          <SoftCard
            key={name}
            item={itemOf({ template: name, kind: "appliance" })}
            name={t(`names.${name}`)}
            link={linkHome(name)}
          />
        ))}
      </ul>
      <More title={t("more")}>
        {purchases.map((name) => (
          <Name key={name} link={linkHome(name)}>
            {t(`names.${name}`)}
          </Name>
        ))}
        {more.map((name) => (
          <Name key={name} link={link(name)}>
            {t(`names.${name}`)}
          </Name>
        ))}
      </More>
      <More title={t("moreAppliances")}>
        {appliances.map((name) => (
          <Name key={name} link={linkHome(name)}>
            {t(`names.${name}`)}
          </Name>
        ))}
      </More>
    </>
  );
}

const More = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-8 grid gap-3">
    <Heading>{title}</Heading>
    <ul className="flex list-none flex-wrap gap-2">{children}</ul>
  </section>
);

const Name = ({ link, children }: { link: ReactElement; children: ReactNode }) => (
  <li>
    <ButtonLink look="quiet" link={link}>
      {children}
    </ButtonLink>
  </li>
);
