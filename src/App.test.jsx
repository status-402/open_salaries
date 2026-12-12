import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App.jsx";

const config = { auth_mode: "demo", allowed_email_domain: "telefonica.com", min_gross_salary: 12000,
  supported_categories: ["A2", "B1", "Otros"], consent_version: "v2" };
const publication = { role: "Gerente", category: "Otros", functional_category: "B1", gross_salary: 60000 };
const json = (body, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
const btn = (name) => screen.getByRole("button", { name, exact: true });
const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

function setup({ initial, handler, appConfig = config } = {}) {
  const fetchMock = vi.fn(async (url, opts) => {
    const path = new URL(url).pathname;
    const response = await handler?.(path, opts, url);
    if (response) return response;
    if (path === "/config") return json(appConfig);
    if (path === "/me/salary" && !opts.method) return initial === undefined ? json({}, 401) : json(initial);
    throw new Error(`Unexpected request: ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<App />);
  return fetchMock;
}

describe("Open Salaries", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("keeps privacy available during an outage and reconnects without losing a draft email", async () => {
    let online = false;
    setup({ handler: () => { if (!online) throw new TypeError("offline"); } });
    await screen.findByRole("heading", { name: "API no disponible" });
    change("Email corporativo", "prueba@telefonica.com");
    expect(btn("Enviar codigo")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Como funciona y privacidad" })).not.toBeInTheDocument();
    fireEvent.click(btn("Privacidad"));
    expect(screen.getByRole("heading", { name: "Como funciona y privacidad" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Salir" })).not.toBeInTheDocument();
    fireEvent.click(btn("Email"));
    online = true;
    fireEvent.click(btn("Reintentar conexión"));
    await waitFor(() => expect(btn("Enviar codigo")).toBeEnabled());
    expect(screen.getByLabelText("Email corporativo")).toHaveValue("prueba@telefonica.com");
  });

  it("rejects other domains without calling auth and sends the challenge with the code", async () => {
    let authenticated = false;
    const fetch = setup({ handler: (path, opts) => {
      if (path === "/auth/request-code") {
        expect(JSON.parse(opts.body)).toEqual({ email: "inventada@TELEFONICA.COM" });
        return json({ challenge_id: "challenge" }, 202);
      }
      if (path === "/auth/verify-code") {
        expect(opts.credentials).toBe("include");
        expect(JSON.parse(opts.body)).toEqual({ email: "inventada@TELEFONICA.COM", code: "741852", challenge_id: "challenge" });
        authenticated = true;
        return json({ has_salary: false });
      }
      if (path === "/me/salary" && authenticated) return json(null);
    } });
    await waitFor(() => expect(btn("Enviar codigo")).toBeEnabled());
    change("Email corporativo", "persona@telefonica.com.example");
    fireEvent.click(btn("Enviar codigo"));
    expect(await screen.findByText("Usa un email @telefonica.com")).toBeVisible();
    expect(fetch).toHaveBeenCalledTimes(2);
    change("Email corporativo", "inventada@TELEFONICA.COM");
    fireEvent.click(btn("Enviar codigo"));
    await screen.findByLabelText("Codigo de 6 digitos");
    expect(screen.queryByText(/Revisa tu bandeja de entrada/)).not.toBeInTheDocument();
    expect(screen.getByText("Introduce el código de seis dígitos para continuar.")).toBeVisible();
    change("Codigo de 6 digitos", "741852");
    fireEvent.click(btn("Verificar"));
    expect(await screen.findByLabelText("Puesto")).toBeVisible();
    expect(screen.queryByText(/Puedes (publicar|editar) tu salario/)).not.toBeInTheDocument();
    expect(btn("Listado")).toBeDisabled();
    expect(btn("Métricas")).toBeDisabled();
    const banner = screen.getByRole("complementary", { name: "Aviso de demostración" });
    expect(banner).toHaveTextContent("DEMO · No introduzcas datos reales");
    expect(banner).toHaveTextContent("No se envían correos en modo demo.");
    expect(banner).not.toHaveTextContent(/@|\d{6}/);
  });

  it("publishes only the four fields with consent, shows all four and allows navigation and logout", async () => {
    let saved;
    const fetch = setup({ initial: null, handler: (path, opts) => {
      if (path === "/me/salary" && opts.method === "PUT") {
        saved = JSON.parse(opts.body);
        return json(publication);
      }
      if (path === "/salaries/search") return json({ items: [publication], total: 1, page: 1, page_size: 25, total_pages: 1 });
      if (path === "/metrics/average-by-category") return json([]);
      if (path === "/auth/logout") return json({});
    } });
    await screen.findByLabelText("Puesto");
    expect(btn("Listado")).toBeDisabled();
    expect(screen.queryByLabelText(/Proyecto|Equipo|Género|Bonus/)).not.toBeInTheDocument();
    change("Puesto", publication.role);
    change("Categoría actual", "Otros");
    const help = btn("Ayuda sobre la categoría según responsabilidades");
    expect(help).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(help);
    expect(screen.getByText(/responsabilidades que ya asumes/)).toBeVisible();
    fireEvent.click(help);
    expect(screen.getByText(/responsabilidades que ya asumes/)).not.toBeVisible();
    change("Categoría según responsabilidades", "B1");
    change(/Salario bruto anual/, "60000");
    fireEvent.click(screen.getByRole("checkbox", { name: /He leído el aviso/ }));
    fireEvent.click(btn("Guardar y ver listado"));
    expect(await screen.findByRole("cell", { name: "Gerente" })).toBeVisible();
    expect(screen.getByRole("main")).not.toHaveClass("wide-view");
    expect(screen.getByRole("heading", { name: "Open Salaries" })).toBeVisible();
    fireEvent.click(btn("Ampliar a pantalla completa"));
    expect(screen.getByRole("main")).toHaveClass("wide-view");
    expect(screen.queryByRole("heading", { name: "Open Salaries" })).not.toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Gerente" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /^(Editar mi salario|Ver metricas)$/ })).not.toBeInTheDocument();
    expect(saved).toEqual({ ...publication, consent_version: "v2", consent_accepted: true });
    expect(screen.getAllByRole("columnheader").map((el) => el.textContent)).toEqual(["Puesto", "Salario bruto anual", "Categoría actual", "Categoría según responsabilidades"]);
    const cells = screen.getAllByRole("cell");
    expect(cells[1]).toHaveTextContent(/60[.\s]?000,00\s*€/);
    expect(cells.slice(2).map((el) => el.textContent)).toEqual(["Otros", "B1"]);
    expect(screen.queryByRole("button", { name: /CSV|Eliminar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salir" })).not.toBeInTheDocument();
    fireEvent.click(btn("Métricas"));
    await screen.findByRole("heading", { name: "Salario medio por categoria" });
    expect(screen.getByRole("main")).toHaveClass("wide-view");
    fireEvent.click(btn("Volver al tamaño normal"));
    expect(screen.getByRole("main")).not.toHaveClass("wide-view");
    expect(screen.queryByRole("button", { name: /^(Editar mi salario|Volver al listado)$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salir" })).not.toBeInTheDocument();
    fireEvent.click(btn("Listado"));
    await screen.findByRole("cell", { name: "Gerente" });
    expect(screen.getByRole("main")).not.toHaveClass("wide-view");
    fireEvent.click(btn("Privacidad"));
    expect(screen.queryByRole("button", { name: /^(Email|Salir|Volver)$/ })).not.toBeInTheDocument();
    fireEvent.click(btn("Salario"));
    expect(screen.queryByRole("button", { name: "Ver listado", exact: true })).not.toBeInTheDocument();
    expect(btn("Guardar y ver listado")).toBeEnabled();
    fireEvent.click(btn("Salir"));
    expect(await screen.findByLabelText("Email corporativo")).toHaveValue("");
    expect(btn("Listado")).toBeDisabled();
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/auth/logout"))).toHaveLength(1);
  });

  it("shows no demo labels in email mode and restores an existing publication", async () => {
    setup({ initial: publication, appConfig: { ...config, auth_mode: "email" } });
    expect(await screen.findByLabelText("Puesto")).toHaveValue("Gerente");
    expect(btn("Listado")).toBeEnabled();
    expect(screen.queryByRole("complementary", { name: "Aviso de demostración" })).not.toBeInTheDocument();
  });

  it("only loads the privacy GIF when the explanation is opened", () => {
    setup();
    fireEvent.click(btn("Privacidad"));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    fireEvent.click(btn("Ver cómo se protege mi correo"));
    expect(screen.getByRole("img")).toHaveAttribute("src", expect.stringMatching(/^\/.*privacidad-email\.gif$/));
    expect(btn("Ocultar explicación animada")).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(btn("Ocultar explicación animada"));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("loads job suggestions once and lets users publish an unlisted job", async () => {
    let saved;
    const fetch = setup({ initial: null, handler: (path, opts) => {
      if (path === "/me/role-options") return json({ roles: ["Ingeniería", " ingeniería ", "Diseño"] });
      if (path === "/me/salary" && opts.method === "PUT") {
        saved = JSON.parse(opts.body);
        return json(saved);
      }
      if (path === "/salaries/search") return json({ items: [saved], total: 1, page: 1, page_size: 25, total_pages: 1 });
    } });
    const input = await screen.findByLabelText("Puesto");
    const catalogCalls = () => fetch.mock.calls.filter(([url]) => url.endsWith("/me/role-options"));
    expect(catalogCalls()).toHaveLength(0);
    fireEvent.focus(input);
    const options = document.getElementById(input.getAttribute("list")).options;
    await waitFor(() => expect(Array.from(options, (option) => option.value)).toEqual(["Ingeniería", "Diseño"]));
    change("Puesto", "Co");
    change("Puesto", "Coordinación   de redes");
    fireEvent.blur(input);
    fireEvent.focus(input);
    expect(catalogCalls()).toHaveLength(1);
    change("Categoría actual", "Otros");
    change(/Salario bruto anual/, "60000");
    fireEvent.click(screen.getByRole("checkbox", { name: /He leído el aviso/ }));
    fireEvent.click(btn("Guardar y ver listado"));
    expect(await screen.findByRole("cell", { name: "Coordinación de redes" })).toBeVisible();
    expect(saved.role).toBe("Coordinación de redes");
  });

  it("confirms email delivery only on the code screen after a successful request", async () => {
    let deliveryAvailable = false;
    setup({ appConfig: { ...config, auth_mode: "email" }, handler: (path) => {
      if (path === "/auth/request-code") return deliveryAvailable
        ? json({ challenge_id: "challenge" }, 202)
        : json({ detail: "No se pudo enviar el correo." }, 400);
    } });
    await waitFor(() => expect(btn("Enviar codigo")).toBeEnabled());
    change("Email corporativo", "prueba@telefonica.com");
    fireEvent.click(btn("Enviar codigo"));
    expect(await screen.findByText("No se pudo enviar el correo.")).toBeVisible();
    const confirmation = /Revisa tu bandeja de entrada/;
    expect(screen.queryByText(confirmation)).not.toBeInTheDocument();
    deliveryAvailable = true;
    fireEvent.click(btn("Enviar codigo"));
    await screen.findByLabelText("Codigo de 6 digitos");
    expect(screen.getByText(confirmation)).toBeVisible();
    fireEvent.click(btn("Privacidad"));
    expect(screen.queryByText(confirmation)).not.toBeInTheDocument();
  });

  it("keeps salary validation errors out of privacy, listing and metrics", async () => {
    setup({ initial: publication, handler: (path) => {
      if (path === "/salaries/search") return json({ items: [publication], total: 1, page: 1, page_size: 25, total_pages: 1 });
      if (path === "/metrics/average-by-category") return json([]);
    } });
    await screen.findByLabelText("Puesto");
    change(/Salario bruto anual/, "1000");
    fireEvent.click(screen.getByRole("checkbox", { name: /He leído el aviso/ }));
    fireEvent.click(btn("Guardar y ver listado"));
    const salaryError = /El salario bruto anual minimo/;
    expect(screen.getByText(salaryError)).toBeVisible();
    fireEvent.click(btn("Privacidad"));
    expect(screen.queryByText(salaryError)).not.toBeInTheDocument();
    fireEvent.click(btn("Listado"));
    await screen.findByRole("cell", { name: "Gerente" });
    expect(screen.queryByText(salaryError)).not.toBeInTheDocument();
    fireEvent.click(btn("Métricas"));
    await screen.findByRole("heading", { name: "Salario medio por categoria" });
    expect(screen.queryByText(salaryError)).not.toBeInTheDocument();
    fireEvent.click(btn("Salario"));
    expect(screen.getByText(salaryError)).toBeVisible();
  });
});
