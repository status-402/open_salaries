import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

function basePath(env) {
  const value = env.VITE_BASE_PATH || "/";
  return value.endsWith("/") ? value : `${value}/`;
}

export default defineConfig(({ mode }) => ({
  base: basePath(loadEnv(mode, process.cwd(), "VITE_")),
  plugins: [react()],
}));
