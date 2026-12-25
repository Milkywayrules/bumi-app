import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./button.tsx";
import { Scene } from "./scene.tsx";

const meta = {
  component: Scene,
  args: {
    item: "water",
    title: <h1>Air telat 4 hari</h1>,
    detail: "Tagihan bulanan, Rp\u00a0128.500",
    actions: (
      <>
        <Button look="scene" icon="check">
          Sudah dibayar
        </Button>
        <Button look="scene-quiet">Lihat detail</Button>
      </>
    ),
  },
} satisfies Meta<typeof Scene>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Late: Story = {};
export const Service: Story = {
  args: { item: "scooter", title: <h1>Motor Bagas perlu ganti oli</h1>, detail: "Tinggal 290 km lagi" },
};
export const ThreeWays: Story = {
  args: {
    more: { label: "Lihat detail", link: <a href="#bill" /> },
    actions: (
      <>
        <Button look="scene">Tandai lunas</Button>
        <Button look="scene-quiet">Saya urus</Button>
      </>
    ),
  },
};
export const LongText: Story = {
  args: { title: <h1>Tagihan air rumah orang tua di Yogyakarta telat 4 hari</h1> },
};
