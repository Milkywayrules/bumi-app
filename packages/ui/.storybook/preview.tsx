import type { Preview } from "@storybook/react-vite";
import { type PicturePack, PicturePackProvider } from "../src/item-picture.tsx";
import "../src/styles.css";

// browser/stories.spec.ts checks every story with axe. The addon shows the same while you work.
export default {
  globalTypes: {
    theme: {
      description: "Theme",
      toolbar: { title: "Theme", icon: "mirror", items: ["system", "light", "dark"], dynamicTitle: true },
    },
    pictures: {
      description: "Pictures",
      toolbar: { title: "Pictures", icon: "photo", items: ["3d", "sticker"], dynamicTitle: true },
    },
  },
  initialGlobals: { theme: "system", pictures: "3d" },
  decorators: [
    (Story, { globals }) => {
      const { theme, pictures } = globals as { theme: string; pictures: PicturePack };
      document.documentElement.style.colorScheme = theme === "system" ? "" : theme;
      return (
        <PicturePackProvider pack={pictures}>
          <Story />
        </PicturePackProvider>
      );
    },
  ],
} satisfies Preview;
