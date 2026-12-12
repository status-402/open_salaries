# Open Salaries — Frontend

SPA React/Vite para publicar y consultar salarios, preparada para GitHub Pages. Se construye y sirve de forma independiente de la API. El resultado publicable es **`dist/`**.

Este repositorio contiene exclusivamente el frontend. La API se desarrolla y despliega por separado; su URL se configura mediante `VITE_API_BASE_URL`.

## Estructura

```text
src/                     Interfaz, cliente API y tests unitarios
public/                  Archivos estáticos y configuración opcional
e2e/                     Pruebas de navegador con API simulada
scripts/                 Servidor estático para las pruebas
.github/workflows/       Validación y publicación en GitHub Pages
```

## Desarrollo y build

Requiere Node 24 y npm:

```bash
npm ci
npm run dev
```

En desarrollo la API por defecto es `http://localhost:8000`. Puedes copiar `.env.example` a `.env.local` para modificarla. En producción, sin URL configurada, la web muestra un aviso y no hace peticiones a localhost.

```bash
# Build para https://<owner>.github.io/open_salaries/
VITE_BASE_PATH=/open_salaries/ npm run build
npm run preview
```

Abre `http://127.0.0.1:4173/open_salaries/`. Para servir en la raíz, usa `VITE_BASE_PATH=/`. La navegación actual es interna a la SPA: no genera rutas de servidor y no necesita redirecciones ni un `404.html` especial en Pages. Al recargar se restaura la sesión desde la API si está disponible.

## GitHub Pages

1. **Settings → Pages → Source: GitHub Actions**.
2. **Actions → Deploy Frontend to GitHub Pages → Run workflow** en `main`.
3. Opcional: variable de repositorio `PAGES_ENABLED=true` para publicar automáticamente cambios del frontend en `main`.

El workflow ejecuta tests y build, sube exclusivamente `dist/` y despliega ese artefacto. Mientras configuras GitHub, los pushes no activan Pages salvo que hayas habilitado `PAGES_ENABLED`.

Variables opcionales en **Settings → Secrets and variables → Actions → Variables**:

- `VITE_API_BASE_URL`: URL HTTPS de la API, sin barra final; puede incluir un prefijo como `/api`. Se puede dejar sin definir para publicar la interfaz antes que el backend.
- `PAGES_BASE_PATH`: normalmente se calcula como `/<repo>/`. En repos `<owner>.github.io` se calcula `/`; para dominio propio usa `/` y configura el dominio en Pages.
- `VITE_API_*`: parámetros de la tabla siguiente.

Cambiar variables requiere ejecutar de nuevo el workflow. Son configuración pública incluida en el JavaScript, no secretos.

## Resiliencia de la API

| Variable de build | Valor por defecto | Función |
| --- | --- | --- |
| `VITE_API_TIMEOUT_MS` | `15000` | Timeout por intento, incluyendo lectura del body |
| `VITE_API_QUEUE_TIMEOUT_MS` | `60000` | Máxima espera para obtener un hueco en la cola |
| `VITE_API_MAX_CONCURRENT_REQUESTS` | `1` | Peticiones simultáneas por pestaña |
| `VITE_API_REQUEST_SPACING_MS` | `150` | Separación entre inicios de peticiones, también reintentos |
| `VITE_API_RETRY_ATTEMPTS` | `1` | Reintentos adicionales, solo GET/HEAD |
| `VITE_API_RETRY_DELAY_MS` | `1200` | Espera inicial entre reintentos |
| `VITE_API_RETRY_BACKOFF_FACTOR` | `2` | Multiplicador de espera por reintento |
| `VITE_API_RETRY_ON_STATUSES` | `502,503,504` | Errores HTTP reintentables; solo admite 5xx |

Los valores inválidos usan defaults acotados. Las lecturas también reintentan fallos de red y timeout. No se reintentan 401/403/422/429, respuestas malformadas, POST ni PUT. Ante un fallo de escritura se avisa de que el servidor podría haberla procesado.

Todas las llamadas muestran spinner, incluyendo arranque, sesión, guardado y salida. Las acciones se deshabilitan mientras hay peticiones. La información pública sigue siendo navegable. «Reintentar conexión» vuelve a cargar la configuración y restaura la sesión al arrancar; durante el uso comprueba la conexión sin repetir escrituras ni sustituir el formulario por datos remotos. Los borradores se conservan en memoria, no tras cerrar o recargar.

Los errores de red/CORS, timeout, 5xx y respuestas HTML inesperadas muestran avisos legibles. El navegador no permite distinguir con certeza una caída de red de un bloqueo CORS. La cola limita esta pestaña, no el tráfico agregado de todos los usuarios.

Opcionalmente, `public/config.js` permite definir `window.__APP_CONFIG__` con los mismos nombres sin `VITE_`. Esta configuración es pública, tiene prioridad sobre los valores de build y está vacía por defecto.

## Conectar la API desde github.io

No hace falta comprar un dominio para publicar la web. Cuando conectes una API externa:

```dotenv
FRONTEND_ORIGIN=https://<owner>.github.io
SESSION_COOKIE_SECURE=true
SESSION_COOKIE_SAMESITE=none
```

`FRONTEND_ORIGIN` es el origen, **sin `/<repo>/`**. La API debe servir HTTPS y permitir credenciales CORS. Mantén la cookie asociada al host de la API; no puedes asignarla a `github.io` desde otro dominio.

Los navegadores que bloquean cookies de terceros pueden impedir la sesión incluso con estos valores. La interfaz detecta un 401 después de verificar el código y explica el problema. Los tests del frontend simulan la API; la aceptación de cookies y CORS reales se valida con la URL final del backend.

## Verificación

La suite de navegador verifica acceso simulado, publicación, restauración de sesión, Listado, Métricas, cierre de sesión y fallos de envío. Las direcciones sintéticas de las pruebas no deben aparecer en URLs, consola ni almacenamiento persistente del sitio. No grabar trazas de Playwright de un inicio de sesión con un correo real.

```bash
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:pages
```

- Vitest: flujos de UI, recuperación sin perder borradores, cookie bloqueada, cola FIFO, concurrencia, separación de peticiones, timeout de respuesta/body y cola, reintentos y configuración.
- Playwright: build de producción bajo `/open_salaries/` servido por un servidor estático sin fallback ni backend. Prueba assets, recarga, API sin configurar, caída, lentitud, error de proxy, recuperación y flujo de publicación/consulta con API simulada.

`test:pages` genera `dist-test/` con la API sin configurar para aislar las pruebas de la configuración real; no modifica `dist/`.

## Contribuir y licencia

Consulta [CONTRIBUTING.md](CONTRIBUTING.md) y [SECURITY.md](SECURITY.md). Código bajo licencia [MIT](LICENSE).
