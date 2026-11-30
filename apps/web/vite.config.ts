import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const api = process.env.API_ORIGIN ?? "http://localhost:3000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: api, changeOrigin: false },
      "/healthz": { target: api },
      "/socket.io": { target: api, ws: true },
    },
  },
  build: {
    outDir: "dist",
    assetsInlineLimit: 0,
    sourcemap: false,
  },
});
