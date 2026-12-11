# Contribuir

Gracias por contribuir a Open Salaries.

Este repositorio contiene la SPA. Los cambios en la API pertenecen al proyecto del backend.

## Desarrollo

Desde la raíz, con Node 24:

```bash
npm ci
npm run dev
```

Puedes desarrollar la interfaz y ejecutar todos los tests sin una API activa. Para conectarla, configura `VITE_API_BASE_URL` en `.env.local`.

## Validar un cambio

```bash
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:pages
```

Mantén cambios pequeños, actualiza los tests de comportamiento y documenta los ajustes de configuración. Abre una PR explicando el cambio y su validación.

La UI usa React y Mística. Conserva los estados accesibles de carga y error y canaliza las llamadas por el cliente API compartido.

## Datos de ejemplo

Usa datos ficticios en tests, capturas e issues. No incluyas emails o salarios reales, cookies, códigos de acceso ni credenciales. Las variables `VITE_*` y `public/config.js` se publican en la web: solo pueden contener configuración pública.
