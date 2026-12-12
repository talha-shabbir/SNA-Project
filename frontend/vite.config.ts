// Vite: the dev server and build tool for the dashboard.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // The dashboard runs on :5173 and the API on :4000. Browsers block a page
    // from calling a different port unless the API allows it (CORS). Instead,
    // the dev server forwards every /api request to the backend, so the
    // browser thinks it's all one site. In production, Caddy does the same job.
    proxy: {
      "/api": "http://localhost:4000",
    },
  },
});
