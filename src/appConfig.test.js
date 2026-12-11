import { describe, expect, it } from "vitest";
import { readApiConfig } from "./appConfig.js";

describe("API configuration", () => {
  it("defaults production to unconfigured and development to localhost", () => {
    expect(readApiConfig({}, {}).baseUrl).toBe("");
    expect(readApiConfig({}, { DEV: true }).baseUrl).toBe("http://localhost:8000");
  });
  it("prefers runtime settings over build settings, including zero retries", () => {
    expect(readApiConfig({ API_BASE_URL: "https://api.example.com/", API_RETRY_ATTEMPTS: 0 }, { VITE_API_BASE_URL: "https://other.example.com", VITE_API_RETRY_ATTEMPTS: "2" })).toMatchObject({ baseUrl: "https://api.example.com", retryAttempts: 0 });
  });
  it("uses bounded defaults for invalid numeric configuration", () => {
    expect(readApiConfig({ API_TIMEOUT_MS: "", API_MAX_CONCURRENT_REQUESTS: -1, API_RETRY_ATTEMPTS: "Infinity", API_RETRY_DELAY_MS: "oops" }, {})).toMatchObject({ timeoutMs: 15000, maxConcurrentRequests: 1, retryAttempts: 1, retryDelayMs: 1200 });
  });
  it("only allows server errors in configured retry statuses", () => {
    expect(readApiConfig({ API_RETRY_ON_STATUSES: "401,429,503,504,bad" }, {}).retryOnStatuses).toEqual([503, 504]);
  });
});
