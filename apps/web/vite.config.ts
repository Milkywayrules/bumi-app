import { brand } from "@app/contract";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { headers } from "./headers.ts";

// The browser tests start a server of their own.
const server = process.env["API_URL"] ?? "http://127.0.0.1:3000";
const proxy = { "/api": server, "/mcp": server, "/.well-known": server };

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    { name: "product-name", transformIndexHtml: (html) => html.replaceAll("%PRODUCT_NAME%", brand.name) },
  ],
  build: { assetsInlineLimit: 0 }, // the content security policy allows no data: files
  preview: { headers, proxy },
  server: { proxy },
});
