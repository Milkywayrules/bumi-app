import { type Day, templateOn } from "@app/contract";
import { itemOf, SoftCard } from "@app/ui";
import { Link } from "@tanstack/react-router";
import { useTranslations } from "use-intl";

/** What somebody can add now. The other templates follow with the pages that they need. */
export const billNames = ["electricity", "water", "internet", "ipl", "other"] as const;
export type BillName = (typeof billNames)[number];

export const templateOf = (name: BillName, day: Day) =>
  name === "other" ? undefined : templateOn(name, day);

export function ChooseBill({ on }: { on?: Day | undefined }) {
  const t = useTranslations("add.names");
  return (
    <ul className="mt-6 grid list-none grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
      {billNames.map((name) => (
        <SoftCard
          key={name}
          item={itemOf({ template: name === "other" ? null : name, kind: "utility" })}
          name={t(name)}
          link={<Link to="/add/$what" params={{ what: name }} search={on ? { on } : {}} />}
        />
      ))}
    </ul>
  );
}
