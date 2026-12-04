import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The FastAPI backend runs on port 8000; proxying keeps the browser on one origin.
// API_TARGET points the dev server at another backend, for example a second one on port 8001.
export default defineConfig(({ mode }) => {
  const backend = loadEnv(mode, ".", "").API_TARGET ?? "http://localhost:8000";
  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: { "/api": backend, "/health": backend },
    },
    // `npm test` runs the page in a simulated browser; no backend is needed.
    test: { environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"] },
  };
});
