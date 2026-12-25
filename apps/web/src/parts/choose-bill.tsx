import type { Day } from "@app/contract";
import { ButtonLink, itemOf, SoftCard } from "@app/ui";
import { Link } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";
import { useTranslations } from "use-intl";
import { Heading } from "../page.tsx";
import {
  appliances,
  type BillName,
  common,
  type HomeThing,
  more,
  pictured,
  purchases,
  vehicles,
} from "./names.ts";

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
