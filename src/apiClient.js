import { apiConfig } from "./appConfig.js";

export class ApiError extends Error {
  constructor(message, { status, code, cause } = {}) {
    super(message, { cause });
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export class ApiUnavailableError extends ApiError {
  constructor(message, options = {}) {
    super(message, options);
    this.isApiUnavailable = true;
  }
}

export const isApiUnavailableError = (error) => Boolean(error?.isApiUnavailable);
const sleep = (ms) => ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();

function errorMessage(data, status) {
  if (typeof data?.detail === "string") return data.detail;
  if (Array.isArray(data?.detail)) return data.detail.map((item) => item.msg ?? "Dato no válido").join(". ");
  if (status === 429) return "Demasiadas peticiones. Inténtalo más tarde.";
  return status >= 500 ? "El servicio no está disponible temporalmente." : `La API devolvió un error (${status}).`;
}

function validateBaseUrl(baseUrl) {
  if (!baseUrl) throw new ApiUnavailableError("La API todavía no está configurada. Puedes consultar la información de la web.", { code: "API_NOT_CONFIGURED" });
  if (baseUrl.startsWith("/") && !baseUrl.startsWith("//")) return;
  try {
    const url = new URL(baseUrl);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
    if (globalThis.location?.protocol === "https:" && url.protocol !== "https:") throw new Error();
  } catch {
    throw new ApiUnavailableError("La URL de la API no es válida. En una web HTTPS la API también debe usar HTTPS.", { code: "API_INVALID_URL" });
  }
}

// One scheduler per client/tab. Slots cover the complete request, including retry waits.
export function createApiClient(overrides = {}) {
  const config = { ...apiConfig, ...overrides };
  const queue = [];
  let active = 0;
  let nextStartAt = 0;

  function pump() {
    while (active < config.maxConcurrentRequests && queue.length) {
      const job = queue.shift();
      clearTimeout(job.timer);
      active += 1;
      job.run().then(job.resolve, job.reject).finally(() => {
        active -= 1;
        pump();
      });
    }
  }

  async function fetchOnce(path, options) {
    // Reserve a distinct start time synchronously, including for retries.
    const startAt = Math.max(Date.now(), nextStartAt);
    nextStartAt = startAt + config.requestSpacingMs;
    await sleep(startAt - Date.now());
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const response = await fetch(`${config.baseUrl}${path}`, {
        ...options,
        credentials: "include",
        signal: controller.signal,
        headers: { Accept: "application/json", ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers },
      });
      const text = await response.text();
      let data;
      try { data = text ? JSON.parse(text) : undefined; } catch { data = undefined; }
      if (!response.ok) {
        if (path === "/auth/request-code" && response.status === 503 && data?.code === "MAIL_UNAVAILABLE") {
          throw new ApiError(errorMessage(data, response.status), { status: 503, code: "MAIL_UNAVAILABLE" });
        }
        const ErrorType = response.status >= 500 ? ApiUnavailableError : ApiError;
        throw new ErrorType(errorMessage(data, response.status), { status: response.status, code: "API_HTTP_ERROR" });
      }
      if (data === undefined && response.status !== 204) {
        throw new ApiUnavailableError("La API ha devuelto una respuesta no válida. Comprueba su URL o inténtalo más tarde.", { code: "API_INVALID_RESPONSE" });
      }
      return data ?? null;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (controller.signal.aborted) throw new ApiUnavailableError("La API está tardando demasiado en responder. Inténtalo de nuevo más tarde.", { code: "API_TIMEOUT", cause: error });
      throw new ApiUnavailableError("No se pudo contactar con la API. Comprueba la conexión; el servicio puede estar caído o no permitir este origen (CORS).", { code: "API_NETWORK_ERROR", cause: error });
    } finally {
      clearTimeout(timeout);
    }
  }

  async function run(path, options) {
    const readOnly = ["GET", "HEAD"].includes((options.method ?? "GET").toUpperCase());
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await fetchOnce(path, options);
      } catch (error) {
        const retryable = ["API_NETWORK_ERROR", "API_TIMEOUT"].includes(error.code) || config.retryOnStatuses.includes(error.status);
        if (!readOnly || !retryable || attempt >= config.retryAttempts) {
          if (!readOnly && isApiUnavailableError(error)) error.message += " No se ha repetido la operación automáticamente; puede haberse procesado en el servidor.";
          throw error;
        }
        await sleep(config.retryDelayMs * config.retryBackoffFactor ** attempt);
      }
    }
  }

  return async function request(path, options = {}) {
    validateBaseUrl(config.baseUrl);
    return new Promise((resolve, reject) => {
      const job = { run: () => run(path, options), resolve, reject };
      job.timer = setTimeout(() => {
        const index = queue.indexOf(job);
        if (index !== -1) queue.splice(index, 1);
        reject(new ApiError("La petición ha esperado demasiado en la cola. Inténtalo de nuevo.", { code: "API_QUEUE_TIMEOUT" }));
      }, config.queueTimeoutMs);
      queue.push(job);
      pump();
    });
  };
}

export const requestApi = createApiClient();
