import type { Meta, StoryObj } from "@storybook/react-vite";
import { PictureCard } from "./picture-card.tsx";

const meta = {
  component: PictureCard,
  args: { item: "electricity", title: "Listrik", detail: "Rabu, 20 Januari", onDrawn: () => undefined },
} satisfies Meta<typeof PictureCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Short: Story = {};
export const LongText: Story = {
  args: {
    item: "receipt",
    title: "Pajak bumi dan bangunan rumah orang tua di Yogyakarta yang di belakang pasar",
    detail: "Rabu, 30 September 2028",
  },
};
