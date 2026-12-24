import type { Meta, StoryObj } from "@storybook/react-vite";
import { MoneyPanel } from "./money-panel.tsx";

const meta = {
  component: MoneyPanel,
  args: {
    title: "Perlu disiapkan bulan ini",
    total: "Rp\u00a01.863.500",
    parts: [
      { key: "electricity", name: "Listrik", share: 650_000, item: "electricity" },
      { key: "ipl", name: "IPL", share: 450_000, item: "gatehouse" },
      { key: "internet", name: "Internet", share: 385_000, item: "router" },
      { key: "ac", name: "Servis AC", share: 150_000, item: "air-conditioner" },
      { key: "water", name: "Air", share: 128_500, item: "water" },
      { key: "rest", name: "2 lainnya", share: 100_000 },
    ],
  },
} satisfies Meta<typeof MoneyPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Month: Story = {};
export const LongText: Story = {
  args: {
    total: "Rp\u00a0198.765.432",
    parts: [
      { key: "a", name: "Pajak mobil keluarga lima tahunan", share: 90, item: "car" },
      { key: "b", name: "Air", share: 1, item: "water" },
    ],
  },
};
