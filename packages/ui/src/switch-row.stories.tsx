import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { SwitchRow } from "./switch-row.tsx";

const meta = {
  component: SwitchRow,
  args: { label: "Ingatkan lewat email", checked: true, onChange: () => {} },
  render: function Row(args) {
    const [checked, setChecked] = useState(args.checked);
    return <SwitchRow {...args} checked={checked} onChange={setChecked} />;
  },
} satisfies Meta<typeof SwitchRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const On: Story = {};
export const Off: Story = { args: { checked: false } };
export const LongText: Story = {
  args: {
    label: "Ingatkan semua orang di rumah kalau ada tagihan yang lewat tanggal",
    detail: "Dikirim jam delapan pagi, dan berhenti begitu ada yang membayar.",
  },
};
export const Disabled: Story = { args: { disabled: true } };
