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
export const LongText: StoryObj<typeof meta> = {
  args: {
    places: [
      { icon: "home", label: "Hari ini", link: <a href="#home" /> },
      { icon: "calendar", label: "Kalender", link: <a href="#calendar" aria-current="page" /> },
      { icon: "list", label: "Semua barang", link: <a href="#all" /> },
      { icon: "people", label: "Orang rumah", link: <a href="#household" /> },
    ],
    add: { label: "Tambah", onClick: () => {} },
  },
};
