import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./button.tsx";

const meta = { component: Button, args: { children: "Simpan" } } satisfies Meta<typeof Button>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Main: Story = {};
export const Quiet: Story = { args: { look: "quiet", children: "Batal" } };
export const Disabled: Story = { args: { disabled: true } };
export const LongText: Story = { args: { children: "Tandai semua tagihan bulan ini sudah dibayar" } };
