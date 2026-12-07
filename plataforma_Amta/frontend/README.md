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

## Pantallas disponibles

| Ruta | Pantalla | Acceso |
|------|----------|--------|
| `/login` | 01 · Ingreso con Google | Público |
| `/consent` | 02 · Consentimiento informado | Collaborators |
| `/privacy` | 06 · Consentimiento y privacidad | Con sesión |
| `/batch` | 03 · Elegir o continuar lote | Collaborators con consentimiento |
| `/batch/card` | 04 · Tarjeta de traducción | Collaborators con consentimiento |
| `/batch/end` | 05 · Fin de lote | Collaborators con consentimiento |
| `/admin/*` | Panel (en construcción; un colaborador ve 403) | Admins, Reviewers |
| `/recorder-demo.html` | Demo aislada del grabador (solo desarrollo) | — |
