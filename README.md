# Open Salaries · Web

Frontend de Open Salaries para publicar y consultar salarios. SPA en React y Vite; la API se mantiene en un repositorio separado.

## Desarrollo local

Requiere Node.js 24 y npm.

```bash
npm ci
npm run dev
```

Para conectar una API, define `VITE_API_BASE_URL` en `.env.local`; consulta [`.env.example`](.env.example). La API debe admitir el origen del frontend en su configuración CORS. Las variables `VITE_*` y `public/config.js` son públicas: no pongas secretos en ellas.

## Pruebas

```bash
npm test
npx playwright install --with-deps chromium
npm run test:pages
```

Las pruebas unitarias simulan la API. Playwright sirve un build estático y simula las respuestas en Chromium para comprobar el acceso, la edición, el listado, las métricas, la recuperación ante fallos y que el correo no se guarde en el navegador. No necesitan una API activa ni datos reales.

## Publicación

`npm run build` genera `dist/`. Configura `VITE_BASE_PATH` si el sitio se publica en un subdirectorio. Para GitHub Pages, el workflow [Pages](.github/workflows/pages.yml) usa la URL de API definida en `VITE_API_BASE_URL` y se puede ejecutar manualmente o en cada cambio de `main` si `PAGES_ENABLED=true`.

## Contribuciones

[Guía de contribución](CONTRIBUTING.md) · [Seguridad](SECURITY.md) · [Licencia MIT](LICENSE)
