import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

export default defineConfig({
  root: "frontend",
  plugins: [react(), tailwind()],
  server: { port: 3000, strictPort: true, proxy: { "/api": "http://localhost:3100" } },
});
