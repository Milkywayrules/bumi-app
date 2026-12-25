import { brand } from "@app/contract";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { headers } from "./headers.ts";

// The browser tests start a server of their own.
const server = process.env["API_URL"] ?? "http://127.0.0.1:3000";
const proxy = { "/api": server, "/mcp": server, "/.well-known": server };

const icon = (file: string, size: number, purpose: string) => ({
  src: `/icons/${file}.png`,
  sizes: `${size}x${size}`,
  type: "image/png",
  purpose,
});
/** What a phone needs to put the app on its Home Screen. An iPhone shows reminders only from there. */
const manifest = {
  id: "/",
  name: brand.name,
  short_name: brand.name,
  start_url: "/",
  scope: "/",
  display: "standalone",
  // The colors of --paper in packages/ui/src/tokens.css, for the moment before the first page.
  background_color: "#f3f5f9",
  theme_color: "#f3f5f9",
  icons: [icon("app-192", 192, "any"), icon("app-512", 512, "any"), icon("maskable-512", 512, "maskable")],
};
const installable = (): Plugin => ({
  name: "installable",
  apply: "build",
  // Caddy knows the type of .json, but not of .webmanifest.
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "manifest.json", source: JSON.stringify(manifest) });
  },
  transformIndexHtml: () => [
    { tag: "link", attrs: { rel: "manifest", href: "/manifest.json" } },
    { tag: "link", attrs: { rel: "icon", type: "image/png", href: "/icons/app-192.png" } },
    { tag: "link", attrs: { rel: "apple-touch-icon", href: "/icons/apple-180.png" } },
  ],
});

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    installable(),
    { name: "product-name", transformIndexHtml: (html) => html.replaceAll("%PRODUCT_NAME%", brand.name) },
  ],
  build: { assetsInlineLimit: 0 }, // the content security policy allows no data: files
  preview: { headers, proxy },
  server: { proxy },
});
