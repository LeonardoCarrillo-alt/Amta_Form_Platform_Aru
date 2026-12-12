# Amta · Plataforma de formularios español–aymara

Amta busca construir un corpus que vincule cada palabra o frase en español con su traducción escrita en aymara y una grabación de su pronunciación. El equipo prepara las frases en español. Los hablantes de aymara aportan la traducción y el audio mediante un formulario pensado para celulares.

## Estado del proyecto

Estamos inicializando el repositorio con la base de las tareas T0.1–T0.5:

- **Frontend:** React 18, TypeScript 5 y Vite 5 en `plataforma_Amta/frontend/`.
- **Backend:** AWS SAM con runtime Node.js 26.x (`nodejs26.x`) y empaquetado ZIP mediante esbuild en `backend/`.
- La carpeta `hello-world/` se conserva temporalmente como función de humo para validar el runtime. Se eliminará cuando exista la primera función real de Aru.

La ruta canónica del frontend es `plataforma_Amta/frontend/` (decisión de T0.1). Los scripts y la documentación deben usar esa ruta.

## Requisitos locales

- Node.js 26.x (misma línea LTS que el runtime de Lambda) y npm.
- AWS SAM CLI.
- Docker en ejecución para `sam local` y para builds con contenedor.

En macOS, para instalar SAM con Homebrew y verificar la instalación:

```bash
brew install aws-sam-cli
sam --version
```

## Desarrollo local

Cada integrante puede clonar el proyecto y ejecutar los pasos desde la raíz del repositorio.

### Frontend · terminal 1

```bash
cd plataforma_Amta/frontend
npm ci
npm run dev
```

Abrir la dirección que imprima Vite, normalmente `http://localhost:5173`. Si cambia `package.json`, ejecutar `npm install` y subir el `package-lock.json` actualizado.

### Backend · terminal 2

```bash
cd backend
sam validate --lint --region us-east-2
sam build
sam local start-api
```

Abrir `http://127.0.0.1:3000/hello` en el navegador. La respuesta esperada es un JSON con el mensaje `hello world`. Esta prueba verifica la función de humo y el runtime del esqueleto SAM; las rutas reales de Aru se añaden en las siguientes tareas.

## Entorno local completo · DynamoDB Local + LocalStack

> **Guía paso a paso (Windows y macOS), con recorrido de la demo y solución de problemas:** [docs/guia-entorno-local.md](docs/guia-entorno-local.md).

Esta modalidad permite ejecutar frontend + API + persistencia local sin desplegar recursos AWS.

### Requisitos

- Docker y Docker Compose.
- Node.js 26.x y npm.
- AWS SAM CLI.
- AWS CLI v2 (solo para los scripts locales).
- Python 3 (usado por los helpers de exportación).

### Inicio desde cero

**Antes de arrancar:** Docker Desktop/Engine debe estar abierto.

```bash
# 0. Instalar dependencias (solo la primera vez o tras cambiar package.json)
cd backend
npm install
cd ../plataforma_Amta/frontend
npm install
cd ../..

# 1. Levanta DynamoDB Local + LocalStack, crea tablas, bucket, colas y datos semilla
scripts/local/start-services.sh

# 2. Terminal 2: API con SAM Local
scripts/local/run-backend.sh

# 3. Terminal 3: frontend Vite
scripts/local/run-frontend.sh

# 4. Terminal 4: proxy same-origin (evita CORS)
scripts/local/run-proxy.sh
```

Si `plataforma_Amta/frontend/.env.local` ya existía, debe contener:

```env
VITE_API_BASE_URL=http://127.0.0.1:8080/api
VITE_USE_MOCK_API=false
```

En la pantalla de login local aparecen los botones de prueba **Colaborador**, **Revisor** y **Administrador**. El primer acceso de un colaborador pasa por consentimiento antes de `/batch`.

Abrir **http://127.0.0.1:8080**.

El proxy publica la API bajo `/api` y el frontend local usa `VITE_API_BASE_URL=http://127.0.0.1:8080/api`. Así las rutas SPA (`/batch`, `/consent`, `/admin/*`, etc.) no chocan con las rutas de la API.

La importación de léxico en Excel (`.xlsx`) funciona a través del proxy (`http://127.0.0.1:8080`): SAM Local decodifica el body como UTF-8 y corrompe los archivos binarios, así que el proxy reenvía `multipart/form-data` en base64 (cabecera `x-aru-body-encoding: base64`).

Comprobación rápida:

```bash
scripts/local/smoke-test.sh
```

### Qué se crea localmente

- 7 tablas DynamoDB con sus GSIs y TTL.
- 30 frases de ejemplo en `Lexico_Base`.
- Usuario local `local-user` con consentimiento aceptado.
- Bucket S3 `aru-audio-local` con CORS.
- Cola `aru-export-queue-local` y DLQ.

Los datos de DynamoDB Local son **en memoria**: se pierden al ejecutar `scripts/local/stop-services.sh` y volver a arrancar.

### Autenticación local

SAM Local no inyecta claims JWT. El proyecto incluye un bypass **exclusivo de desarrollo**:

- Solo se activa con `AWS_SAM_LOCAL=true` y `ENVIRONMENT=local`.
- En AWS no se cumple esa combinación; producción no puede activarlo accidentalmente.
- Por defecto usa `sub=local-user` y grupo `Collaborators`.
- Para probar roles por curl se pueden enviar headers:

```bash
curl http://127.0.0.1:3000/admin/lexicon -H 'x-local-groups: Admins'
curl http://127.0.0.1:3000/review/next -H 'x-local-groups: Reviewers'
curl http://127.0.0.1:3000/me -H 'x-local-sub: local-user'
```

Por defecto no se usa Cognito real. Opcionalmente se puede activar un login real con Google para la demo local (ver abajo).

### Login real con Google (opcional, solo local)

Para mostrar el login real de Google sin desplegar AWS, el proxy local implementa el flujo OAuth y guarda la sesión en una cookie HttpOnly. El backend sigue usando el bypass local (`x-local-sub`/`x-local-groups`), que el proxy inyecta a partir de la identidad de Google. **En producción el login lo hace Cognito**; este puente es exclusivo para demos locales.

1. Crear un cliente OAuth en Google Cloud Console:
   - Tipo: **Aplicación web**.
   - Orígenes JavaScript autorizados: `http://127.0.0.1:8080` (y `http://localhost:8080` si usas ese host).
   - URI de redirección autorizada: `http://127.0.0.1:8080/auth/google/callback` (y la variante con `localhost`).
2. Guardar las credenciales (el secret se pide de forma oculta):
   ```bash
   ./scripts/local/configure-google-oauth.sh
   ```
   También se puede copiar la plantilla y editar el archivo a mano:
   ```bash
   cp scripts/local/google-oauth.example.json scripts/local/google-oauth.local.json
   chmod 600 scripts/local/google-oauth.local.json
   ```
   En `admins`/`reviewers` pon los correos que deben entrar con esos roles; el resto entra como `Collaborators`. El archivo `.local.json` está en `.gitignore`.
3. Activar el modo en `plataforma_Amta/frontend/.env.local`:
   ```bash
   VITE_AUTH_MODE=local-google
   ```
4. Reiniciar el proxy y Vite, y abrir `http://127.0.0.1:8080`.
5. «Continuar con Google» abre la cuenta real de Google. El proxy valida el ID token, crea la sesión local y la app continúa con `/me`.

Para volver a los botones de rol sin Google, quitar `VITE_AUTH_MODE` (o poner `local`) y reiniciar Vite.

### Exportación asíncrona local

SAM Local no consume SQS automáticamente. El flujo es:

```bash
# 1. Crear el job
JOB=$(curl -s -X POST http://127.0.0.1:3000/admin/export \
  -H 'Content-Type: application/json' \
  -H 'x-local-groups: Admins' \
  -d '{"formato":"csv","solo_aprobadas":true}' | \
  python3 -c 'import json,sys; print(json.load(sys.stdin)["job_id"])')

# 2. Procesar un mensaje de la cola local
scripts/local/process-export.sh

# 3. Consultar el estado
curl "http://127.0.0.1:3000/admin/export/$JOB" -H 'x-local-groups: Admins'
```

Si la exportación deja un mensaje de continuación, ejecutar `scripts/local/process-export.sh` de nuevo.

Las URLs presignadas (subida de audio, reproducción en auditoría y descarga de exportación) se firman con `S3_PUBLIC_ENDPOINT` (`http://127.0.0.1:4566`). La Lambda usa `S3_ENDPOINT` con el gateway de Docker para hablar con LocalStack, pero el navegador necesita `127.0.0.1`. Si la demo se hace desde otro dispositivo en la misma red (por ejemplo un celular), cambia `S3_PUBLIC_ENDPOINT` en `backend/env.local.json` a la IP LAN de tu Mac y reinicia `scripts/local/run-backend.sh`.

`scripts/local/create-env.sh` no sobrescribe `backend/env.local.json`: si ya existe, solo agrega las claves nuevas que falten.

> **Importante:** si ejecutas `sam build` mientras `scripts/local/run-backend.sh` está corriendo, los contenedores de SAM montan un directorio que ya cambió y las invocaciones fallan con `Cannot find module 'handler'`. Detén el backend, vuelve a construirlo y arráncalo de nuevo.

### Pruebas

```bash
cd backend
npm run typecheck
npm test
sam validate --lint --region us-east-2
sam build --region us-east-2

cd ../plataforma_Amta/frontend
npm test
npm run lint
npm run build

cd ../..
scripts/local/smoke-test.sh
git diff --check
```

### Detener el entorno

- Detener `run-backend.sh`, `run-frontend.sh` y `run-proxy.sh` con `Ctrl+C`.
- Detener contenedores:

```bash
scripts/local/stop-services.sh
```

### Limitaciones conocidas

- `sam local` no valida el JWT authorizer de API Gateway; el bypass local reemplaza solo los claims.
- No se emula Cognito. El login real con Google del entorno local es un puente de demo opcional; en producción lo hace Cognito.
- CloudWatch, AWS Budgets y la ejecución programada de EventBridge no se emulan.
- `batch-cleanup` se puede invocar manualmente con `sam local invoke BatchCleanupFunction --event events/batch-cleanup.json --env-vars env.local.json`.
- El frontend incluye el flujo del colaborador y el panel de administración (dashboard, auditoría, historial, banco de frases, colaboradores y exportación); en el login local se entra con los botones Colaborador / Revisor / Administrador.
- La subida de audio es real contra LocalStack; el micrófono del navegador requiere permisos.
- No se usan credenciales AWS reales: `run-backend.sh` fuerza credenciales ficticias para SAM Local.

## Configuración del entorno del frontend

El frontend usa variables `VITE_*`. El archivo `.env.local` no se commitea.

1. Copiar la plantilla de variables:

   ```bash
   cp plataforma_Amta/frontend/.env.example plataforma_Amta/frontend/.env.local
   ```

2. Completar los valores con los outputs del stack SAM:

   | Variable | Output SAM |
   | --- | --- |
   | `VITE_API_BASE_URL` | `ApiBaseUrl` |
   | `VITE_COGNITO_USER_POOL_ID` | `UserPoolId` |
   | `VITE_COGNITO_USER_POOL_CLIENT_ID` | `UserPoolClientId` |
   | `VITE_COGNITO_HOSTED_UI_DOMAIN` | `CognitoHostedUIDomain` |
   | `VITE_COGNITO_GOOGLE` | `true` si Google está configurado |
   | `VITE_USE_MOCK_API` | `true` para usar la API simulada |

3. También se puede generar el archivo directamente desde los outputs del stack con `scripts/load-env.sh`. El script solo imprime el contenido en stdout y no sobrescribe archivos por sí mismo:

   ```bash
   ./scripts/load-env.sh aru-dev > plataforma_Amta/frontend/.env.local
   ```

   Requiere AWS CLI y permisos de solo lectura sobre CloudFormation. Si el stack no existe, falta un output o fallan las credenciales, el script termina con error y no imprime contenido parcial.

En el entorno local sin backend, el frontend usa la API simulada si falta `VITE_API_BASE_URL` o si `VITE_USE_MOCK_API=true`.

## Despliegue en AWS · us-east-2

La región de despliegue es **us-east-2 (Ohio)**: la organización de la cuenta «Paper A Dev» (403351349608) bloquea us-east-1 y otras regiones con una SCP; en us-east-2 están permitidos todos los servicios que usa Aru (verificado con despliegue de prueba). Guía paso a paso: [docs/despliegue.md](docs/despliegue.md). Los perfiles `aru-dev` y `aru-prod` de `backend/samconfig.toml` ya apuntan a esa región.

### 1. Guardar el Client Secret de Google en SSM

El secreto no debe escribirse en el repositorio ni en el historial del shell. Este comando lo solicita de forma oculta y lo guarda como `SecureString`:

```bash
read -rsp "Google Client Secret: " GOOGLE_CLIENT_SECRET; echo
aws ssm put-parameter \
  --name /aru/google/client_secret \
  --type SecureString \
  --value "$GOOGLE_CLIENT_SECRET" \
  --region us-east-2 \
  --overwrite
unset GOOGLE_CLIENT_SECRET
```

Si se usa otra ruta, debe coincidir con el parámetro SAM `GoogleClientSecretParameterName`.

### 2. Desplegar el stack de desarrollo

El `GoogleClientId` real no está en el repositorio y debe pasarse en el despliegue. El correo de Budgets ya tiene el valor confirmado, pero puede pasarse explícitamente:

```bash
cd backend
sam validate --lint --region us-east-2
sam build --region us-east-2
sam deploy --config-env default --region us-east-2 \
  --parameter-overrides \
    Environment=dev \
    BatchExpiryHours=72 \
    AudioPresignedTtl=900 \
    FrontendOrigin=http://localhost:5173 \
    GoogleClientId="<google-client-id>" \
    GoogleClientSecretParameterName=/aru/google/client_secret \
    BudgetNotificationEmail=juancarlosguzmantecnico@gmail.com
```

### 3. Configurar Google OAuth y el frontend

```bash
./scripts/configure-google-idp.sh aru-dev us-east-2
./scripts/load-env.sh aru-dev us-east-2 > plataforma_Amta/frontend/.env.local
```

- **Desarrollo:** callback y logout usan `http://localhost:5173` mediante `FrontendOrigin`.
- **Producción:** el frontend se publica en Cloudflare Pages; el perfil `prod` conserva `https://<proyecto>.pages.dev` como placeholder hasta tener el dominio definitivo. Guía completa: [docs/despliegue.md](docs/despliegue.md).
- El frontend local sigue siendo el origen de desarrollo autorizado.

### 4. Crear administradores y revisores

La primera persona se registra desde el Hosted UI. Después se le asigna el grupo:

```bash
scripts/aws/set-role.sh correo@empresa.com Admins
scripts/aws/set-role.sh correo@empresa.com Reviewers
```

Listar usuarios o quitar un rol:

```bash
scripts/aws/set-role.sh --listar
scripts/aws/set-role.sh correo@empresa.com Reviewers --quitar
```

La persona debe cerrar sesión y volver a entrar para que el nuevo grupo aparezca en el token.

### 5. Smoke test y alarmas

El smoke test completo está en [docs/despliegue.md](docs/despliegue.md) §6: lote de 10 desde celular, revisión, importación, exportación sin PII y Budgets. La interpretación de las alarmas CloudWatch está en §6.1 del mismo documento.

## Validaciones rápidas

```bash
# Frontend
cd plataforma_Amta/frontend
npm run lint
npm test
npm run build

# Backend
cd backend
npm install
npm test
npm run typecheck
sam validate --lint --region us-east-2
```

## Integración continua

El workflow `.github/workflows/ci.yml` se ejecuta en cada push y pull request hacia `main`:

- Backend: `npm ci`, `npm run typecheck`, `npm test`, `sam validate --lint --region us-east-2` y `sam build --region us-east-2`.
- Frontend: `npm ci`, `npm run lint`, `tsc --noEmit` para app/node, `npm test` y `npm run build`.

Para que un PR con tests fallidos **bloquee el merge**, el repositorio debe configurar branch protection en `main` y exigir el check de CI. Esa configuración se hace en GitHub → Settings → Branches.

## Funcionalidades planificadas

| Componente | Función prevista |
| --- | --- |
| Frontend | Mostrar una frase por tarjeta, recibir la traducción escrita y grabar la pronunciación. |
| Cognito | Permitir el acceso con Google y distinguir administradores de colaboradores. |
| API Gateway y Lambda | Recibir el banco de frases en CSV, asignar lotes y guardar el avance de cada colaborador. |
| DynamoDB | Registrar frases, traducciones y progreso. |
| S3 | Recibir las grabaciones directamente desde el navegador mediante URLs firmadas por el backend. |

## Presupuesto

El equipo dispone de USD 20 en créditos de AWS. El backend `aru-dev` se desplegó en una cuenta AWS de prueba en `us-east-2`; el frontend queda pendiente de publicarse en Cloudflare Pages y de completar el smoke test final.
