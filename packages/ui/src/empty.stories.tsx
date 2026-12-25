import type { Meta, StoryObj } from "@storybook/react-vite";
import { ButtonLink } from "./button.tsx";
import { Empty } from "./empty.tsx";

const meta = {
  component: Empty,
  args: { face: "asleep", children: "Belum ada. Pengingat pertama nanti muncul di sini." },
} satisfies Meta<typeof Empty>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NothingYet: Story = {};
export const WithNextStep: Story = {
  args: {
    face: "calm",
    children: "Link-nya mungkin salah atau sudah tidak berlaku.",
    action: <ButtonLink link={<a href="#home" />}>Ke halaman awal</ButtonLink>,
  },
};
export const LongText: Story = {
  args: {
    children:
      "Kosong. Semua yang dihapus dari rumah ini, juga tagihan, jadwal, dan buktinya, akan ada di sini selama 30 hari.",
    action: <ButtonLink link={<a href="#home" />}>Kembali ke halaman rumah dan pengaturan</ButtonLink>,
  },
};
