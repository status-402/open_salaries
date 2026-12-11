export function readApiConfig(runtime = globalThis.window?.__APP_CONFIG__ ?? {}, env = import.meta.env ?? {}) {
  const value = (name, fallback) => runtime[name] ?? env[`VITE_${name}`] ?? fallback;
  const number = (name, fallback, min, max) => {
    const raw = value(name, fallback);
    const parsed = Number(raw);
    return String(raw).trim() !== "" && Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
  };
  const statuses = value("API_RETRY_ON_STATUSES", "502,503,504");
  return {
    baseUrl: String(value("API_BASE_URL", env.DEV ? "http://localhost:8000" : "")).trim().replace(/\/+$/, ""),
    timeoutMs: Math.floor(number("API_TIMEOUT_MS", 15000, 1, 300000)),
    queueTimeoutMs: Math.floor(number("API_QUEUE_TIMEOUT_MS", 60000, 1, 600000)),
    retryAttempts: Math.floor(number("API_RETRY_ATTEMPTS", 1, 0, 5)),
    retryDelayMs: Math.floor(number("API_RETRY_DELAY_MS", 1200, 0, 60000)),
    retryBackoffFactor: number("API_RETRY_BACKOFF_FACTOR", 2, 1, 4),
    retryOnStatuses: (Array.isArray(statuses) ? statuses : String(statuses).split(","))
      .map(Number).filter((status) => Number.isInteger(status) && status >= 500 && status <= 599),
    maxConcurrentRequests: Math.floor(number("API_MAX_CONCURRENT_REQUESTS", 1, 1, 10)),
    requestSpacingMs: Math.floor(number("API_REQUEST_SPACING_MS", 150, 0, 60000)),
  };
}

export const apiConfig = readApiConfig();
