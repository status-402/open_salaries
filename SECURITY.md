# Seguridad

Para comunicar una vulnerabilidad, usa **Report a vulnerability** en la pestaña **Security** de GitHub si está habilitado, o contacta en privado con los mantenedores. Evita publicar detalles explotables en un issue público.

No adjuntes datos personales, salarios reales, códigos de acceso, cookies, tokens ni credenciales a los reportes.

## Alcance de este repositorio

- Frontend estático, cliente HTTP y proceso de publicación en GitHub Pages.
- Configuración `VITE_*` y `public/config.js` pública; nunca debe contener secretos.
- Autenticación mediante cookies `HttpOnly` gestionadas por la API; el frontend no almacena tokens en `localStorage`.
- HTTPS para la API cuando la web se publica por HTTPS.

Los permisos, validaciones de datos, sesiones y almacenamiento persistente son responsabilidad del backend independiente. Su configuración de CORS y cookies debe permitir el origen del frontend según lo descrito en [README.md](README.md).
