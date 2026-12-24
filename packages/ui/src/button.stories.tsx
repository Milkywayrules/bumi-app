import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, ButtonLink } from "./button.tsx";

const meta = { component: Button, args: { children: "Simpan" } } satisfies Meta<typeof Button>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Main: Story = {};
export const Quiet: Story = { args: { look: "quiet", children: "Batal" } };
export const WithIcon: Story = { args: { icon: "check", children: "Sudah dibayar" } };
export const Wide: Story = { args: { wide: true, icon: "check", children: "Sudah dibayar" } };
export const Disabled: Story = { args: { disabled: true } };
export const LongText: Story = { args: { children: "Tandai semua tagihan bulan ini sudah dibayar" } };
export const GoesToAPage: Story = {
  render: () => <ButtonLink link={<a href="#detail" />}>Lihat detail</ButtonLink>,
};
