import { brand } from "@app/contract";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    { name: "product-name", transformIndexHtml: (html) => html.replaceAll("%PRODUCT_NAME%", brand.name) },
  ],
  build: { assetsInlineLimit: 0 }, // the content security policy allows no data: files
  server: { proxy: { "/api": "http://127.0.0.1:3000" } },
});
