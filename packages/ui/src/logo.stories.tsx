import type { Meta, StoryObj } from "@storybook/react-vite";
import { Logo, logoColorNames, logoExtraNames, logoFaceNames, logoRoofNames, officialLogo } from "./logo.tsx";

const meta = {
  component: Logo,
  args: { look: officialLogo, label: "Logo", className: "size-24" },
} satisfies Meta<typeof Logo>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Official: Story = {};
export const Colors: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      {(["flat", "3d"] as const).flatMap((style) =>
        logoColorNames.map((color) => (
          <Logo key={style + color} look={{ ...officialLogo, color, style }} className="size-24" />
        )),
      )}
    </div>
  ),
};
export const Faces: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      {logoFaceNames.map((face) => (
        <Logo key={face} look={{ ...officialLogo, face }} className="size-24" />
      ))}
    </div>
  ),
};
export const Roofs: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      {logoRoofNames.map((roof) => (
        <Logo key={roof} look={{ ...officialLogo, roof }} className="size-24" />
      ))}
    </div>
  ),
};
export const Events: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      {logoExtraNames.map((extra) => (
        <Logo key={extra} extra={extra} className="size-24" />
      ))}
    </div>
  ),
};
