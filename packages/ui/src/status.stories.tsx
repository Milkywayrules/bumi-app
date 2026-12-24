import type { Meta, StoryObj } from "@storybook/react-vite";
import { Status } from "./status.tsx";

const meta = { component: Status, args: { state: "late", children: "Telat 4 hari" } } satisfies Meta<
  typeof Status
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Late: Story = {};
export const Soon: Story = { args: { state: "soon", children: "4 hari lagi" } };
export const LongText: Story = {
  args: { state: "soon", children: "Garansi mesin cuci di rumah Ibu habis 12 hari lagi" },
};
export const Done: Story = { args: { state: "done", children: "Lunas" } };
