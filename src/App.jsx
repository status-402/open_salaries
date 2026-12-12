import React, { useEffect, useRef, useState } from "react";

import { ApiUnavailableError, isApiUnavailableError, requestApi } from "./apiClient.js";

const defaultConfig = {
  supported_categories: ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "B4", "C1", "C2", "Otros"],
  allowed_email_domain: "telefonica.com",
  metrics_min_group_size: 5,
  metrics_percentile: 50,
  min_gross_salary: 12000,
};
const emptySalary = {
  role: "",
  category: "",
  functional_category: "",
  gross_salary: "",
};
const emptyFilters = { category: "", role: "" };
const defaultPageSize = 25;
const pageSizeOptions = [10, 25, 50, 100];
const defaultFilterOptions = {
  categories: [],
  roles: [],
};
const defaultSalaryPage = {
  items: [],
  total: 0,
  page: 1,
  page_size: defaultPageSize,
  total_pages: 1,
  filter_options: defaultFilterOptions,
};

function formatCurrency(value) {
  return Number(value).toLocaleString("es-ES", { style: "currency", currency: "EUR" });
}

function RequiredText({ children }) {
  return <span className="label-text">{children}</span>;
}

function cleanRole(value) {
  return value.trim().replace(/\s+/gu, " ");
}

function roleKey(value) {
  return cleanRole(value).normalize("NFC").toLocaleLowerCase("es");
}

function EmailPrivacyExplanation() {
  const [animationOpen, setAnimationOpen] = useState(false);

  return (
    <article>
      <h3>Email protegido</h3>
      <p>No guardamos tu dirección de correo en la base de datos. Para reconocer tu cuenta, guardamos un identificador generado a partir de ella con una clave secreta (HMAC). Esto no te hace completamente anónimo.</p>
      <button type="button" className="button ghost privacy-animation-toggle" aria-expanded={animationOpen} aria-controls="privacy-email-animation" onClick={() => setAnimationOpen((open) => !open)}>
        {animationOpen ? "Ocultar explicación animada" : "Ver cómo se protege mi correo"}
      </button>
      <div id="privacy-email-animation" hidden={!animationOpen}>
        {animationOpen && <img className="privacy-animation" src={`${import.meta.env.BASE_URL}privacidad-email.gif`} width="544" height="308" alt="El servidor recibe tu correo y lo transforma en un identificador HMAC. La base de datos guarda el identificador, no la dirección de correo." />}
      </div>
    </article>
  );
}

function ResponsibilitiesCategoryField({ categories, value, onChange }) {
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <div className="responsibilities-field">
      <div className="responsibilities-label">
        <label htmlFor="responsibilities-category">Categoría según responsabilidades</label>
        <button type="button" className="field-help-toggle" aria-label="Ayuda sobre la categoría según responsabilidades" aria-expanded={helpOpen} aria-controls="responsibilities-help" onClick={() => setHelpOpen((open) => !open)}>?</button>
      </div>
      <p className="subtext" id="responsibilities-help" hidden={!helpOpen}>Si crees que las responsabilidades que ya asumes en tu puesto corresponden a otra categoría que la empresa aún no te ha asignado, indícala aquí. Es opcional.</p>
      <select id="responsibilities-category" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">No indicada (opcional)</option>
        {categories.map((category) => <option key={category} value={category}>{category}</option>)}
      </select>
    </div>
  );
}

export function App() {
  const loadingTaskIdRef = useRef(0);
  const pendingCount = useRef(0);
  const sessionNeedsRestore = useRef(false);
  const roleOptionsRequest = useRef(false);
  const [roleOptions, setRoleOptions] = useState(null);
  const [initialized, setInitialized] = useState(false);
  const [step, setStep] = useState("login");
  const [isDataViewExpanded, setIsDataViewExpanded] = useState(false);
  const [config, setConfig] = useState(defaultConfig);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [consent, setConsent] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [hasPublishedSalary, setHasPublishedSalary] = useState(false);
  const [salary, setSalary] = useState(emptySalary);
  const [list, setList] = useState([]);
  const [salaryPage, setSalaryPage] = useState(defaultSalaryPage);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [metrics, setMetrics] = useState([]);
  const [filters, setFilters] = useState(emptyFilters);
  const [status, setScopedStatus] = useState(null);
  const [error, setScopedError] = useState(null);
  const [listError, setListError] = useState("");
  const [metricsError, setMetricsError] = useState("");
  const [apiIssue, setScopedApiIssue] = useState(null);
  const [loadingTasks, setLoadingTasks] = useState([]);
  const [saving, setSaving] = useState(false);

  const busyMessage = loadingTasks.findLast((task) => task.view === step)?.message;
  const isBusy = loadingTasks.length > 0;

  function setStatus(message, view = step) {
    setScopedStatus(message ? { message, view } : null);
  }

  function setError(message, view = step) {
    setScopedError(message ? { message, view } : null);
  }

  function setApiIssue(message) {
    setScopedApiIssue((current) => message ? { message, view: step } : current?.view === step ? null : current);
  }

  async function withApiLoading(message, task) {
    const id = loadingTaskIdRef.current + 1;
    loadingTaskIdRef.current = id;
    pendingCount.current += 1;
    setLoadingTasks((current) => [...current, { id, message, view: step }]);

    try {
      return await task();
    } finally {
      pendingCount.current -= 1;
      setLoadingTasks((current) => current.filter((item) => item.id !== id));
    }
  }

  async function api(path, options = {}, loadingMessage = "Conectando con la API...") {
    return withApiLoading(loadingMessage, async () => {
      const data = await requestApi(path, options);
      setApiIssue("");
      return data;
    });
  }

  function handleApiError(err) {
    if (err.status === 401 && authenticated) {
      clearSession();
      setError("La sesión ha caducado. Vuelve a entrar.", "login");
      return;
    }
    if (err.status === 429) {
      setError("");
      setStatus("");
      showDataView("rateLimited");
      return;
    }
    if (isApiUnavailableError(err)) {
      setApiIssue(err.message);
      setError("");
      return;
    }
    setError(err.message);
  }

  function normalizeSalaryPayload(currentSalary) {
    const role = cleanRole(currentSalary.role);
    const payload = {
      role: roleOptions?.find((option) => roleKey(option) === roleKey(role)) ?? role,
      category: currentSalary.category,
      functional_category: currentSalary.functional_category || null,
      gross_salary: Number(currentSalary.gross_salary),
    };
    payload.consent_accepted = consent;
    payload.consent_version = config.consent_version;
    return payload;
  }

  async function loadRoleOptions() {
    if (roleOptions !== null || roleOptionsRequest.current) return;
    roleOptionsRequest.current = true;
    try {
      const data = await api("/me/role-options", {}, "Cargando puestos...");
      if (!Array.isArray(data?.roles)) return;
      const names = new Map();
      for (const role of data.roles) {
        if (typeof role === "string" && role.trim() && !names.has(roleKey(role))) names.set(roleKey(role), role);
      }
      setRoleOptions([...names.values()]);
    } catch (err) {
      // Suggestions are optional; a failed catalog request must not block editing.
      if (err.status === 401) handleApiError(err);
    } finally {
      roleOptionsRequest.current = false;
    }
  }

  function salaryFromApi(currentSalary) {
    return {
      role: currentSalary.role ?? "",
      category: currentSalary.category ?? "",
      functional_category: currentSalary.functional_category ?? "",
      gross_salary: String(currentSalary.gross_salary),
    };
  }

  async function loadConfig() {
    const appConfig = await api("/config", {}, "Cargando configuracion...");
    if (!appConfig || !Array.isArray(appConfig.supported_categories) || !appConfig.supported_categories.length || !appConfig.supported_categories.every((item) => typeof item === "string") ||
        !Number.isFinite(appConfig.min_gross_salary)) {
      throw new ApiUnavailableError("La configuración recibida de la API no es válida.", { code: "API_INVALID_RESPONSE" });
    }
    setConfig({ ...defaultConfig, ...appConfig });
  }

  async function loadMySalary(message = "Cargando tu salario...") {
    const currentSalary = await api("/me/salary", {}, message);
    setAuthenticated(true);
    setHasPublishedSalary(currentSalary !== null);
    if (currentSalary) {
      setSalary(salaryFromApi(currentSalary));
    }
  }

  async function restoreSession() {
    await loadMySalary("Restaurando sesion...");
    setStep((current) => current === "about" ? current : "salary");
  }

  function buildSalariesSearchPath(nextPage, nextFilters, nextPageSize) {
    const params = new URLSearchParams({ page: String(nextPage), page_size: String(nextPageSize) });
    if (nextFilters.category) params.set("category", nextFilters.category);
    if (nextFilters.role) params.set("role", nextFilters.role);
    return `/salaries/search?${params.toString()}`;
  }

  async function fetchSalaryPage(nextPage, nextFilters, nextPageSize, loadingMessage = "Cargando listado...") {
    return api(buildSalariesSearchPath(nextPage, nextFilters, nextPageSize), {}, loadingMessage);
  }

  function showDataView(view) {
    setStep((current) => current === "about" && step !== "about" ? current : view);
  }

  async function loadSalaries(nextPage = salaryPage.page, nextFilters = filters, nextPageSize = pageSize) {
    setListError("");
    try {
      const salaries = await fetchSalaryPage(nextPage, nextFilters, nextPageSize);
      setList(salaries.items);
      setSalaryPage(salaries);
      setPageSize(salaries.page_size);
      showDataView("list");
    } catch (err) {
      if (err.status === 429 || err.status === 401) {
        handleApiError(err);
        return;
      }
      setList([]);
      setSalaryPage(defaultSalaryPage);
      showDataView("list");
      setListError(`No se pudo cargar el listado. ${err.message}`);
    }
  }

  async function loadMetrics() {
    setMetricsError("");
    try {
      const averageByCategory = await api("/metrics/average-by-category", {}, "Calculando metricas...");
      setMetrics(averageByCategory);
      showDataView("metrics");
    } catch (err) {
      if (err.status === 429 || err.status === 401) {
        handleApiError(err);
        return;
      }
      setMetrics([]);
      showDataView("metrics");
      setMetricsError(`No se pudieron calcular las metricas. ${err.message}`);
    }
  }

  async function connect() {
    if (pendingCount.current) return;
    setError("");
    try {
      await withApiLoading("Conectando con la API...", async () => {
        if (!initialized) await loadConfig();
        if (!initialized || sessionNeedsRestore.current) {
          try { await restoreSession(); } catch (err) {
            if (err.status !== 401) throw err;
            if (sessionNeedsRestore.current) throw new Error("El navegador no ha conservado la sesión. Comprueba si está bloqueando las cookies de la API.");
          }
          sessionNeedsRestore.current = false;
          setInitialized(true);
        } else {
          await api("/health", {}, "Comprobando conexión...");
        }
      });
    } catch (err) {
      setApiIssue(err.message);
      handleApiError(err);
    }
  }

  useEffect(() => { connect(); }, []);

  async function handleRequestCode(event) {
    event.preventDefault();
    if (pendingCount.current || !initialized) return;
    setError("");
    setStatus("");
    const address = email.trim();
    if (!/^[^\s@]+@telefonica\.com$/i.test(address)) {
      setError("Usa un email @telefonica.com");
      return;
    }
    const result = await api("/auth/request-code", { method: "POST", body: JSON.stringify({ email: address }) }, "Solicitando código...");
    setChallengeId(result?.challenge_id ?? "");
    setCode("");
    const confirmation = config.auth_mode === "email"
      ? "Te hemos enviado un correo con el código. Revisa tu bandeja de entrada."
      : "Introduce el código de seis dígitos para continuar.";
    setStatus(confirmation, "verify");
    showDataView("verify");
  }

  async function handleVerifyCode(event) {
    event.preventDefault();
    if (pendingCount.current) return;
    setError("");
    await withApiLoading("Verificando codigo...", async () => {
      await api("/auth/verify-code", { method: "POST", body: JSON.stringify({ email, code, ...(challengeId ? { challenge_id: challengeId } : {}) }) }, "Verificando codigo...");
      sessionNeedsRestore.current = true;
      try { await loadMySalary(); } catch (err) {
        if (err.status === 401) {
          throw new Error("El navegador no ha conservado la sesión. Comprueba si está bloqueando las cookies de la API.");
        }
        throw err;
      }
      sessionNeedsRestore.current = false;
      setEmail("");
      setCode("");
      setChallengeId("");
      setStatus("");
      showDataView("salary");
    });
  }

  async function handleSaveSalary(event) {
    event.preventDefault();
    if (pendingCount.current) return;
    setError("");
    if (!consent || !config.consent_version) {
      setError("Debes aceptar la información de privacidad antes de guardar.");
      return;
    }
    if (Number(salary.gross_salary) < config.min_gross_salary) {
      setError(`El salario bruto anual minimo es ${formatCurrency(config.min_gross_salary)}.`);
      return;
    }
    if (!salary.role.trim() || !salary.category) {
      setError("Indica tu puesto y tu categoría actual.");
      return;
    }
    setSaving(true);
    try {
      await withApiLoading("Guardando salario...", async () => {
        const saved = await api("/me/salary", { method: "PUT", body: JSON.stringify(normalizeSalaryPayload(salary)) }, "Guardando salario...");
        setSalary(salaryFromApi(saved));
        setRoleOptions((current) => current && !current.some((role) => roleKey(role) === roleKey(saved.role))
          ? [...current, saved.role]
          : current);
        setHasPublishedSalary(true);
        setStatus("Salario guardado.");
        await loadSalaries(1, filters, pageSize);
      });
    } finally {
      setSaving(false);
    }
  }

  function updateSalary(field, value) {
    setSalary((current) => ({ ...current, [field]: value }));
  }

  function updateFilter(field, value) {
    const nextFilters = { ...filters, [field]: value };
    setFilters(nextFilters);
    loadSalaries(1, nextFilters, pageSize).catch(handleApiError);
  }

  function updatePageSize(value) {
    const nextPageSize = Number(value);
    setPageSize(nextPageSize);
    loadSalaries(1, filters, nextPageSize).catch(handleApiError);
  }

  function changePage(nextPage) {
    const boundedPage = Math.min(Math.max(nextPage, 1), salaryPage.total_pages);
    loadSalaries(boundedPage, filters, pageSize).catch(handleApiError);
  }

  function downloadCsv(items) {
    const rows = [
      ["Empresa", "Categoria asignada", "Categoria segun funciones", "Equipo", "Rol", "Personal externo", "Salario bruto anual", "Bonus %", "Bruto anual total", "Sin revision fuera de ciclo", "Mes ultima revision", "% subida ultima revision", "Genero"],
      ...items.map((item) => [
        item.internal_company,
        item.category ?? "",
        item.functional_category ?? "",
        item.team ?? "",
        item.role ?? "",
        formatYesNo(item.is_external_personnel),
        item.gross_salary,
        item.bonus_percentage,
        item.total_compensation,
        formatYesNo(item.has_never_had_out_of_cycle_review),
        item.last_review_month ?? "",
        item.last_review_raise_percentage ?? "",
        item.gender ?? "",
      ]),
    ];
    const csv = rows.map((row) => row.map(csvEscape).join(",")).join("\n");
    const link = document.createElement("a");
    link.href = `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
    link.download = "open-salaries.csv";
    document.body.append(link);
    link.click();
    link.remove();
  }

  async function exportCsv() {
    if (pendingCount.current) return;
    try {
      await withApiLoading("Preparando CSV...", async () => {
        const firstPage = await fetchSalaryPage(1, filters, 100, "Preparando CSV...");
        const items = [...firstPage.items];
        for (let nextPage = 2; nextPage <= firstPage.total_pages; nextPage += 1) {
          const currentPage = await fetchSalaryPage(nextPage, filters, 100, "Preparando CSV...");
          items.push(...currentPage.items);
        }
        downloadCsv(items);
      });
    } catch (err) {
      if (err.status === 429 || err.status === 401) {
        handleApiError(err);
        return;
      }
      setListError(`No se pudo preparar el CSV. ${err.message}`);
    }
  }

  async function logout() {
    if (pendingCount.current) return;
    try {
      await api("/auth/logout", { method: "POST", body: JSON.stringify({}) }, "Cerrando sesion...");
    } catch (err) {
      handleApiError(err);
      return;
    }
    clearSession();
  }

  function clearSession() {
    setStep((current) => current === "about" ? current : "login");
    setIsDataViewExpanded(false);
    sessionNeedsRestore.current = false;
    setCode("");
    setEmail("");
    setChallengeId("");
    setConsent(false);
    setAuthenticated(false);
    setHasPublishedSalary(false);
    setSalary(emptySalary);
    setRoleOptions(null);
    setList([]);
    setSalaryPage(defaultSalaryPage);
    setPageSize(defaultPageSize);
    setMetrics([]);
    setFilters(emptyFilters);
    setStatus("");
    setError("");
    setScopedApiIssue(null);
    setListError("");
    setMetricsError("");
  }

  function showAboutPage() {
    setStep("about");
  }

  const filterOptions = salaryPage.filter_options ?? defaultFilterOptions;
  const firstVisibleResult = salaryPage.total === 0 ? 0 : (salaryPage.page - 1) * salaryPage.page_size + 1;
  const lastVisibleResult = Math.min(salaryPage.page * salaryPage.page_size, salaryPage.total);
  const maxMetricAverage = metrics.reduce((maxValue, item) => Math.max(maxValue, Number(item.average_gross_salary)), 0);
  const canExpandView = step === "list" || step === "metrics";
  const isWideView = canExpandView && isDataViewExpanded;
  const layoutAction = isWideView ? "Volver al tamaño normal" : "Ampliar a pantalla completa";
  const isDemo = config.auth_mode !== "email";
  const canBrowse = authenticated && hasPublishedSalary;
  const navigation = [
    ["salary", "Salario", authenticated, () => setStep("salary")],
    ["list", "Listado", canBrowse, () => loadSalaries()],
    ["metrics", "Métricas", canBrowse, loadMetrics],
    ["about", "Privacidad", true, showAboutPage],
  ];

  return (
    <div className="app-layout">
      {isDemo && <aside className="demo-banner" aria-label="Aviso de demostración"><strong>DEMO · No introduzcas datos reales</strong><p>No se envían correos en modo demo.</p></aside>}
    <main className={isWideView ? "mistica-shell wide-view" : "mistica-shell"}>
      <section className="mistica-hero" aria-hidden={isWideView || undefined}>
        <div className="mistica-hero-content">
          <p className="eyebrow">Transparencia salarial</p>
          <h1>Open Salaries</h1>
          <p>Publica tu salario y consulta datos agregados y filtrables de otras personas participantes.</p>
        </div>
      </section>

      <section className="mistica-panel">
        <nav className="tabs" aria-label="Estado del flujo">
          {step === "about" && !authenticated ? (
            <button type="button" disabled={isBusy} onClick={() => {
              setCode("");
              setChallengeId("");
              setError("");
              setStatus("");
              setStep("login");
            }}>Email</button>
          ) : <span className={step === "login" ? "active" : ""} aria-current={step === "login" ? "step" : undefined}>Email</span>}
          <span className={step === "verify" ? "active" : ""} aria-current={step === "verify" ? "step" : undefined}>Código</span>
          {navigation.map(([key, label, enabled, action]) => (
            <button type="button" key={key} className={step === key ? "active" : ""} aria-current={step === key ? "page" : undefined} disabled={!enabled || (key !== "about" && isBusy)} onClick={() => { if (step !== key) action(); }}>{label}</button>
          ))}
        </nav>
        {canExpandView && (
          <div className="view-layout-actions">
            <button type="button" className="button secondary view-layout-toggle" aria-label={layoutAction} title={layoutAction} onClick={() => setIsDataViewExpanded((expanded) => !expanded)}>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d={isWideView ? "M3 9h6V3m12 6h-6V3M3 15h6v6m12-6h-6v6" : "M9 3H3v6m12-6h6v6M9 21H3v-6m12 6h6v-6"} />
              </svg>
            </button>
          </div>
        )}

        {busyMessage && <p className="loading" role="status" aria-live="polite"><span className="spinner" aria-hidden="true" />{busyMessage}</p>}
        {apiIssue?.view === step && <div className="state-card api-status" role="alert"><h2>API no disponible</h2><p>{apiIssue.message}</p><p>La web sigue disponible. Tus datos del formulario se conservan mientras mantengas esta página abierta.</p><button className="button secondary" type="button" disabled={isBusy} onClick={connect}>Reintentar conexión</button></div>}
        {status?.view === step && <p className="notice">{status.message}</p>}
        {error?.view === step && <p className="error" role="alert">{error.message}</p>}

        {step === "about" && (
          <div className="view-stack">
            <header className="section-header">
              <h2>Como funciona y privacidad</h2>
              <p>Publica solo datos que quieras compartir con todas las personas que tambien hayan publicado su salario.</p>
            </header>
            <div className="info-grid">
              <article><h3>Acceso</h3><p>El acceso se limita a direcciones @telefonica.com. Cuando se envía un código por correo, el proveedor recibe la dirección para entregarlo.</p></article>
              <EmailPrivacyExplanation />
              <article><h3>Datos compartidos</h3><p>Quienes publican ven tu puesto, categoría actual, categoría según responsabilidades si la indicas y salario bruto anual. No se muestra tu email ni se pide tu nombre, pero la combinación de datos podría identificarte. No incluyas nombres ni contactos en el puesto.</p></article>
              <article><h3>Edición y sesión</h3><p>Puedes editar lo que has publicado. Cerrar sesión no retira tu publicación.</p></article>
            </div>
          </div>
        )}

        {step === "login" && (
          <form className="form" onSubmit={(event) => handleRequestCode(event).catch(handleApiError)}>
            <p className="required-note"><span aria-hidden="true">*</span> Campos obligatorios</p>
            <label className="required-field"><RequiredText>Email corporativo</RequiredText><input type="email" maxLength={254} autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
            <button type="submit" className="button primary" disabled={isBusy || !initialized}>Enviar codigo</button>
          </form>
        )}

        {step === "verify" && (
          <form className="form" onSubmit={(event) => handleVerifyCode(event).catch(handleApiError)}>
            <p className="required-note"><span aria-hidden="true">*</span> Campos obligatorios</p>
            <label className="required-field"><RequiredText>Codigo de {config.code_length ?? 6} digitos</RequiredText><input inputMode="numeric" autoComplete="one-time-code" maxLength={config.code_length ?? 6} pattern={`[0-9]{${config.code_length ?? 6}}`} value={code} onChange={(event) => setCode(event.target.value)} required /></label>
            <div className="actions"><button type="submit" className="button primary" disabled={isBusy}>Verificar</button><button type="button" className="button secondary" onClick={() => setStep("login")} disabled={isBusy}>Cambiar email</button></div>
          </form>
        )}

        {step === "salary" && (
          <form className="form grid" onSubmit={(event) => handleSaveSalary(event).catch(handleApiError)}>
            <p className="required-note wide"><span aria-hidden="true">*</span> Campos obligatorios</p>
            <p className="privacy-warning wide">Quienes también hayan publicado podrán ver los datos de este formulario, pero no tu email. No incluyas tu nombre ni datos de contacto: la información compartida podría identificarte.</p>
            <label className="required-field"><RequiredText>Puesto</RequiredText><input maxLength={80} list="salary-role-options" placeholder="Busca o escribe un puesto" autoComplete="off" value={salary.role} onFocus={loadRoleOptions} onChange={(event) => updateSalary("role", event.target.value)} required /></label>
            <datalist id="salary-role-options">{roleOptions?.map((role) => <option key={role} value={role} />)}</datalist>
            <label className="required-field"><RequiredText>Categoría actual</RequiredText><select value={salary.category} onChange={(event) => updateSalary("category", event.target.value)} required><option value="" disabled>Selecciona categoría</option>{config.supported_categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
            <ResponsibilitiesCategoryField categories={config.supported_categories} value={salary.functional_category} onChange={(value) => updateSalary("functional_category", value)} />
            <label className="required-field"><RequiredText>Salario bruto anual</RequiredText><span className="subtext">Minimo: {formatCurrency(config.min_gross_salary)}</span><input type="number" min="0" step="0.01" value={salary.gross_salary} onChange={(event) => updateSalary("gross_salary", event.target.value)} required /></label>
            <label className="checkbox-label wide"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} required />He leído el aviso y acepto compartir estos datos con quienes publiquen su salario.</label>
            <div className="actions"><button type="submit" className="button primary" disabled={saving || isBusy}>{saving ? "Guardando..." : "Guardar y ver listado"}</button><button type="button" className="button ghost" onClick={logout} disabled={isBusy}>Salir</button></div>
          </form>
        )}

        {step === "list" && (
          <div className="view-stack">
            <div className="filters" aria-label="Filtros del listado">
              <label>Categoría actual<select value={filters.category} onChange={(event) => updateFilter("category", event.target.value)} disabled={isBusy}><option value="">Todas</option>{filterOptions.categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
              <label>Puesto<select value={filters.role} onChange={(event) => updateFilter("role", event.target.value)} disabled={isBusy}><option value="">Todos</option>{filterOptions.roles.map((role) => <option key={role} value={role}>{role}</option>)}</select></label>
            </div>
            <p className="result-count">Mostrando {firstVisibleResult}-{lastVisibleResult} de {salaryPage.total} registros filtrados.</p>
            {listError && <div className="state-card error-card" role="alert"><h2>No se pudo cargar el listado</h2><p>{listError}</p><button type="button" className="button primary" onClick={() => loadSalaries(1, filters, pageSize)} disabled={isBusy}>Reintentar</button></div>}
            {!listError && salaryPage.total === 0 && <p className="empty-state">No hay salarios que coincidan con los filtros actuales.</p>}
            {!listError && salaryPage.total > 0 && (
              <div className="table-wrap">
                <table className="salary-list-table">
                  <thead><tr>
                    <th scope="col">Puesto</th>
                    <th scope="col" className="salary-list-amount">Salario bruto anual</th>
                    <th scope="col" className="salary-list-category">Categoría actual</th>
                    <th scope="col" className="salary-list-category">Categoría según responsabilidades</th>
                  </tr></thead>
                  <tbody>{list.map((item, index) => <tr key={index}>
                    <td>{item.role}</td>
                    <td className="salary-list-amount">{formatCurrency(item.gross_salary)}</td>
                    <td className="salary-list-category">{item.category}</td>
                    <td className="salary-list-category">{item.functional_category ?? "No indicada"}</td>
                  </tr>)}</tbody>
                </table>
              </div>
            )}
            <div className="pagination">
              <label>Resultados por pagina<select value={pageSize} onChange={(event) => updatePageSize(event.target.value)} disabled={isBusy}>{pageSizeOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
              <div className="page-controls" aria-label="Paginacion del listado"><button type="button" className="button secondary" onClick={() => changePage(salaryPage.page - 1)} disabled={isBusy || salaryPage.page <= 1}>Anterior</button><span>Pagina {salaryPage.page} de {salaryPage.total_pages}</span><button type="button" className="button secondary" onClick={() => changePage(salaryPage.page + 1)} disabled={isBusy || salaryPage.page >= salaryPage.total_pages}>Siguiente</button></div>
            </div>
          </div>
        )}

        {step === "metrics" && (
          <div className="view-stack">
            <header className="section-header"><h2>Salario medio por categoria</h2><p>Salario bruto anual por categoría actual. Solo se muestran categorías con al menos {config.metrics_min_group_size} publicaciones. Percentil: P{config.metrics_percentile}. Importes redondeados a centenas.</p></header>
            {metricsError && <div className="state-card error-card" role="alert"><h2>No se pudieron cargar las metricas</h2><p>{metricsError}</p><button type="button" className="button primary" onClick={() => loadMetrics()} disabled={isBusy}>Reintentar</button></div>}
            {!metricsError && metrics.length === 0 && <p className="empty-state">Todavía no hay ninguna categoría que alcance el umbral mínimo.</p>}
            {!metricsError && metrics.length > 0 && <><div className="bar-chart" aria-label="Grafica de salario medio por categoria">{metrics.map((item) => { const width = maxMetricAverage ? Math.max(8, (Number(item.average_gross_salary) / maxMetricAverage) * 100) : 0; return <div className="bar-row" key={item.category}><span className="bar-label">{item.category}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${width}%` }}>{formatCurrency(item.average_gross_salary)}</div></div><span>{item.count}</span></div>; })}</div><div className="table-wrap"><table><thead><tr><th>Categoria</th><th>Salario medio</th><th>P{config.metrics_percentile}</th><th>Respuestas</th></tr></thead><tbody>{metrics.map((item) => <tr key={item.category}><td>{item.category}</td><td>{formatCurrency(item.average_gross_salary)}</td><td>{formatCurrency(item.percentile_gross_salary)}</td><td>{item.count}</td></tr>)}</tbody></table></div></>}
          </div>
        )}

        {step === "rateLimited" && <div className="state-card"><h2>Intentalo mas tarde</h2><p>Llevas muchos intentos en poco tiempo.</p><button type="button" className="button primary" onClick={() => setStep("login")}>Volver al inicio</button></div>}
      </section>
    </main>
    </div>
  );
}
