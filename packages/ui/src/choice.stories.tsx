import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Choice } from "./choice.tsx";

const meta = { component: Choice } satisfies Meta<typeof Choice>;
export default meta;

const often = [
  { value: "month", label: "Tiap bulan" },
  { value: "year", label: "Tiap tahun" },
  { value: "once", label: "Sekali saja" },
] as const;

export const HowOften: StoryObj = {
  render: function HowOften() {
    const [value, setValue] = useState<(typeof often)[number]["value"]>("month");
    return <Choice label="Seberapa sering" options={often} value={value} onChange={setValue} />;
  },
};
