import type { Meta, StoryObj } from "@storybook/react-vite";
import { ItemPicture, PicturePackProvider } from "./item-picture.tsx";
import { itemNames } from "./items.ts";

const meta = {
  component: ItemPicture,
  args: { item: "water" },
  render: () => (
    <ul className="grid grid-cols-[repeat(auto-fill,7rem)] gap-3">
      {itemNames.map((item) => (
        <li key={item} data-item={item} className="rounded-card bg-tint p-2 text-center text-on-tint">
          <ItemPicture item={item} />
          {item}
        </li>
      ))}
    </ul>
  ),
} satisfies Meta<typeof ItemPicture>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ThreeD: Story = {};
export const Sticker: Story = {
  decorators: [
    (Story) => (
      <PicturePackProvider pack="sticker">
        <Story />
      </PicturePackProvider>
    ),
  ],
};
