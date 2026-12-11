import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

function basePath(env) {
  const value = env.VITE_BASE_PATH || "/";
  return value.endsWith("/") ? value : `${value}/`;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const origins = [env.VITE_API_BASE_URL, ...(env.VITE_API_ALLOWED_ORIGINS ?? "").split(",")]
    .filter((value) => value && !value.startsWith("/"))
    .map((value) => {
      const url = new URL(value);
      if (!["https:", "http:"].includes(url.protocol)) throw new Error("Invalid API origin for CSP");
      return url.origin;
    });
  const policy = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self' ${[...new Set(origins)].join(" ")}; object-src 'none'; base-uri 'self'; form-action 'none'`;
  return {
    base: basePath(env),
    plugins: [react(), {
      name: "static-security-policy",
      apply: "build",
      transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" }],
    }],
  };
});
