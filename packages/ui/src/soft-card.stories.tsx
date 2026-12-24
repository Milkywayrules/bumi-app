import type { Meta, StoryObj } from "@storybook/react-vite";
import { itemNames } from "./item-picture.tsx";
import { SoftCard } from "./soft-card.tsx";

const link = <a href="#bill" />;
const names = {
  water: "Air",
  electricity: "Listrik",
  gatehouse: "IPL",
  router: "Internet",
  receipt: "Tagihan lain",
  scooter: "Motor Bagas",
  "scooter-orange": "Motor Sari",
  car: "Mobil",
  "air-conditioner": "AC kamar",
  fridge: "Kulkas",
  "washing-machine": "Mesin cuci",
};

const meta = {
  component: SoftCard,
  args: { item: "fridge", name: "Kulkas", detail: "14 Maret", link },
  render: (args) => (
    <ul className="grid max-w-48">
      <SoftCard {...args} />
    </ul>
  ),
} satisfies Meta<typeof SoftCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const OneThing: Story = {};
export const LongText: Story = { args: { name: "Kulkas dua pintu di dapur belakang" } };
export const EveryThing: Story = {
  render: () => (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">
      {itemNames.map((item) => (
        <SoftCard key={item} item={item} name={names[item]} link={link} />
      ))}
    </ul>
  ),
};
