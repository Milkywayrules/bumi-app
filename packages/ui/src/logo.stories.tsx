import { logoColorNames, logoExtraNames, logoFaceNames, logoRoofNames, officialLogo } from "@app/contract";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Logo } from "./logo.tsx";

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
/** The largest faces and all the extras under every roof, because each of them has to fit. */
export const Mixed: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      {(["love", "cool"] as const).flatMap((face) =>
        logoRoofNames.map((roof, index) => (
          <Logo
            key={face + roof}
            look={{ ...officialLogo, face, roof }}
            extra={logoExtraNames[(index + (face === "cool" ? 3 : 0)) % logoExtraNames.length]}
            className="size-24"
          />
        )),
      )}
      {logoExtraNames.map((extra) => (
        <Logo key={extra} look={{ ...officialLogo, style: "3d" }} extra={extra} className="size-24" />
      ))}
    </div>
  ),
};
