import type { Meta, StoryObj } from "@storybook/react-vite";
import { MainMenu } from "./main-menu.tsx";

const meta = {
  component: MainMenu,
  args: {
    label: "Menu utama",
    places: [
      { icon: "home", label: "Beranda", link: <a href="#home" aria-current="page" /> },
      { icon: "calendar", label: "Kalender", link: <a href="#calendar" /> },
      { icon: "list", label: "Semua", link: <a href="#all" /> },
      { icon: "people", label: "Rumah", link: <a href="#household" /> },
    ],
    add: { label: "Catat", onClick: () => {} },
  },
} satisfies Meta<typeof MainMenu>;
export default meta;

export const OnTheFirstPage: StoryObj<typeof meta> = {};
