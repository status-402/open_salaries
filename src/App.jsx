import React, { useEffect, useRef, useState } from "react";

import { ApiUnavailableError, isApiUnavailableError, requestApi } from "./apiClient.js";

const defaultConfig = {
  supported_companies: ["TID"],
  supported_categories: ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "B4", "C1", "C2"],
  gender_field_enabled: false,
  gender_options: ["hombre", "mujer", "otros"],
  metrics_min_group_size: 3,
  metrics_percentile: 50,
  min_gross_salary: 12000,
};
const emptySalary = {
  internal_company: "",
  team: "",
  role: "",
  category: "",
  functional_category: "",
  gross_salary: "",
  bonus_percentage: "",
  total_compensation: "",
  has_never_had_out_of_cycle_review: false,
  last_review_month: "",
  last_review_raise_percentage: "",
  is_external_personnel: false,
  gender: "",
};
const emptyFilters = { company: "", category: "", team: "", role: "", external: "" };
const emptyFilterValue = "__empty__";
const defaultPageSize = 25;
const pageSizeOptions = [10, 25, 50, 100];
const defaultFilterOptions = {
  companies: [],
  categories: [],
  has_empty_category: false,
  teams: [],
  has_empty_team: false,
  roles: [],
  has_empty_role: false,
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

function formatPercentage(value) {
  if (value === null || value === undefined || value === "") return "No indicado";
  return `${Number(value).toLocaleString("es-ES", { maximumFractionDigits: 2 })}%`;
}

function formatOptional(value, fallback = "No indicado") {
  return value || fallback;
}

function formatYesNo(value) {
  return value ? "Si" : "No";
}

function csvEscape(value) {
  const raw = value === null || value === undefined ? "" : String(value);
  const text = /^[\s]*[=+@-]|^[\t\r\n]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function getCurrentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function isFutureMonth(value) {
  return value && value > getCurrentMonth();
}

function RequiredText({ children }) {
  return <span className="label-text">{children}</span>;
}

export function App() {
  const loadingTaskIdRef = useRef(0);
  const pendingCount = useRef(0);
  const sessionNeedsRestore = useRef(false);
  const [initialized, setInitialized] = useState(false);
  const [step, setStep] = useState("login");
  const [returnStep, setReturnStep] = useState("login");
  const [config, setConfig] = useState(defaultConfig);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [consent, setConsent] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [salary, setSalary] = useState(emptySalary);
  const [list, setList] = useState([]);
  const [salaryPage, setSalaryPage] = useState(defaultSalaryPage);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [metrics, setMetrics] = useState([]);
  const [filters, setFilters] = useState(emptyFilters);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [listError, setListError] = useState("");
  const [metricsError, setMetricsError] = useState("");
  const [apiIssue, setApiIssue] = useState("");
  const [loadingTasks, setLoadingTasks] = useState([]);
  const [saving, setSaving] = useState(false);
  const [totalTouched, setTotalTouched] = useState(false);

  const busyMessage = loadingTasks.at(-1)?.message ?? "";
  const isBusy = loadingTasks.length > 0;

  async function withApiLoading(message, task) {
    const id = loadingTaskIdRef.current + 1;
    loadingTaskIdRef.current = id;
    pendingCount.current += 1;
    setLoadingTasks((current) => [...current, { id, message }]);

    try {
      const result = await task();
      return result;
    } catch (err) {
      if (isApiUnavailableError(err)) {
        setApiIssue(err.message);
      }
      throw err;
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
    if (err.status === 401 && !["login", "verify"].includes(step)) {
      clearSession();
      setError("La sesión ha caducado. Vuelve a entrar.");
      return;
    }
    if (err.status === 429) {
      setError("");
      setStatus("");
      setStep("rateLimited");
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
    const payload = {
      internal_company: currentSalary.internal_company,
      team: currentSalary.team || null,
      role: currentSalary.role || null,
      category: currentSalary.is_external_personnel ? null : currentSalary.category,
      functional_category: currentSalary.functional_category || null,
      gross_salary: Number(currentSalary.gross_salary),
      bonus_percentage: Number(currentSalary.bonus_percentage),
      total_compensation: Number(currentSalary.total_compensation),
      has_never_had_out_of_cycle_review: Boolean(currentSalary.has_never_had_out_of_cycle_review),
      last_review_month: currentSalary.has_never_had_out_of_cycle_review ? null : currentSalary.last_review_month || null,
      last_review_raise_percentage:
        currentSalary.has_never_had_out_of_cycle_review || currentSalary.last_review_raise_percentage === ""
          ? null
          : Number(currentSalary.last_review_raise_percentage),
      is_external_personnel: Boolean(currentSalary.is_external_personnel),
    };
    if (config.gender_field_enabled) payload.gender = currentSalary.gender || null;
    if (config.consent_version) payload.consent_version = consent ? config.consent_version : "";
    return payload;
  }

  function salaryFromApi(currentSalary) {
    return {
      ...emptySalary,
      ...currentSalary,
      team: currentSalary.team ?? "",
      role: currentSalary.role ?? "",
      category: currentSalary.category ?? "",
      functional_category: currentSalary.functional_category ?? "",
      gross_salary: String(currentSalary.gross_salary),
      bonus_percentage: String(currentSalary.bonus_percentage),
      total_compensation: String(currentSalary.total_compensation),
      has_never_had_out_of_cycle_review: Boolean(currentSalary.has_never_had_out_of_cycle_review),
      last_review_month: currentSalary.last_review_month ?? "",
      last_review_raise_percentage:
        currentSalary.last_review_raise_percentage === null || currentSalary.last_review_raise_percentage === undefined
          ? ""
          : String(currentSalary.last_review_raise_percentage),
      is_external_personnel: Boolean(currentSalary.is_external_personnel),
      gender: currentSalary.gender ?? "",
    };
  }

  async function loadConfig() {
    const appConfig = await api("/config", {}, "Cargando configuracion...");
    if (!appConfig || !Array.isArray(appConfig.supported_companies) || !appConfig.supported_companies.length ||
        !appConfig.supported_companies.every((item) => typeof item === "string") ||
        !Array.isArray(appConfig.supported_categories) || !appConfig.supported_categories.every((item) => typeof item === "string") ||
        !Number.isFinite(appConfig.min_gross_salary)) {
      throw new ApiUnavailableError("La configuración recibida de la API no es válida.", { code: "API_INVALID_RESPONSE" });
    }
    setConfig(appConfig);
    if (appConfig.supported_companies.length === 1) {
      setSalary((current) => ({ ...current, internal_company: current.internal_company || appConfig.supported_companies[0] }));
    }
  }

  async function loadMySalary() {
    const currentSalary = await api("/me/salary", {}, "Cargando tu salario...");
    if (currentSalary) {
      setSalary(salaryFromApi(currentSalary));
      setTotalTouched(true);
    }
  }

  async function restoreSession() {
    const currentSalary = await api("/me/salary", {}, "Restaurando sesion...");
    if (currentSalary) {
      setSalary(salaryFromApi(currentSalary));
      setTotalTouched(true);
    }
    setStep((current) => current === "about" ? current : "salary");
    setReturnStep("salary");
  }

  function buildSalariesSearchPath(nextPage, nextFilters, nextPageSize) {
    const params = new URLSearchParams({ page: String(nextPage), page_size: String(nextPageSize) });
    if (nextFilters.company) params.set("internal_company", nextFilters.company);
    if (nextFilters.category) params.set("category", nextFilters.category);
    if (nextFilters.team) params.set("team", nextFilters.team);
    if (nextFilters.role) params.set("role", nextFilters.role);
    if (nextFilters.external) params.set("external", nextFilters.external);
    return `/salaries/search?${params.toString()}`;
  }

  async function fetchSalaryPage(nextPage, nextFilters, nextPageSize, loadingMessage = "Cargando listado...") {
    return api(buildSalariesSearchPath(nextPage, nextFilters, nextPageSize), {}, loadingMessage);
  }

  async function loadSalaries(nextPage = salaryPage.page, nextFilters = filters, nextPageSize = pageSize) {
    setListError("");
    try {
      const salaries = await fetchSalaryPage(nextPage, nextFilters, nextPageSize);
      setList(salaries.items);
      setSalaryPage(salaries);
      setPageSize(salaries.page_size);
      setStep("list");
    } catch (err) {
      if (err.status === 429 || err.status === 401) {
        handleApiError(err);
        return;
      }
      setList([]);
      setSalaryPage(defaultSalaryPage);
      setStep("list");
      setListError(`No se pudo cargar el listado. ${err.message}`);
    }
  }

  async function loadMetrics() {
    setMetricsError("");
    try {
      const averageByCategory = await api("/metrics/average-by-category", {}, "Calculando metricas...");
      setMetrics(averageByCategory);
      setStep("metrics");
    } catch (err) {
      if (err.status === 429 || err.status === 401) {
        handleApiError(err);
        return;
      }
      setMetrics([]);
      setStep("metrics");
      setMetricsError(`No se pudieron calcular las metricas. ${err.message}`);
    }
  }

  async function connect() {
    if (pendingCount.current) return;
    setError("");
    try {
      await withApiLoading("Conectando con la API...", async () => {
        await loadConfig();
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

  useEffect(() => {
    if (totalTouched) return;
    const gross = Number(salary.gross_salary);
    const bonus = Number(salary.bonus_percentage);
    if (!Number.isFinite(gross) || !Number.isFinite(bonus)) return;
    const total = gross * (1 + bonus / 100);
    setSalary((current) => ({ ...current, total_compensation: total ? total.toFixed(2) : "" }));
  }, [salary.gross_salary, salary.bonus_percentage, totalTouched]);

  async function handleRequestCode(event) {
    event.preventDefault();
    if (pendingCount.current || !initialized) return;
    setError("");
    setStatus("");
    const result = await api("/auth/request-code", { method: "POST", body: JSON.stringify({ email }) }, "Enviando codigo...");
    if (result?.mode === "poc") {
      setStatus(result.message);
      return;
    }
    setChallengeId(result?.challenge_id ?? "");
    setCode("");
    setStatus(result?.message ?? "Codigo enviado. Revisa tu correo.");
    setStep("verify");
  }

  async function handleVerifyCode(event) {
    event.preventDefault();
    if (pendingCount.current) return;
    setError("");
    await withApiLoading("Verificando codigo...", async () => {
      const data = await api("/auth/verify-code", { method: "POST", body: JSON.stringify({ email, code, ...(challengeId ? { challenge_id: challengeId } : {}) }) }, "Verificando codigo...");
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
      setStatus(config.auth_mode === "demo" ? "Sesión de prueba iniciada. Usa únicamente datos ficticios." : data.has_salary ? "Acceso verificado. Puedes editar tu salario." : "Acceso verificado.");
      setStep("salary");
      setReturnStep("salary");
    });
  }

  async function handleSaveSalary(event) {
    event.preventDefault();
    if (pendingCount.current) return;
    setError("");
    if (config.consent_version && !consent) {
      setError("Debes aceptar la información de privacidad antes de guardar.");
      return;
    }
    if (Number(salary.gross_salary) < config.min_gross_salary) {
      setError(`El salario bruto anual minimo es ${formatCurrency(config.min_gross_salary)}.`);
      return;
    }
    if (!salary.is_external_personnel && !salary.category) {
      setError("La categoria es obligatoria para personal interno.");
      return;
    }
    if (!salary.has_never_had_out_of_cycle_review && isFutureMonth(salary.last_review_month)) {
      setError("La ultima revision no puede ser posterior al mes en curso.");
      return;
    }
    setSaving(true);
    try {
      await withApiLoading("Guardando salario...", async () => {
        const saved = await api("/me/salary", { method: "PUT", body: JSON.stringify(normalizeSalaryPayload(salary)) }, "Guardando salario...");
        setSalary(salaryFromApi(saved));
        setStatus("Salario guardado.");
        if (config.share_individual_salaries === false) await loadMetrics();
        else await loadSalaries(1, filters, pageSize);
      });
    } finally {
      setSaving(false);
    }
  }

  function updateSalary(field, value) {
    if (field === "total_compensation") setTotalTouched(true);
    if (field === "has_never_had_out_of_cycle_review") {
      setError("");
      setSalary((current) => ({
        ...current,
        has_never_had_out_of_cycle_review: value,
        ...(value ? { last_review_month: "", last_review_raise_percentage: "" } : {}),
      }));
      return;
    }
    if (field === "is_external_personnel") {
      setSalary((current) => ({ ...current, is_external_personnel: value, ...(value ? { category: "" } : {}) }));
      return;
    }
    if (field === "last_review_month") setError(isFutureMonth(value) ? "La ultima revision no puede ser posterior al mes en curso." : "");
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
      if (err.status === 429) {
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
    setStep("login");
    sessionNeedsRestore.current = false;
    setReturnStep("login");
    setCode("");
    setEmail("");
    setChallengeId("");
    setConsent(false);
    setDeleteConfirm(false);
    setSalary({ ...emptySalary, internal_company: config.supported_companies.length === 1 ? config.supported_companies[0] : "" });
    setList([]);
    setSalaryPage(defaultSalaryPage);
    setPageSize(defaultPageSize);
    setMetrics([]);
    setFilters(emptyFilters);
    setStatus("");
    setError("");
    setListError("");
    setMetricsError("");
  }

  async function deleteAccount() {
    if (pendingCount.current || !deleteConfirm) return;
    try {
      await api("/me/account", { method: "DELETE", body: "{}" }, "Eliminando cuenta y salario...");
      clearSession();
      setStatus("Cuenta y salario eliminados.");
    } catch (err) { handleApiError(err); }
  }

  function showAboutPage() {
    setReturnStep(step === "about" ? returnStep : step);
    setStep("about");
  }

  const currentMonth = getCurrentMonth();
  const filterOptions = salaryPage.filter_options ?? defaultFilterOptions;
  const firstVisibleResult = salaryPage.total === 0 ? 0 : (salaryPage.page - 1) * salaryPage.page_size + 1;
  const lastVisibleResult = Math.min(salaryPage.page * salaryPage.page_size, salaryPage.total);
  const maxMetricAverage = metrics.reduce((maxValue, item) => Math.max(maxValue, Number(item.average_total_compensation)), 0);
  const isWideView = step === "list" || step === "metrics";

  const content = (
    <main className={isWideView ? "mistica-shell wide-view" : "mistica-shell"}>
      {!isWideView && (
        <section className="mistica-hero">
          <p className="eyebrow">Transparencia salarial</p>
          <h1>Open Salaries</h1>
          <p>Publica tu salario y consulta datos agregados y filtrables de otras personas participantes.</p>
        </section>
      )}

      <section className="mistica-panel">
        <nav className="tabs" aria-label="Estado del flujo">
          {[
            ["login", "Email"],
            ["verify", "Codigo"],
            ["salary", "Salario"],
            ["list", "Listado"],
            ["metrics", "Metricas"],
            ["about", "Privacidad"],
          ].map(([key, label]) => (
            <span key={key} className={step === key ? "active" : ""}>{label}</span>
          ))}
        </nav>

        {step !== "about" && <button type="button" className="button ghost info-link" onClick={showAboutPage}>Como funciona y privacidad</button>}
        {isBusy && <p className="loading" role="status" aria-live="polite"><span className="spinner" aria-hidden="true" />{busyMessage}</p>}
        {apiIssue && <div className="state-card api-status" role="alert"><h2>API no disponible</h2><p>{apiIssue}</p><p>La web sigue disponible. Tus datos del formulario se conservan mientras mantengas esta página abierta.</p><button className="button secondary" type="button" disabled={isBusy} onClick={connect}>Reintentar conexión</button></div>}
        {status && <p className="notice">{status}</p>}
        {error && <p className="error" role="alert">{error}</p>}

        {step === "about" && (
          <div className="view-stack">
            <div className="actions top-actions">
              <button type="button" className="button secondary" onClick={() => setStep(returnStep)}>Volver</button>
              <button type="button" className="button ghost" onClick={logout} disabled={isBusy}>Salir</button>
            </div>
            <header className="section-header">
              <h2>Como funciona y privacidad</h2>
              <p>Publica solo datos que quieras compartir con todas las personas que tambien hayan publicado su salario.</p>
            </header>
            <div className="info-grid">
              <article><h3>{config.auth_mode === "demo" ? "Acceso de prueba" : "Acceso verificado"}</h3><p>{config.auth_mode === "demo" ? "1234 no verifica tu identidad. Usa solo datos inventados." : "Entras con email corporativo y código de un solo uso. El proveedor de correo recibe la dirección para entregar el código."}</p></article>
              <article><h3>Email protegido</h3><p>La base de datos no guarda el email en claro; usa un identificador HMAC. Esto es seudonimización, no anonimato absoluto. Las sesiones usan cookies HttpOnly.</p></article>
              <article><h3>Transparencia total</h3><p>{config.share_individual_salaries === false ? "Esta instalación solo comparte métricas agregadas. Los grupos pequeños se ocultan, pero no se garantiza anonimato absoluto." : "Quienes publican pueden ver y exportar los registros individuales en claro. No se solicita nombre, pero empresa, categoría, equipo, rol y salario podrían relacionarse contigo. Rellena los campos opcionales solo si quieres compartirlos. No podemos impedir que un participante copie lo que ve."}</p></article>
              <article><h3>Borrado y conservación</h3><p>Puedes eliminar tu cuenta y salario desde el formulario. Se revocan sus sesiones. El borrado no retira copias exportadas por otros ni elimina inmediatamente copias de recuperación del proveedor. En demo los registros caducan en 24 horas.</p></article>
            </div>
          </div>
        )}

        {step === "login" && (
          <form className="form" onSubmit={(event) => handleRequestCode(event).catch(handleApiError)}>
            <p className="required-note"><span aria-hidden="true">*</span> Campos obligatorios</p>
            <label className="required-field"><RequiredText>Email corporativo</RequiredText><input type="email" maxLength={254} autoComplete="off" placeholder={config.auth_mode === "demo" ? "prueba@example.com" : undefined} value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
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
            <p className="notice wide">{config.share_individual_salaries === false ? "Los datos se usarán para métricas agregadas. No se garantiza anonimato absoluto." : "Los datos publicados serán visibles en claro para otros participantes. Aunque no incluyan tu nombre, la combinación de empresa, categoría, equipo, rol y salario podría permitir identificarte. Rellena los campos opcionales solo si quieres compartirlos."}</p>
            <label className="required-field"><RequiredText>Empresa</RequiredText><select value={salary.internal_company} onChange={(event) => updateSalary("internal_company", event.target.value)} required><option value="" disabled>Selecciona empresa</option>{config.supported_companies.map((company) => <option key={company} value={company}>{company}</option>)}</select></label>
            {!salary.is_external_personnel && <label className="required-field"><RequiredText>Categoria</RequiredText><select value={salary.category} onChange={(event) => updateSalary("category", event.target.value)} required><option value="" disabled>Selecciona categoria</option>{config.supported_categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>}
            <label>Categoría según tus funciones<span className="subtext">Opcional. Selecciona la categoría que consideras que corresponde al trabajo que realizas, aunque sea distinta de la asignada por la empresa.</span><select aria-label="Categoría según tus funciones" value={salary.functional_category} onChange={(event) => updateSalary("functional_category", event.target.value)}><option value="">No indicado</option>{config.supported_categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
            <label>Equipo<input value={salary.team} onChange={(event) => updateSalary("team", event.target.value)} /></label>
            <label>Rol<input value={salary.role} onChange={(event) => updateSalary("role", event.target.value)} /></label>
            <label className="checkbox-label"><input type="checkbox" checked={salary.is_external_personnel} onChange={(event) => updateSalary("is_external_personnel", event.target.checked)} />Personal externo</label>
            <label className="required-field"><RequiredText>Salario bruto anual</RequiredText><span className="subtext">Minimo: {formatCurrency(config.min_gross_salary)}</span><input type="number" min="0" step="0.01" value={salary.gross_salary} onChange={(event) => updateSalary("gross_salary", event.target.value)} required /></label>
            <label className="required-field"><RequiredText>Bonus %</RequiredText><input type="number" min="0" step="0.01" value={salary.bonus_percentage} onChange={(event) => updateSalary("bonus_percentage", event.target.value)} required /></label>
            <label className="required-field"><RequiredText>Bruto anual total</RequiredText><input type="number" min="0" step="0.01" value={salary.total_compensation} onChange={(event) => updateSalary("total_compensation", event.target.value)} required /></label>
            <fieldset className="form-section"><legend>Ultima revision fuera de lo establecido</legend><label className="checkbox-label wide"><input type="checkbox" checked={salary.has_never_had_out_of_cycle_review} onChange={(event) => updateSalary("has_never_had_out_of_cycle_review", event.target.checked)} />No he recibido nunca una revision fuera de lo establecido</label>{!salary.has_never_had_out_of_cycle_review && <><label>Mes y año<input type="month" max={currentMonth} value={salary.last_review_month} onChange={(event) => updateSalary("last_review_month", event.target.value)} /></label><label>Porcentaje de subida<input type="number" min="0" step="0.01" value={salary.last_review_raise_percentage} onChange={(event) => updateSalary("last_review_raise_percentage", event.target.value)} /></label></>}</fieldset>
            {config.consent_version && <label className="checkbox-label wide"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} required />He leído el aviso. {config.share_individual_salaries === false ? "Acepto contribuir a métricas agregadas." : "Acepto compartir y permitir exportar estos datos con quienes publiquen su salario."}</label>}
            <div className="actions"><button type="submit" className="button primary" disabled={saving || isBusy}>{saving ? "Guardando..." : config.share_individual_salaries === false ? "Guardar y ver métricas" : "Guardar y ver listado"}</button>{config.share_individual_salaries !== false && <button type="button" className="button secondary" onClick={() => loadSalaries(1, filters, pageSize).catch(handleApiError)} disabled={isBusy}>Ver listado</button>}<button type="button" className="button ghost" onClick={logout} disabled={isBusy}>Salir</button></div>
            {config.consent_version && <fieldset className="form-section"><legend>Eliminar mis datos</legend><label className="checkbox-label"><input type="checkbox" checked={deleteConfirm} onChange={(event) => setDeleteConfirm(event.target.checked)} />Quiero eliminar mi cuenta y salario</label><button type="button" className="button secondary" disabled={!deleteConfirm || isBusy} onClick={deleteAccount}>Eliminar definitivamente</button></fieldset>}
          </form>
        )}

        {step === "list" && (
          <div className="view-stack">
            <div className="actions top-actions"><button className="button secondary" onClick={() => setStep("salary")} disabled={isBusy}>Editar mi salario</button><button className="button secondary" onClick={() => loadMetrics().catch(handleApiError)} disabled={isBusy}>Ver metricas</button><button className="button secondary" type="button" onClick={exportCsv} disabled={isBusy || salaryPage.total === 0 || Boolean(listError)}>Exportar CSV filtrado</button><button className="button ghost" onClick={logout} disabled={isBusy}>Salir</button></div>
            <div className="filters" aria-label="Filtros del listado">
              <label>Empresa<select value={filters.company} onChange={(event) => updateFilter("company", event.target.value)} disabled={isBusy}><option value="">Todas</option>{filterOptions.companies.map((company) => <option key={company} value={company}>{company}</option>)}</select></label>
              <label>Categoria<select value={filters.category} onChange={(event) => updateFilter("category", event.target.value)} disabled={isBusy}><option value="">Todas</option>{filterOptions.categories.map((category) => <option key={category} value={category}>{category}</option>)}{filterOptions.has_empty_category && <option value={emptyFilterValue}>Sin categoria</option>}</select></label>
              <label>Equipo<select value={filters.team} onChange={(event) => updateFilter("team", event.target.value)} disabled={isBusy}><option value="">Todos</option>{filterOptions.teams.map((team) => <option key={team} value={team}>{team}</option>)}{filterOptions.has_empty_team && <option value={emptyFilterValue}>No indicado</option>}</select></label>
              <label>Rol<select value={filters.role} onChange={(event) => updateFilter("role", event.target.value)} disabled={isBusy}><option value="">Todos</option>{filterOptions.roles.map((role) => <option key={role} value={role}>{role}</option>)}{filterOptions.has_empty_role && <option value={emptyFilterValue}>No indicado</option>}</select></label>
              <label>Externo<select value={filters.external} onChange={(event) => updateFilter("external", event.target.value)} disabled={isBusy}><option value="">Todos</option><option value="internal">Solo internos</option><option value="external">Solo externos</option></select></label>
            </div>
            <p className="result-count">Mostrando {firstVisibleResult}-{lastVisibleResult} de {salaryPage.total} registros filtrados.</p>
            {listError && <div className="state-card error-card" role="alert"><h2>No se pudo cargar el listado</h2><p>{listError}</p><button type="button" className="button primary" onClick={() => loadSalaries(1, filters, pageSize)} disabled={isBusy}>Reintentar</button></div>}
            {!listError && salaryPage.total === 0 && <p className="empty-state">No hay salarios que coincidan con los filtros actuales.</p>}
            {!listError && salaryPage.total > 0 && <div className="table-wrap"><table><thead><tr><th>Empresa</th><th>Categoria asignada</th><th>Categoría según funciones</th><th>Equipo</th><th>Rol</th><th>Externo</th><th>Salario bruto</th><th>Bonus</th><th>Bruto total</th><th>Sin revision</th><th>Mes revision</th><th>Subida</th><th>Genero</th></tr></thead><tbody>{list.map((item, index) => <tr key={index}><td>{item.internal_company}</td><td>{formatOptional(item.category, "Sin categoria")}</td><td>{formatOptional(item.functional_category)}</td><td>{formatOptional(item.team)}</td><td>{formatOptional(item.role)}</td><td>{formatYesNo(item.is_external_personnel)}</td><td>{formatCurrency(item.gross_salary)}</td><td>{formatPercentage(item.bonus_percentage)}</td><td>{formatCurrency(item.total_compensation)}</td><td>{formatYesNo(item.has_never_had_out_of_cycle_review)}</td><td>{formatOptional(item.last_review_month)}</td><td>{formatPercentage(item.last_review_raise_percentage)}</td><td>{formatOptional(item.gender)}</td></tr>)}</tbody></table></div>}
            <div className="pagination">
              <label>Resultados por pagina<select value={pageSize} onChange={(event) => updatePageSize(event.target.value)} disabled={isBusy}>{pageSizeOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
              <div className="page-controls" aria-label="Paginacion del listado"><button type="button" className="button secondary" onClick={() => changePage(salaryPage.page - 1)} disabled={isBusy || salaryPage.page <= 1}>Anterior</button><span>Pagina {salaryPage.page} de {salaryPage.total_pages}</span><button type="button" className="button secondary" onClick={() => changePage(salaryPage.page + 1)} disabled={isBusy || salaryPage.page >= salaryPage.total_pages}>Siguiente</button></div>
            </div>
          </div>
        )}

        {step === "metrics" && (
          <div className="view-stack">
            <div className="actions top-actions">{config.share_individual_salaries !== false && <button className="button secondary" onClick={() => loadSalaries().catch(handleApiError)} disabled={isBusy}>Volver al listado</button>}<button className="button secondary" onClick={() => setStep("salary")} disabled={isBusy}>Editar mi salario</button><button className="button ghost" onClick={logout} disabled={isBusy}>Salir</button></div>
            <header className="section-header"><h2>Salario medio por categoria</h2><p>Se usa la categoría asignada por la empresa, no la declarada según funciones. No incluye personal externo. Solo muestra categorias con al menos {config.metrics_min_group_size} respuestas internas. Percentil: P{config.metrics_percentile}. Importes redondeados a centenas.</p></header>
            {metricsError && <div className="state-card error-card" role="alert"><h2>No se pudieron cargar las metricas</h2><p>{metricsError}</p><button type="button" className="button primary" onClick={() => loadMetrics()} disabled={isBusy}>Reintentar</button></div>}
            {!metricsError && metrics.length === 0 && <p className="empty-state">Todavia no hay ninguna categoria interna que alcance el umbral minimo.</p>}
            {!metricsError && metrics.length > 0 && <><div className="bar-chart" aria-label="Grafica de salario medio por categoria">{metrics.map((item) => { const width = maxMetricAverage ? Math.max(8, (Number(item.average_total_compensation) / maxMetricAverage) * 100) : 0; return <div className="bar-row" key={item.category}><span className="bar-label">{item.category}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${width}%` }}>{formatCurrency(item.average_total_compensation)}</div></div><span>{item.count}</span></div>; })}</div><div className="table-wrap"><table><thead><tr><th>Categoria</th><th>Salario medio</th><th>P{config.metrics_percentile}</th><th>Respuestas</th></tr></thead><tbody>{metrics.map((item) => <tr key={item.category}><td>{item.category}</td><td>{formatCurrency(item.average_total_compensation)}</td><td>{formatCurrency(item.percentile_total_compensation)}</td><td>{item.count}</td></tr>)}</tbody></table></div></>}
          </div>
        )}

        {step === "rateLimited" && <div className="state-card"><h2>Intentalo mas tarde</h2><p>Llevas muchos intentos en poco tiempo.</p><button type="button" className="button primary" onClick={() => setStep("login")}>Volver al inicio</button></div>}
      </section>
    </main>
  );

  return (
    <>
      {config.auth_mode !== "email" && (
        <aside className="demo-banner" aria-label="Aviso de demostración">
          <strong>DEMO · No introduzcas datos reales</strong>
          <p>Usa datos ficticios y el código <strong>123456</strong>. No se envía ningún correo.</p>
        </aside>
      )}
      {content}
    </>
  );
}
