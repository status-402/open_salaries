import { expect, test } from "@playwright/test";

const config = {
  allowed_email_domain: "telefonica.com",
  supported_companies: ["TID"], supported_categories: ["A2"], min_gross_salary: 12000,
  gender_field_enabled: false, metrics_min_group_size: 3, metrics_percentile: 50, consent_version: "v3",
};
const entry = { role: "Tester", category: "A2", functional_category: null, gross_salary: 60000 };
const salaryPage = { items: [entry], total: 1, page: 1, page_size: 25, total_pages: 1, filter_options: { companies: ["TID"], categories: ["A2"], teams: [], roles: [] } };
const json = (route, data, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });

async function configureApi(page, options = {}) {
  await page.route("**/config.js", (route) => route.fulfill({ contentType: "text/javascript", body: `window.__APP_CONFIG__ = ${JSON.stringify({ API_BASE_URL: "https://api.example.test", API_RETRY_ATTEMPTS: 0, API_REQUEST_SPACING_MS: 0, API_TIMEOUT_MS: 3000, ...options })};` }));
}

test("static build renders under the repository path with no API configured", async ({ page }) => {
  const errors = [];
  const failedAssets = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => { if (response.status() >= 400) failedAssets.push(response.url()); });
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Open Salaries" })).toBeVisible();
  await expect(page.getByText("DEMO · No introduzcas datos salariales reales")).toBeVisible();
  await expect(page.getByText(/La API todavía no está configurada/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Enviar codigo" })).toBeDisabled();
  await page.getByRole("button", { name: "Privacidad", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Como funciona y privacidad" })).toBeVisible();
  await expect(page.getByText(/Tu publicación no caduca automáticamente/)).toBeVisible();
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await expect(page.getByLabel("Correo electrónico")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Open Salaries" })).toBeVisible();
  expect(errors).toEqual([]);
  expect(failedAssets).toEqual([]);
});

test("the layout spans the viewport on mobile and desktop", async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("./");
    await expect(page.getByRole("main")).toBeVisible();
    const banner = page.getByRole("complementary", { name: "Aviso de demostración" });
    await expect(banner).toBeVisible();
    const bannerBox = await banner.boundingBox();
    const mainBox = await page.getByRole("main").boundingBox();
    expect(mainBox.x).toBe(0);
    expect(mainBox.y).toBeCloseTo(bannerBox.height);
    const viewportWidth = await page.evaluate(() => document.documentElement.clientWidth);
    expect(mainBox.width).toBe(viewportWidth);
    expect(bannerBox.width).toBe(viewportWidth);
    await expect(page.getByRole("main").locator(".mistica-hero + .mistica-panel")).toBeVisible();
  }
});

test("network outage keeps the UI usable and recovers without reloading", async ({ page }) => {
  await configureApi(page);
  let online = false;
  await page.route("https://api.example.test/**", (route) => {
    if (!online) return route.abort("failed");
    if (route.request().url().endsWith("/config")) return json(route, config);
    return json(route, { detail: "No autenticado" }, 401);
  });
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "API no disponible" })).toBeVisible();
  await page.getByLabel("Correo electrónico").fill("persona@empresa.com");
  online = true;
  await page.getByRole("button", { name: "Reintentar conexión" }).click();
  await expect(page.getByRole("button", { name: "Enviar codigo" })).toBeEnabled();
  await expect(page.getByLabel("Correo electrónico")).toHaveValue("persona@empresa.com");
  await expect(page.getByRole("heading", { name: "API no disponible" })).toHaveCount(0);
});

test("slow backend displays a spinner then times out", async ({ page }) => {
  await configureApi(page, { API_TIMEOUT_MS: 1500 });
  await page.route("https://api.example.test/**", () => {});
  await page.goto("./");
  await expect(page.getByRole("status")).toBeVisible();
  await expect(page.locator(".spinner")).toBeVisible();
  await expect(page.getByText(/La API está tardando demasiado/)).toBeVisible();
  await expect(page.getByRole("status")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reintentar conexión" })).toBeEnabled();
});

test("HTML gateway errors leave the page visible", async ({ page }) => {
  await configureApi(page);
  await page.route("https://api.example.test/**", (route) => route.fulfill({ status: 503, contentType: "text/html", body: "<h1>Proxy unavailable</h1>" }));
  await page.goto("./");
  await expect(page.getByText("El servicio no está disponible temporalmente.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Open Salaries" })).toBeVisible();
});

test("login, salary, list, metrics and logout work against an independent API", async ({ page }) => {
  await configureApi(page);
  const canary = "browser-private-canary@telefonica.com";
  const consoleMessages = [];
  const urls = [];
  page.on("console", (message) => consoleMessages.push(message.text()));
  page.on("pageerror", (error) => consoleMessages.push(error.message));
  page.on("request", (request) => urls.push(request.url()));
  let authenticated = false;
  let salary = null;
  const mutations = [];
  await page.route("https://api.example.test/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET") mutations.push(path);
    if (path === "/config") return json(route, config);
    if (path === "/auth/request-code") {
      expect(request.postDataJSON()).toEqual({ email: canary });
      return json(route, { challenge_id: "q".repeat(43) }, 202);
    }
    if (path === "/auth/verify-code") {
      expect(request.postDataJSON()).toEqual({ email: canary, challenge_id: "q".repeat(43), code: "741852" });
      authenticated = true;
      return json(route, { has_salary: false });
    }
    if (path === "/auth/logout") { authenticated = false; return json(route, { message: "Sesión cerrada" }); }
    if (!authenticated) return json(route, { detail: "No autenticado" }, 401);
    if (path === "/me/salary") {
      if (request.method() === "PUT") {
        salary = request.postDataJSON();
        expect(salary.consent_accepted).toBe(true);
      }
      return json(route, salary);
    }
    if (path === "/salaries/search") return json(route, salaryPage);
    if (path === "/metrics/average-by-category") return json(route, [{ category: "A2", average_gross_salary: 60000, percentile_gross_salary: 60000, count: 5 }]);
    if (path === "/me/role-options") return json(route, { roles: ["Tester"] });
    return json(route, {}, 404);
  });
  await page.goto("./");
  await page.getByLabel("Correo electrónico").fill(canary);
  await page.getByRole("button", { name: "Enviar codigo" }).click();
  await expect(page.getByRole("button", { name: "Listado", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Métricas", exact: true })).toBeDisabled();
  await page.getByLabel("Codigo de 6 digitos").fill("741852");
  await page.getByRole("button", { name: "Verificar", exact: true }).click();
  await expect(page.getByLabel("Puesto", { exact: true })).toBeVisible();
  await expect(page.getByLabel(/Nombre visible/)).toHaveCount(0);
  await page.getByLabel("Puesto").fill("Tester");
  await expect(page.locator("#salary-role-options option")).toHaveAttribute("value", "Tester");
  await page.getByLabel("Categoría actual").selectOption("A2");
  await page.getByLabel(/Salario bruto anual/).fill("60000");
  await page.getByRole("checkbox", { name: /He leído el aviso/ }).check();
  await page.getByRole("button", { name: "Guardar y ver listado" }).click();
  await expect(page.getByRole("cell", { name: "Tester" })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  const headers = page.locator(".salary-list-table th");
  const columnWidths = () => headers.evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().width));
  const normalWidths = await columnWidths();
  await page.getByRole("button", { name: "Ampliar a pantalla completa" }).click();
  await expect.poll(async () => (await columnWidths()).every((width, index) => width > normalWidths[index])).toBe(true);
  await expect(page.getByRole("button", { name: /CSV/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Métricas", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Salario medio por categoria" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Salir", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Salario", exact: true }).click();
  await page.reload();
  await expect(page.getByLabel("Puesto")).toHaveValue("Tester");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
  await expect(page.getByLabel("Correo electrónico")).toBeVisible();
  await expect(page.getByLabel("Correo electrónico")).toBeEmpty();
  const storage = await page.evaluate(async () => ({
    local: Object.entries(localStorage), session: Object.entries(sessionStorage), cookies: document.cookie,
    databases: await indexedDB.databases(), caches: await caches.keys(),
  }));
  expect(storage).toEqual({ local: [], session: [], cookies: "", databases: [], caches: [] });
  expect(consoleMessages.join("\n")).not.toContain(canary);
  expect(decodeURIComponent(urls.join("\n"))).not.toContain(canary);
  expect(mutations).toEqual(["/auth/request-code", "/auth/verify-code", "/me/salary", "/auth/logout"]);
});

test("mail failure stays on the email form without persisting or logging the address", async ({ page }) => {
  await configureApi(page);
  const canary = "mail-failure-private@telefonica.com";
  const logs = [];
  page.on("console", (message) => logs.push(message.text()));
  page.on("pageerror", (error) => logs.push(error.message));
  await page.route("https://api.example.test/**", (route) => {
    if (route.request().url().endsWith("/config")) return json(route, config);
    if (route.request().url().endsWith("/auth/request-code")) {
      return json(route, { code: "MAIL_UNAVAILABLE", detail: "Envío de correo no disponible. Inténtalo de nuevo más tarde." }, 503);
    }
    return json(route, {}, 401);
  });
  await page.goto("./");
  await page.getByLabel("Correo electrónico").fill(canary);
  await page.getByRole("button", { name: "Enviar codigo" }).click();
  await expect(page.getByRole("alert")).toHaveText("Envío de correo no disponible. Inténtalo de nuevo más tarde.");
  await expect(page.getByLabel("Correo electrónico")).toHaveValue(canary);
  await expect(page.getByLabel("Codigo de 6 digitos")).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Correo electrónico")).toBeEmpty();
  expect(logs.join("\n")).not.toContain(canary);
});

test("listing applies filters, resets pagination, and recovers from a scoped error", async ({ page }) => {
  await configureApi(page);
  const queries = [];
  let failNext = true;
  await page.route("https://api.example.test/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/config") return json(route, config);
    if (url.pathname === "/me/salary") return json(route, entry);
    if (url.pathname !== "/salaries/search") return json(route, {}, 404);
    queries.push(Object.fromEntries(url.searchParams));
    if (failNext) { failNext = false; return json(route, { detail: "Listado temporalmente no disponible" }, 503); }
    const number = Number(url.searchParams.get("page"));
    const size = Number(url.searchParams.get("page_size"));
    const filtered = url.searchParams.has("role") && url.searchParams.has("category");
    return json(route, { ...salaryPage, page: number, page_size: size, total: filtered ? 0 : 26,
      total_pages: filtered ? 1 : Math.ceil(26 / size), items: filtered ? [] : [{ ...entry, role: `Puesto ${number}` }],
      filter_options: { categories: ["A2"], roles: ["Tester"] } });
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Listado", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No se pudo cargar el listado" })).toBeVisible();
  await page.getByRole("button", { name: "Reintentar", exact: true }).click();
  await expect(page.getByRole("cell", { name: "Puesto 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Anterior" })).toBeDisabled();
  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(page.getByRole("cell", { name: "Puesto 2" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Siguiente" })).toBeDisabled();
  await page.getByLabel("Resultados por pagina").selectOption("10");
  await expect(page.getByText("Pagina 1 de 3")).toBeVisible();
  const filterBox = page.locator('[aria-label="Filtros del listado"]');
  await filterBox.getByLabel("Categoría actual").selectOption("A2");
  await filterBox.getByLabel("Puesto").selectOption("Tester");
  await expect(page.getByText(/No hay salarios que coincidan/)).toBeVisible();
  expect(queries.at(-1)).toMatchObject({ page: "1", page_size: "10", category: "A2", role: "Tester" });
});

test("an existing salary can be edited and clears the optional category", async ({ page }) => {
  await configureApi(page);
  let stored = { ...entry, functional_category: "A2" };
  const writes = [];
  await page.route("https://api.example.test/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/config") return json(route, config);
    if (path === "/me/salary") {
      if (request.method() === "PUT") {
        const { consent_accepted, consent_version, ...fields } = request.postDataJSON();
        writes.push({ consent_accepted, consent_version });
        stored = fields;
      }
      return json(route, stored);
    }
    if (path === "/salaries/search") return json(route, { ...salaryPage, items: [stored] });
    return json(route, {}, 404);
  });
  await page.goto("./");
  await expect(page.getByLabel("Puesto")).toHaveValue("Tester");
  await page.getByLabel("Categoría según responsabilidades", { exact: true }).selectOption("");
  await page.getByLabel("Puesto").fill("QA lead");
  await page.getByRole("checkbox", { name: /He leído el aviso/ }).check();
  await page.getByRole("button", { name: "Guardar y ver listado" }).click();
  await expect(page.getByRole("cell", { name: "QA lead" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "No indicada" })).toBeVisible();
  expect(writes).toEqual([{ consent_accepted: true, consent_version: config.consent_version }]);
  expect(stored).toEqual({ ...entry, role: "QA lead", functional_category: null });
});

test("an expired session clears private content and sends the user back to login", async ({ page }) => {
  await configureApi(page);
  await page.route("https://api.example.test/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/config") return json(route, config);
    if (path === "/me/salary") return json(route, entry);
    return json(route, { detail: "Sesión caducada" }, 401);
  });
  await page.goto("./");
  await expect(page.getByLabel("Puesto")).toHaveValue("Tester");
  await page.getByRole("button", { name: "Métricas", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("La sesión ha caducado. Vuelve a entrar.");
  await expect(page.getByLabel("Correo electrónico")).toHaveValue("");
  await expect(page.getByLabel("Puesto")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Listado", exact: true })).toBeDisabled();
});
