import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "./App.jsx";

const appConfig = {
  supported_companies: ["TID"],
  supported_categories: ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "B4", "C1", "C2"],
  gender_field_enabled: false,
  gender_options: ["hombre", "mujer", "otros"],
  metrics_min_group_size: 3,
  metrics_percentile: 50,
  min_gross_salary: 12000,
};
const filterOptions = {
  companies: ["TID"],
  categories: ["A2"],
  has_empty_category: true,
  teams: ["Core"],
  has_empty_team: true,
  roles: ["Backend", "Frontend"],
  has_empty_role: true,
};
const emptyFilterValue = "__empty__";

function salaryPage(items, overrides = {}) {
  return {
    items,
    total: items.length,
    page: 1,
    page_size: 25,
    total_pages: 1,
    filter_options: filterOptions,
    ...overrides,
  };
}

function salaryEntry(overrides = {}) {
  return {
    internal_company: "TID",
    team: "Core",
    role: "Backend",
    category: "A2",
    gross_salary: 60000,
    bonus_percentage: 10,
    has_never_had_out_of_cycle_review: false,
    last_review_month: null,
    last_review_raise_percentage: null,
    is_external_personnel: false,
    total_compensation: 66000,
    gender: null,
    ...overrides,
  };
}

function jsonResponse(payload, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(JSON.stringify(payload)),
  });
}

function deferredJsonResponse(payload, status = 200) {
  let resolveResponse;
  const response = {
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(JSON.stringify(payload)),
  };
  const promise = new Promise((resolve) => {
    resolveResponse = () => resolve(response);
  });
  return { promise, resolveResponse };
}

function mockFetch(handler) {
  const fetchMock = vi.fn((url, options = {}) => {
    if (String(url).endsWith("/config")) return jsonResponse(appConfig);
    return handler(String(url), options);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function renderSalaryForm(handler = () => Promise.reject(new Error("Unexpected fetch")), published = null) {
  const fetchMock = mockFetch((url, options) => {
    if (url.endsWith("/me/salary") && (!options.method || options.method === "GET")) return jsonResponse(published);
    return handler(url, options);
  });
  render(<App />);
  await screen.findByLabelText(/^Equipo/);
  return fetchMock;
}

const renderPublishedSalaryForm = (handler) => renderSalaryForm(handler, salaryEntry());

function fillRequiredSalaryFields() {
  fireEvent.change(screen.getByLabelText(/^Equipo/), { target: { value: "Tester" } });
  fireEvent.change(screen.getByLabelText("Categoria"), { target: { value: "A2" } });
  fireEvent.change(screen.getByLabelText(/Salario bruto anual/), { target: { value: "60000" } });
  fireEvent.change(screen.getByLabelText("Bonus %"), { target: { value: "10" } });
}

describe("Open Salaries App", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders the initial email step", async () => {
    mockFetch(() => Promise.reject(new Error("Unexpected fetch")));
    render(<App />);
    expect(screen.getByRole("heading", { name: "Open Salaries" })).toBeInTheDocument();
    expect(await screen.findByLabelText("Email corporativo")).toBeInTheDocument();
  });

  it("shows how it works and privacy information", async () => {
    mockFetch(() => Promise.reject(new Error("Unexpected fetch")));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Como funciona y privacidad" }));
    expect(screen.getByRole("heading", { name: "Como funciona y privacidad" })).toBeInTheDocument();
    expect(screen.getByText(/Transparencia total/)).toBeInTheDocument();
  });

  it("uses cookie credentials for login without reading an access token", async () => {
    let authenticated = false;
    const fetchMock = mockFetch((url, options) => {
      if (url.endsWith("/me/salary") && (!options.method || options.method === "GET")) {
        return authenticated ? jsonResponse(null) : jsonResponse({ detail: "No autenticado" }, 401);
      }
      if (url.endsWith("/auth/request-code")) {
        expect(options.credentials).toBe("include");
        expect(JSON.parse(options.body)).toEqual({ email: "persona@empresa.com" });
        return jsonResponse({ message: "Código enviado" });
      }
      if (url.endsWith("/auth/verify-code")) {
        expect(options.credentials).toBe("include");
        authenticated = true;
        return jsonResponse({ has_salary: false });
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    render(<App />);
    fireEvent.change(await screen.findByLabelText("Email corporativo"), { target: { value: "persona@empresa.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar codigo" }));
    fireEvent.change(await screen.findByLabelText("Codigo de 6 digitos"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verificar" }));

    expect(await screen.findByLabelText(/^Equipo/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ headers: expect.objectContaining({ Authorization: expect.any(String) }) }));
  });

  it("shows a spinner while an API action is pending", async () => {
    const loginCodeRequest = deferredJsonResponse({ message: "Codigo enviado" });
    const fetch = mockFetch((url, options) => {
      if (url.endsWith("/me/salary") && (!options.method || options.method === "GET")) {
        return jsonResponse({ detail: "No autenticado" }, 401);
      }
      if (url.endsWith("/auth/request-code")) return loginCodeRequest.promise;
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    render(<App />);
    fireEvent.change(await screen.findByLabelText("Email corporativo"), { target: { value: "persona@empresa.com" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar codigo" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Enviar codigo" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Enviando codigo...");
    expect(screen.getByRole("button", { name: "Enviar codigo" })).toBeDisabled();
    fireEvent.submit(screen.getByRole("button", { name: "Enviar codigo" }).closest("form"));
    await waitFor(() => expect(fetch.mock.calls.filter(([url]) => url.endsWith("/auth/request-code"))).toHaveLength(1));

    loginCodeRequest.resolveResponse();
    expect(await screen.findByLabelText("Codigo de 6 digitos")).toBeInTheDocument();
  });

  it("acknowledges a PoC receipt without claiming that a login code was sent", async () => {
    mockFetch((url) => {
      if (url.endsWith("/me/salary")) return jsonResponse({ detail: "No autenticado" }, 401);
      return jsonResponse({ mode: "poc", message: "Petición recibida. No se ha enviado ningún correo." }, 202);
    });
    render(<App />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar codigo" })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Email corporativo"), { target: { value: "fictional@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar codigo" }));
    expect(await screen.findByText("Petición recibida. No se ha enviado ningún correo.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Codigo de 6 digitos")).not.toBeInTheDocument();
  });

  it("shows a clear backend unavailable state", async () => {
    mockFetch((url, options) => {
      if (url.endsWith("/me/salary") && (!options.method || options.method === "GET")) {
        return Promise.reject(new TypeError("Failed to fetch"));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    render(<App />);

    expect(await screen.findByRole("heading", { name: "API no disponible" })).toBeInTheDocument();
    expect(screen.getByText(/No se pudo contactar con la API/)).toBeInTheDocument();
  });

  it("loads the shell and privacy offline, then retries configuration and session", async () => {
    let online = false;
    const fetch = vi.fn((url) => {
      if (!online) return Promise.reject(new TypeError("offline"));
      if (url.endsWith("/config")) return jsonResponse(appConfig);
      return jsonResponse({ detail: "No autenticado" }, 401);
    });
    vi.stubGlobal("fetch", fetch);
    render(<App />);
    await screen.findByRole("heading", { name: "API no disponible" });
    expect(screen.getByRole("button", { name: "Enviar codigo" })).toBeDisabled();
    expect(fetch).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("Email corporativo"), { target: { value: "persona@empresa.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Como funciona y privacidad" }));
    expect(screen.getByRole("heading", { name: "Como funciona y privacidad" })).toBeInTheDocument();
    online = true;
    fireEvent.click(screen.getByRole("button", { name: "Reintentar conexión" }));
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { name: "Como funciona y privacidad" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Volver", exact: true }));
    expect(screen.getByLabelText("Email corporativo")).toHaveValue("persona@empresa.com");
    expect(screen.getByRole("button", { name: "Enviar codigo" })).toBeEnabled();
    expect(screen.queryByRole("heading", { name: "API no disponible" })).not.toBeInTheDocument();
  });

  it("shows malformed configuration as recoverable rather than crashing", async () => {
    vi.stubGlobal("fetch", vi.fn(() => jsonResponse({ unexpected: true })));
    render(<App />);
    expect(await screen.findByText("La configuración recibida de la API no es válida.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar conexión" })).toBeEnabled();
  });

  it("restores the session only once and keeps edits across local navigation", async () => {
    const fetch = await renderSalaryForm();
    fireEvent.change(screen.getByLabelText(/^Equipo/), { target: { value: "Mi borrador" } });
    fireEvent.click(screen.getByRole("button", { name: "Como funciona y privacidad" }));
    fireEvent.click(screen.getByRole("button", { name: "Volver", exact: true }));
    expect(screen.getByLabelText(/^Equipo/)).toHaveValue("Mi borrador");
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/me/salary"))).toHaveLength(1);
  });

  it("preserves a salary draft after a failed save and reconnects without replaying it", async () => {
    const fetch = await renderSalaryForm((url, options) => {
      if (options.method === "PUT") return Promise.reject(new TypeError("offline"));
      if (url.endsWith("/health")) return jsonResponse({ status: "ok" });
      return Promise.reject(new Error("Unexpected fetch"));
    });
    fillRequiredSalaryFields();
    fireEvent.click(screen.getByRole("button", { name: "Guardar y ver listado" }));
    await screen.findByRole("heading", { name: "API no disponible" });
    expect(screen.getByLabelText(/^Equipo/)).toHaveValue("Tester");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar conexión" }));
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    expect(screen.getByLabelText(/^Equipo/)).toHaveValue("Tester");
    expect(fetch.mock.calls.filter(([, options]) => options.method === "PUT")).toHaveLength(1);
  });

  it("keeps the session visible when logout cannot reach the server", async () => {
    await renderSalaryForm(() => Promise.reject(new TypeError("offline")));
    fireEvent.click(screen.getByRole("button", { name: "Salir" }));
    await screen.findByRole("heading", { name: "API no disponible" });
    expect(screen.getByLabelText(/^Equipo/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salir" })).toBeEnabled();
  });

  it("explains a blocked session cookie after verifying the code", async () => {
    mockFetch((url) => {
      if (url.endsWith("/me/salary")) return jsonResponse({ detail: "No autenticado" }, 401);
      if (url.endsWith("/auth/verify-code")) return jsonResponse({ has_salary: false });
      return jsonResponse({ message: "Enviado" });
    });
    render(<App />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar codigo" })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Email corporativo"), { target: { value: "persona@empresa.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar codigo" }));
    fireEvent.change(await screen.findByLabelText("Codigo de 6 digitos"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verificar" }));
    expect(await screen.findByText(/El navegador no ha conservado la sesión/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Equipo/)).not.toBeInTheDocument();
  });

  it("recovers a session when loading the salary fails after consuming a login code", async () => {
    let verified = false;
    let online = false;
    const fetch = mockFetch((url) => {
      if (url.endsWith("/me/salary")) {
        if (!verified) return jsonResponse({ detail: "No autenticado" }, 401);
        return online ? jsonResponse(null) : Promise.reject(new TypeError("offline"));
      }
      if (url.endsWith("/auth/verify-code")) { verified = true; return jsonResponse({ has_salary: false }); }
      return jsonResponse({ message: "Enviado" });
    });
    render(<App />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar codigo" })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Email corporativo"), { target: { value: "persona@empresa.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar codigo" }));
    fireEvent.change(await screen.findByLabelText("Codigo de 6 digitos"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verificar" }));
    await screen.findByRole("heading", { name: "API no disponible" });
    online = true;
    fireEvent.click(screen.getByRole("button", { name: "Reintentar conexión" }));
    expect(await screen.findByLabelText(/^Equipo/)).toBeInTheDocument();
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/auth/verify-code"))).toHaveLength(1);
  });

  it("logs out through the backend and clears the visible session", async () => {
    const fetchMock = await renderSalaryForm((url, options) => {
      if (url.endsWith("/auth/logout")) {
        expect(options.credentials).toBe("include");
        return jsonResponse({ message: "Sesión cerrada" });
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    fireEvent.click(screen.getByRole("button", { name: "Salir" }));

    expect(await screen.findByLabelText("Email corporativo")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/auth\/logout$/), expect.objectContaining({ method: "POST", credentials: "include" }));
  });

  it("blocks salaries below the configured minimum", async () => {
    const fetchMock = await renderSalaryForm();
    fireEvent.change(screen.getByLabelText("Categoria"), { target: { value: "A2" } });
    fireEvent.change(screen.getByLabelText(/Salario bruto anual/), { target: { value: "11999" } });
    fireEvent.change(screen.getByLabelText("Bonus %"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar y ver listado" }));
    expect(await screen.findByText(/El salario bruto anual minimo es/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringMatching(/\/me\/salary$/),
      expect.objectContaining({ method: "PUT" }),
    );
  });

  it("marks required salary fields", async () => {
    await renderSalaryForm();

    expect(screen.getByText(/Campos obligatorios/)).toBeInTheDocument();
    expect(document.querySelectorAll("label.required-field")).toHaveLength(5);
    expect(screen.queryByLabelText(/Nombre visible/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Empresa/)).toBeRequired();
    expect(screen.getByLabelText("Categoria")).toBeRequired();
    expect(screen.getByLabelText(/Salario bruto anual/)).toBeRequired();
    expect(screen.getByLabelText("Bonus %")).toBeRequired();
    expect(screen.getByLabelText(/Bruto anual total/)).toBeRequired();
  });

  it("keeps browsing locked until a salary is published and always allows privacy", async () => {
    const fetch = await renderSalaryForm();
    const list = screen.getByRole("button", { name: "Listado", exact: true });
    const metrics = screen.getByRole("button", { name: "Métricas", exact: true });
    expect(list).toBeDisabled();
    expect(metrics).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Ver listado" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Email|Código)$/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Privacidad", exact: true }));
    expect(screen.getByRole("heading", { name: "Como funciona y privacidad" })).toBeVisible();
    expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(["/config", "/me/salary"]);
  });

  it("navigates between the salary, listing, metrics and privacy after publication", async () => {
    await renderPublishedSalaryForm((url) => url.includes("/salaries/search") ? jsonResponse(salaryPage([])) : jsonResponse([]));
    const press = (name) => fireEvent.click(screen.getByRole("button", { name, exact: true }));
    press("Listado");
    await screen.findByText(/No hay salarios/);
    press("Métricas");
    await screen.findByRole("heading", { name: "Salario medio por categoria" });
    press("Privacidad");
    await screen.findByRole("heading", { name: "Como funciona y privacidad" });
    press("Salario");
    expect(screen.getByLabelText(/^Equipo/)).toBeVisible();
  });

  it("auto-fills total compensation from gross salary and bonus", async () => {
    await renderSalaryForm();

    fireEvent.change(screen.getByLabelText(/Salario bruto anual/), { target: { value: "60000" } });
    fireEvent.change(screen.getByLabelText("Bonus %"), { target: { value: "10" } });

    await waitFor(() => expect(screen.getByLabelText(/Bruto anual total/)).toHaveValue(66000));
  });

  it("saves salary and loads the public list", async () => {
    let savedPayload;
    await renderSalaryForm((url, options) => {
      if (url.endsWith("/me/salary") && options.method === "PUT") {
        savedPayload = JSON.parse(options.body);
        return jsonResponse({ ...savedPayload, team: null, gender: null });
      }
      if (url.includes("/salaries/search")) {
        return jsonResponse(salaryPage([
          {
            internal_company: "TID",
            team: null,
            role: null,
            category: "A2",
            gross_salary: 60000,
            bonus_percentage: 10,
            has_never_had_out_of_cycle_review: false,
            last_review_month: null,
            last_review_raise_percentage: null,
            is_external_personnel: false,
            total_compensation: 66000,
            gender: null,
          },
        ]));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    fillRequiredSalaryFields();
    fireEvent.click(screen.getByRole("button", { name: "Guardar y ver listado" }));

    expect(await screen.findByRole("cell", { name: "A2" })).toBeInTheDocument();
    expect(savedPayload).toMatchObject({
      team: "Tester",
      category: "A2",
      gross_salary: 60000,
      bonus_percentage: 10,
      total_compensation: 66000,
      is_external_personnel: false,
    });
  });

  it("hides category for external personnel", async () => {
    await renderSalaryForm();
    fillRequiredSalaryFields();
    fireEvent.click(screen.getByLabelText(/Personal externo/));
    expect(screen.queryByLabelText("Categoria")).not.toBeInTheDocument();
  });

  it("filters the salary list", async () => {
    await renderPublishedSalaryForm((url) => {
      if (url.includes("/salaries/search")) {
        const params = new URL(url).searchParams;
        const items = [
          {
            internal_company: "TID",
            team: "Core",
            role: "Backend",
            category: "A2",
            gross_salary: 60000,
            bonus_percentage: 10,
            has_never_had_out_of_cycle_review: false,
            last_review_month: null,
            last_review_raise_percentage: null,
            is_external_personnel: false,
            total_compensation: 66000,
            gender: null,
          },
          {
            internal_company: "TID",
            team: null,
            role: "Frontend",
            category: null,
            gross_salary: 70000,
            bonus_percentage: 0,
            has_never_had_out_of_cycle_review: true,
            last_review_month: null,
            last_review_raise_percentage: null,
            is_external_personnel: true,
            total_compensation: 70000,
            gender: null,
          },
        ];
        const filteredItems = params.get("role") === "Backend" ? [items[0]] : items;
        return jsonResponse(salaryPage(filteredItems, { total: filteredItems.length }));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    fireEvent.click(screen.getByRole("button", { name: "Ver listado" }));
    await screen.findByText("Mostrando 1-2 de 2 registros filtrados.");
    const roleFilter = screen.getByLabelText(/^Rol/);
    expect(roleFilter).toBeInTheDocument();
    fireEvent.change(roleFilter, { target: { value: "Backend" } });
    await screen.findByText("Mostrando 1-1 de 1 registros filtrados.");
    expect(screen.getByRole("cell", { name: "Backend" })).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "Frontend" })).not.toBeInTheDocument();
  });

  it("requests paginated salary results", async () => {
    const fetchMock = await renderPublishedSalaryForm((url) => {
      if (url.includes("/salaries/search")) {
        const params = new URL(url).searchParams;
        if (params.get("page") === "2") {
          return jsonResponse(salaryPage([
            salaryEntry({ team: "Second page tester", gross_salary: 65000, total_compensation: 71500 }),
          ], { total: 50, page: 2, page_size: 25, total_pages: 2 }));
        }
        return jsonResponse(salaryPage([
          salaryEntry({ team: "First page tester" }),
        ], { total: 50, page: 1, page_size: 25, total_pages: 2 }));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    fireEvent.click(screen.getByRole("button", { name: "Ver listado" }));
    await screen.findByText("Pagina 1 de 2");
    expect(screen.getByRole("button", { name: "Anterior" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Siguiente" })).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(await screen.findByRole("cell", { name: "Second page tester" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Anterior" })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Siguiente" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Anterior" }));
    expect(await screen.findByRole("cell", { name: "First page tester" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/salaries\/search\?page=2&page_size=25/),
      expect.any(Object),
    );
  });

  it("sends filters to the backend and resets to the first page", async () => {
    const fetchMock = await renderPublishedSalaryForm((url) => {
      if (url.includes("/salaries/search")) {
        const params = new URL(url).searchParams;
        const page = Number(params.get("page") ?? "1");
        const hasFilters = ["internal_company", "category", "team", "role", "external"].some((field) => params.has(field));
        return jsonResponse(salaryPage(
          [salaryEntry({ team: hasFilters ? "Filtered tester" : `Page ${page} tester` })],
          { total: hasFilters ? 1 : 50, page, page_size: 25, total_pages: hasFilters ? 1 : 2 },
        ));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    fireEvent.click(screen.getByRole("button", { name: "Ver listado" }));
    await screen.findByText("Pagina 1 de 2");
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    await screen.findByText("Pagina 2 de 2");

    fireEvent.change(screen.getByLabelText(/^Rol/), { target: { value: "Backend" } });
    await screen.findByText("Pagina 1 de 1");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/salaries\/search\?page=1&page_size=25&role=Backend/),
      expect.any(Object),
    ));

    fireEvent.change(screen.getByLabelText(/^Empresa/), { target: { value: "TID" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/internal_company=TID/),
      expect.any(Object),
    ));

    fireEvent.change(screen.getByLabelText(/^Categoria/), { target: { value: emptyFilterValue } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/category=__empty__/),
      expect.any(Object),
    ));

    fireEvent.change(screen.getByLabelText(/^Equipo/), { target: { value: "Core" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/team=Core.*role=Backend/),
      expect.any(Object),
    ));

    fireEvent.change(screen.getByLabelText(/^Externo/), { target: { value: "external" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/team=Core.*role=Backend.*external=external/),
      expect.any(Object),
    ));
  });

  it("changes page size from the pagination controls", async () => {
    const fetchMock = await renderPublishedSalaryForm((url) => {
      if (url.includes("/salaries/search")) {
        const params = new URL(url).searchParams;
        const pageSize = Number(params.get("page_size") ?? "25");
        return jsonResponse(salaryPage([salaryEntry()], { total: 50, page: 1, page_size: pageSize, total_pages: 1 }));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    fireEvent.click(screen.getByRole("button", { name: "Ver listado" }));
    await screen.findByText("Mostrando 1-25 de 50 registros filtrados.");
    fireEvent.change(screen.getByLabelText(/^Resultados por pagina/), { target: { value: "50" } });
    await screen.findByText("Mostrando 1-50 de 50 registros filtrados.");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/salaries\/search\?page=1&page_size=50/),
      expect.any(Object),
    );
  });

  it("renders empty filtered results with disabled pagination and export", async () => {
    await renderPublishedSalaryForm((url) => {
      if (url.includes("/salaries/search")) {
        return jsonResponse(salaryPage([], { total: 0, page: 1, page_size: 25, total_pages: 1 }));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    fireEvent.click(screen.getByRole("button", { name: "Ver listado" }));
    await screen.findByText("Mostrando 0-0 de 0 registros filtrados.");
    expect(screen.getByText("No hay salarios que coincidan con los filtros actuales.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Anterior" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Siguiente" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Exportar CSV filtrado" })).toBeDisabled();
  });

  it("shows an inline error when the salary list cannot be loaded", async () => {
    await renderPublishedSalaryForm((url) => {
      if (url.includes("/salaries/search")) {
        return jsonResponse({ detail: "Servicio no disponible" }, 503);
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    fireEvent.click(screen.getByRole("button", { name: "Ver listado" }));

    expect(await screen.findByRole("heading", { name: "No se pudo cargar el listado" })).toBeInTheDocument();
    expect(screen.getByText("No se pudo cargar el listado. Servicio no disponible")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Exportar CSV filtrado" })).toBeDisabled();
  });

  it("shows an inline error when metrics cannot be loaded", async () => {
    await renderPublishedSalaryForm((url) => {
      if (url.includes("/salaries/search")) {
        return jsonResponse(salaryPage([salaryEntry({ team: "Visible tester" })]));
      }
      if (url.endsWith("/metrics/average-by-category")) {
        return jsonResponse({ detail: "Metricas no disponibles" }, 502);
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    fireEvent.click(screen.getByRole("button", { name: "Ver listado" }));
    await screen.findByRole("cell", { name: "Visible tester" });
    fireEvent.click(screen.getByRole("button", { name: "Ver metricas" }));

    expect(await screen.findByRole("heading", { name: "No se pudieron cargar las metricas" })).toBeInTheDocument();
    expect(screen.getByText("No se pudieron calcular las metricas. Metricas no disponibles")).toBeInTheDocument();
  });

  it("exports all filtered pages instead of only the visible page", async () => {
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const fetchMock = await renderPublishedSalaryForm((url) => {
      if (url.includes("/salaries/search")) {
        const params = new URL(url).searchParams;
        if (params.get("page_size") === "100") {
          return jsonResponse(salaryPage(
            [salaryEntry({ team: `Export page ${params.get("page")} tester` })],
            { total: 150, page: Number(params.get("page") ?? "1"), page_size: 100, total_pages: 2 },
          ));
        }
        return jsonResponse(salaryPage([salaryEntry({ team: "Visible tester" })], { total: 150, total_pages: 6 }));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    fireEvent.click(screen.getByRole("button", { name: "Ver listado" }));
    await screen.findByText("Pagina 1 de 6");
    fireEvent.change(screen.getByLabelText(/^Rol/), { target: { value: "Backend" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/role=Backend/),
      expect.any(Object),
    ));

    fireEvent.click(screen.getByRole("button", { name: "Exportar CSV filtrado" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/salaries\/search\?page=1&page_size=100&role=Backend/),
      expect.any(Object),
    ));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/salaries\/search\?page=2&page_size=100&role=Backend/),
      expect.any(Object),
    ));
  });
});
