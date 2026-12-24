import type { Meta, StoryObj } from "@storybook/react-vite";
import { TextField } from "./field.tsx";

const meta = {
  component: TextField,
  args: { label: "Nama tagihan", name: "name", defaultValue: "Air" },
} satisfies Meta<typeof TextField>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Plain: Story = {};
export const WithHelp: Story = {
  args: {
    label: "Jumlah",
    inputMode: "numeric",
    defaultValue: "128.500",
    help: "Boleh dikosongkan kalau jumlahnya beda tiap bulan.",
  },
};
export const Refused: Story = {
  args: {
    defaultValue: "",
    help: "Yang gampang dikenali orang serumah.",
    error: "Isi dulu namanya, misalnya “Listrik rumah orang tua”.",
  },
};
export const Disabled: Story = { args: { disabled: true } };
export const LongLabel: Story = {
  args: { label: "Nomor pelanggan yang tertulis di pojok kanan atas lembar tagihan bulan lalu" },
};
