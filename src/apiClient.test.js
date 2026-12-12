import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "./apiClient.js";

const response = (data = { ok: true }, status = 200) => new Response(JSON.stringify(data), { status });
const client = (config = {}) => createApiClient({ baseUrl: "https://api.example.com", requestSpacingMs: 0, retryAttempts: 0, ...config });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("API transport", () => {
  it("does not contact localhost when a production API is not configured", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(client({ baseUrl: "" })("/config")).rejects.toMatchObject({ code: "API_NOT_CONFIGURED" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects mixed content before sending a request", async () => {
    vi.stubGlobal("location", { protocol: "https:" });
    await expect(client({ baseUrl: "http://api.example.com" })("/config")).rejects.toMatchObject({ code: "API_INVALID_URL" });
  });

  it("sends cookies but avoids unnecessary preflights on GET", async () => {
    const fetch = vi.fn().mockResolvedValue(response(null));
    vi.stubGlobal("fetch", fetch);
    expect(await client()("/me/salary")).toBeNull();
    expect(fetch).toHaveBeenCalledWith("https://api.example.com/me/salary", expect.objectContaining({ credentials: "include", headers: { Accept: "application/json" } }));
  });

  it("aborts a slow body and releases the slot for the next request", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockImplementationOnce((url, { signal }) => Promise.resolve({
      ok: true, status: 200,
      text: () => new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
    })).mockResolvedValue(response()));
    const request = client({ timeoutMs: 100 });
    const timedOut = expect(request("/slow")).rejects.toMatchObject({ code: "API_TIMEOUT" });
    const next = request("/next");
    await vi.advanceTimersByTimeAsync(100);
    await timedOut;
    expect(await next).toEqual({ ok: true });
  });

  it("retries reads with exponential backoff and stops at the configured limit", async () => {
    vi.useFakeTimers();
    const times = [];
    const fetch = vi.fn(() => { times.push(Date.now()); return Promise.resolve(response({}, 503)); });
    vi.stubGlobal("fetch", fetch);
    const result = expect(client({ retryAttempts: 2, retryDelayMs: 100, retryBackoffFactor: 2 })("/config")).rejects.toMatchObject({ status: 503, isApiUnavailable: true });
    await vi.runAllTimersAsync();
    await result;
    expect(times.map((time) => time - times[0])).toEqual([0, 100, 300]);
  });

  it.each(["POST", "PUT"])("never automatically repeats a %s after a lost response", async (method) => {
    const fetch = vi.fn().mockRejectedValue(new TypeError("network"));
    vi.stubGlobal("fetch", fetch);
    await expect(client({ retryAttempts: 3 })("/mutation", { method, body: "{}" })).rejects.toMatchObject({ code: "API_NETWORK_ERROR" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403, 422, 429])("does not retry HTTP %s", async (status) => {
    const fetch = vi.fn(() => Promise.resolve(response({ detail: "Error" }, status)));
    vi.stubGlobal("fetch", fetch);
    await expect(client({ retryAttempts: 3 })("/config")).rejects.toMatchObject({ status });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("serializes requests in FIFO order", async () => {
    const first = deferred();
    const fetch = vi.fn().mockReturnValueOnce(first.promise).mockImplementation(() => Promise.resolve(response()));
    vi.stubGlobal("fetch", fetch);
    const request = client();
    const requests = [request("/first"), request("/second"), request("/third")];
    await Promise.resolve();
    expect(fetch).toHaveBeenCalledTimes(1);
    first.resolve(response());
    await Promise.all(requests);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["https://api.example.com/first", "https://api.example.com/second", "https://api.example.com/third"]);
  });

  it("spaces simultaneous starts and respects the concurrency limit", async () => {
    vi.useFakeTimers();
    const releases = [];
    const times = [];
    let active = 0;
    let maxActive = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      times.push(Date.now());
      active += 1;
      maxActive = Math.max(active, maxActive);
      return new Promise((resolve) => releases.push(() => { active -= 1; resolve(response()); }));
    }));
    const request = client({ maxConcurrentRequests: 2, requestSpacingMs: 100 });
    const requests = [request("/a"), request("/b"), request("/c")];
    await vi.advanceTimersByTimeAsync(100);
    expect(times).toHaveLength(2);
    releases.shift()();
    await vi.advanceTimersByTimeAsync(100);
    expect(times.map((time) => time - times[0])).toEqual([0, 100, 200]);
    releases.forEach((release) => release());
    await Promise.all(requests);
    expect(maxActive).toBe(2);
  });

  it("expires queued work without sending it later", async () => {
    vi.useFakeTimers();
    const first = deferred();
    const fetch = vi.fn().mockReturnValue(first.promise);
    vi.stubGlobal("fetch", fetch);
    const request = client({ queueTimeoutMs: 50 });
    const active = request("/active");
    const queued = expect(request("/queued")).rejects.toMatchObject({ code: "API_QUEUE_TIMEOUT" });
    await vi.advanceTimersByTimeAsync(50);
    await queued;
    first.resolve(response());
    await active;
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("handles an HTML proxy error without rendering HTML or crashing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<h1>Bad gateway</h1>", { status: 502 })));
    await expect(client()("/config")).rejects.toMatchObject({ status: 502, isApiUnavailable: true, message: "El servicio no está disponible temporalmente." });
  });

  it("rejects a successful HTML response (wrong API URL)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>SPA</html>")));
    await expect(client()("/config")).rejects.toMatchObject({ code: "API_INVALID_RESPONSE" });
  });

  it("does not retry or classify a mail provider rejection as an API outage", async () => {
    const fetch = vi.fn().mockResolvedValue(response({ code: "MAIL_UNAVAILABLE", detail: "Envío de correo no disponible." }, 503));
    vi.stubGlobal("fetch", fetch);
    const body = JSON.stringify({ email: "transport-canary@example.test" });
    await expect(client({ retryAttempts: 2 })("/auth/request-code", { method: "POST", body })).rejects.toMatchObject({
      code: "MAIL_UNAVAILABLE", status: 503, message: "Envío de correo no disponible.",
    });
    expect(fetch).toHaveBeenCalledExactlyOnceWith("https://api.example.com/auth/request-code", expect.objectContaining({
      body, headers: { Accept: "application/json", "Content-Type": "application/json" },
    }));
  });

  it("returns null for a genuine 204 without trying to interpret an absent body", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    await expect(client()("/empty")).resolves.toBeNull();
  });

  it.each(["//api.example.test", "https://user:pass@api.example.test", "https://api.example.test?q=1", "https://api.example.test/#x"])(
    "rejects malformed or ambiguous API base %s before fetching", async (baseUrl) => {
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      await expect(client({ baseUrl })("/config")).rejects.toMatchObject({ code: "API_INVALID_URL" });
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});
