import type { Thing } from "@app/contract";
import { TextField } from "@app/ui";
import { useTranslations } from "use-intl";
import { useWords } from "../say.ts";

/** What helps when somebody calls a mechanic. As it is typed, so empty and not null. */
export type Details = { brand: string; room: string; boughtOn: string };
export const noDetails: Details = { brand: "", room: "", boughtOn: "" };

export const detailsOf = ({ brand, room, boughtOn }: Details) => ({
  brand: brand.trim() || null,
  room: room.trim() || null,
  boughtOn: boughtOn || null,
});
export const typedOf = ({ brand, room, boughtOn }: Thing["details"]): Details => ({
  brand: brand ?? "",
  room: room ?? "",
  boughtOn: boughtOn ?? "",
});

type Props = {
  value: Details;
  onChange: (value: Details) => void;
  wrong: (path: string) => string | undefined;
};

export function DetailFields({ value, onChange, wrong }: Props) {
  const t = useTranslations("appliance");
  return (
    <>
      <TextField
        label={t("brand")}
        name="brand"
        autoComplete="off"
        value={value.brand}
        onValueChange={(brand) => onChange({ ...value, brand })}
        error={wrong("details.brand")}
      />
      <TextField
        label={t("room")}
        name="room"
        autoComplete="off"
        value={value.room}
        onValueChange={(room) => onChange({ ...value, room })}
        error={wrong("details.room")}
      />
      <TextField
        label={t("boughtOn")}
        name="bought-on"
        type="date"
        value={value.boughtOn}
        onValueChange={(boughtOn) => onChange({ ...value, boughtOn })}
        error={wrong("details.boughtOn")}
      />
    </>
  );
}

/** Such as "Daikin 1/2 PK, Kamar depan, dibeli 3 Mei 2025", or nothing. */
export function DetailLine({ details }: Pick<Thing, "details">) {
  const t = useTranslations("appliance");
  const words = useWords();
  const { plate, brand, room, boughtOn } = details;
  const known = [plate, brand, room, boughtOn && t("bought", { day: words.shortDay(boughtOn) })].filter(
    Boolean,
  );
  return known.length > 0 && <p className="wrap-anywhere text-ink-quiet">{known.join(", ")}</p>;
}
