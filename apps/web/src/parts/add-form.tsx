import type { Thing } from "@app/contract";
import { Button, ButtonLink, ItemPicture, itemOf, SwitchRow, useMessage } from "@app/ui";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import type { ApiError } from "../api.ts";
import { Heading } from "../page.tsx";
import { Trouble } from "../work.tsx";
import type { useNewPlace } from "./new-place.tsx";

type Place = ReturnType<typeof useNewPlace>;
type Props = {
  /** What it is for the picture beside the form. */
  of: Pick<Thing, "template" | "kind">;
  place: Place;
  busy: boolean;
  problem: ApiError | null;
  onSave: () => void;
  children: ReactNode;
};

/** The form of every page that adds something: the fields, where it goes, the buttons, and its picture. */
export function AddForm({ of, place, busy, problem, onSave, children }: Props) {
  const t = useTranslations("add");
  const app = useTranslations("app");
  const item = itemOf(of);
  return (
    <div className="mt-6 grid items-start gap-6 md:grid-cols-[1fr_16rem]">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
        className="grid max-w-lg gap-6"
      >
        {children}
        {place.question(busy)}
        <Trouble problem={problem} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy || place.isGone}>
            {t("save")}
          </Button>
          <ButtonLink look="quiet" link={<Link to="/add" />}>
            {app("back")}
          </ButtonLink>
        </div>
      </form>
      <div data-item={item} className="hidden rounded-scene bg-tint-soft p-6 md:block">
        <ItemPicture item={item} size="large" />
      </div>
    </div>
  );
}

type SwitchesProps<Name extends string> = {
  names: readonly Name[];
  chosen: readonly Name[];
  onChange: (chosen: readonly Name[]) => void;
  labelOf: (name: Name) => string;
  detailOf: (name: Name) => string;
  /** Whether somebody already tried to save, so that a missing choice is said. */
  tried: boolean;
  /** What is asked about one that is on. */
  children: (name: Name) => ReactNode;
};

/** What a vehicle or an appliance can remind of. At least one has to be on. */
export function RuleSwitches<Name extends string>(props: SwitchesProps<Name>) {
  const { names, chosen, onChange, labelOf, detailOf, tried, children } = props;
  const t = useTranslations("vehicle");
  return (
    <section className="grid gap-2">
      <Heading>{t("remind")}</Heading>
      <ul className="list-none">
        {names.map((one) => {
          const isOn = chosen.includes(one);
          return (
            <li key={one} className="border-t border-hairline first:border-t-0">
              <SwitchRow
                label={labelOf(one)}
                detail={detailOf(one)}
                checked={isOn}
                onChange={(on) =>
                  onChange(names.filter((each) => (each === one ? on : chosen.includes(each))))
                }
              />
              {isOn && <div className="pt-1 pb-5">{children(one)}</div>}
            </li>
          );
        })}
      </ul>
      <p role="alert" className="font-semibold text-late empty:hidden">
        {tried && chosen.length === 0 && t("needsOne")}
      </p>
    </section>
  );
}

/** Shows what was just added, and says so. */
export function useAdded(place: Place) {
  const say = useMessage();
  const router = useRouter();
  const navigate = useNavigate();
  return async (thingId: string, text: string) => {
    await navigate({
      to: "/things/$thingId",
      params: { thingId },
      search: place.onlyMe ? { private: true } : {},
    });
    await router.invalidate();
    say({ text });
  };
}
