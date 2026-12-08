# Aru · Frontend

React + Vite + TypeScript. Interfaz del colaborador y, más adelante, del panel de administración.

## Comandos

```bash
npm install        # instalar dependencias (después de cada git pull que cambie package.json)
npm run dev        # servidor de desarrollo en http://localhost:5173
npm test           # pruebas con Vitest
npm run build      # build de producción
npm run lint       # oxlint
```

## API real o simulada

Mientras el backend no esté desplegado, la app usa una **API simulada** (`src/services/mockApi.ts`) que respeta los contratos de `specs/design.md` y guarda los datos en el navegador.

- Se usa la API simulada si **no** hay `VITE_API_BASE_URL` o si `VITE_USE_MOCK_API=true`.
- Para usar el backend real, definir `VITE_API_BASE_URL` en `.env.local` (se genera con `scripts/load-env.sh`, T1.8).

Con la API simulada aparece arriba a la derecha el botón **«API simulada»**. Al abrirlo se puede:

- activar **«Simular API caída»**: todas las llamadas fallan como sin conexión, para comprobar que la tarjeta conserva el texto y el audio y permite reintentar;
- **reiniciar los datos de prueba**.

## Inicio de sesión

- **Con la API simulada**, el login también es simulado: «Continuar con Google» abre la sesión sin salir de la app. Desde el botón **«API simulada»** se pueden cambiar los grupos de la sesión (Colaborador, Revisor, Administrador) para probar permisos; después hay que pulsar «Aplicar (recargar)».
- **Con la API real**, se usa Cognito Hosted UI + Google con `aws-amplify` v6. Hacen falta `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_USER_POOL_CLIENT_ID` y `VITE_COGNITO_HOSTED_UI_DOMAIN` (salen de `scripts/load-env.sh`). El login vuelve a la raíz del sitio, que debe coincidir con `CallbackURLs` del App Client (parámetro `FrontendOrigin` del stack). Si hiciera falta otra URL de retorno, se define `VITE_COGNITO_REDIRECT_URL`.

## Backend local (SAM Local, `scripts/local/`)

Con `scripts/local/run-frontend.sh` el `.env.local` apunta a `http://127.0.0.1:8080/api` sin variables de Cognito. En ese caso el frontend entra en **modo de sesión local** (también se fuerza con `VITE_AUTH_MODE=local`):

- «Continuar con Google» abre una sesión local sin Cognito, con un `sub` aleatorio guardado en el navegador;
- cada llamada envía las cabeceras `x-local-sub` y `x-local-groups`, que el backend solo acepta con `ENVIRONMENT=local` y `AWS_SAM_LOCAL`;
- el botón **«Sesión local»** (arriba a la derecha) permite cambiar los grupos (Colaborador, Revisor, Administrador) para probar el panel.

## Pantallas disponibles

| Ruta | Pantalla | Acceso |
|------|----------|--------|
| `/login` | 01 · Ingreso con Google | Público |
| `/consent` | 02 · Consentimiento informado | Collaborators |
| `/privacy` | 06 · Consentimiento y privacidad | Con sesión |
| `/batch` | 03 · Elegir o continuar lote | Collaborators con consentimiento |
| `/batch/card` | 04 · Tarjeta de traducción | Collaborators con consentimiento |
| `/batch/end` | 05 · Fin de lote | Collaborators con consentimiento |
| `/admin/dashboard` | 07 · Dashboard de monitoreo | Admins |
| `/admin/audit` | 08 · Auditoría rápida (atajos A / R / Espacio; `?respuesta=ID` para re-revisar) | Reviewers, Admins |
| `/admin/history` | 12 · Historial de revisiones | Reviewers, Admins |
| `/admin/lexicon` | 09 · Banco de frases (importar CSV/Excel, agregar, excluir) | Admins |
| `/admin/users` | 10 · Colaboradores (sin datos personales) | Admins |
| `/admin/export` | 11 · Exportar dataset (CSV/JSONL, consulta cada 5 s) | Admins |
| `/admin` | Redirige a la primera sección permitida; un colaborador ve 403 | Admins, Reviewers |
| `/recorder-demo.html` | Demo aislada del grabador (solo desarrollo) | — |
