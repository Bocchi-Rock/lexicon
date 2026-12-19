import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Send any request starting with /api to the Python server
  server: { proxy: { "/api": "http://127.0.0.1:5000" } },
});
