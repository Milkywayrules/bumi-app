import type { LogoColor } from "@app/contract";

/** Its own colors, the same in light and dark. Flat roofs keep 3 to 1 on the background, see browser/logo.spec.ts. */
export const logoColors = {
  forest: { top: "#008773", bottom: "#00574d", roof: "#ffd34d", picture: "yellow" },
  sky: { top: "#0b6fe0", bottom: "#0a3fa8", roof: "#ffd34d", picture: "yellow" },
  hibiscus: { top: "#d81b60", bottom: "#93103f", roof: "#ffd9e4", picture: "pink" },
  grape: { top: "#6a35d9", bottom: "#3b1596", roof: "#ffb3d9", picture: "pink" },
  night: { top: "#232a66", bottom: "#0c1033", roof: "#8fb4ff", picture: "blue" },
  terracotta: { top: "#b8451f", bottom: "#7a2a10", roof: "#ffe0b0", picture: "sand" },
} as const satisfies Record<LogoColor, Record<string, string>>;
