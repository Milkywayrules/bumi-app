import type { Meta, StoryObj } from "@storybook/react-vite";
import { BillRow } from "./bill-row.tsx";
import { Button } from "./button.tsx";

const pay = <Button wide>Tandai lunas</Button>;
const link = <a href="#bill" />;

const meta = {
  component: BillRow,
  args: { item: "water", name: "Air", detail: "Tagihan bulanan", link },
  render: (args) => (
    <ul className="grid max-w-lg gap-2">
      <BillRow {...args} />
    </ul>
  ),
} satisfies Meta<typeof BillRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Late: Story = {
  args: { detail: "telat 3 hari", state: "late", amount: "Rp\u00a0128.500", action: pay },
};
export const Later: Story = { args: { item: "router", name: "Internet", amount: "Rp\u00a0385.000" } };
export const Millions: Story = {
  args: { item: "receipt", name: "Sewa rumah", detail: "7 hari lagi", amount: "Rp\u00a012.500.000" },
};
export const WithoutAmount: Story = {
  args: { item: "scooter", name: "Motor Bagas", detail: "Ganti oli 290 km lagi" },
};
export const OnlyMe: Story = {
  args: { item: "receipt", name: "Cicilan", onlyMe: "Hanya kamu yang lihat", amount: "Rp\u00a0750.000" },
};
export const LongText: Story = {
  args: {
    name: "Tagihan air rumah orang tua di Yogyakarta",
    detail: "Tagihan bulanan, dibayar bergantian dengan adik",
    amount: "Rp\u00a098.765.432",
    action: pay,
  },
};
