# Guía de despliegue de Aru

Esta guía explica cómo publicar Aru en internet:

- **Backend en AWS:** API, base de datos, audios, usuarios y exportación.
- **Frontend en Cloudflare Pages:** la página que abren las personas.

Para levantarlo en tu computadora sin desplegar nada, usa [guia-entorno-local.md](guia-entorno-local.md).

---

## 0. Cómo encaja todo

```
 Navegador ──► Cloudflare Pages (frontend, React)
    │                │  VITE_API_BASE_URL, VITE_COGNITO_*
    │                ▼
    ├──────► Cognito (página de login y registro de AWS)
    │
    └──────► API Gateway + Lambdas (AWS) ──► DynamoDB · S3 (audios) · SQS (exportación)
```

| Pieza | Dónde vive | Quién la publica |
|---|---|---|
| Backend: Lambdas, DynamoDB, S3, SQS, Cognito | Una cuenta AWS de Amta AI (por defecto «Paper A Dev», `403351349608`), región **`us-east-2` (Ohio)**, stack `aru-dev`; ver [1.1](#11-qué-cuenta-y-qué-región-usar) | El equipo, con `sam deploy` (paso 2) |
| Frontend (`plataforma_Amta/frontend`) | Cloudflare Pages, cuenta de la empresa | La persona de la empresa (paso 3) |
| Usuarios y roles | Cognito, dentro del backend | Se registran solos; un administrador asigna roles (paso 5) |

**Cloudflare solo aloja el frontend.** El backend usa servicios de AWS y no puede correr en Cloudflare sin reescribirse.

### Cómo funciona el login

No hay formularios propios de login ni de registro. Se usa la página de **Cognito** (Hosted UI):

1. En Aru, la persona pulsa **«Ingresar o crear cuenta»**.
2. Va a la página de Cognito. Ahí **crea su cuenta con correo y contraseña** (recibe un código por correo para verificarla) o entra si ya tiene una. Si Google está habilitado, también puede usar Google. La página tiene «¿Olvidaste tu contraseña?».
3. Cognito la devuelve a Aru ya identificada. La primera vez queda como **Colaborador** automáticamente.

**Roles:**
- **Collaborators:** traduce y graba.
- **Reviewers:** audita e historial.
- **Admins:** todo el panel.

Revisor y administrador **no se eligen al registrarse**: los asigna alguien del equipo con un script (paso 5). Así nadie puede hacerse administrador solo.

---

## 1. Requisitos (quien despliega el backend)

- Las mismas herramientas de la [guía local](guia-entorno-local.md#1-programas-necesarios): **Node 26**, **AWS SAM CLI**, **AWS CLI v2**, **Docker** y, en Windows, Git Bash con [sus 3 ajustes](guia-entorno-local.md#2-ajustes-únicos-para-windows).
- **Acceso a una cuenta AWS de Amta AI** (ver 1.1), con permisos para CloudFormation, Lambda, API Gateway, DynamoDB, S3, SQS, Cognito, IAM (crear roles), CloudWatch Logs, EventBridge y SSM.

### 1.1 Qué cuenta y qué región usar

**Cualquier cuenta AWS sirve**: la del proyecto «Paper A Dev» o la cuenta principal de Amta AI. **No hace falta la cuenta de ningún integrante del equipo**: quien despliega usa su propio acceso. El stack, Cognito, las tablas y los audios quedan en la cuenta donde se ejecuta `sam deploy`.

**La región sí importa.** Hay que usar una región donde la cuenta permita CloudFormation, Lambda, DynamoDB, Cognito, API Gateway, S3, SQS, EventBridge, CloudWatch y SSM.

| Cuenta | Región | Por qué |
|---|---|---|
| «Paper A Dev» (`403351349608`) | **`us-east-2` (Ohio)**, la configurada por defecto | La organización bloquea `us-east-1`, `us-west-2`, `sa-east-1` y `eu-west-1` con una política (SCP). En `us-east-2` están permitidos todos los servicios de Aru (comprobado el 11-dic-2026, con despliegue de prueba) |
| Otra cuenta de Amta AI (por ejemplo, la principal) | La que el equipo prefiera, si está permitida (`us-east-2` funciona sin cambios) | Puede tener otras restricciones; compruébalo antes (abajo) |

**Comprobar si una región está permitida** (con la terminal ya conectada, ver 1.2):

```bash
REGION=us-east-2   # o la que quieras probar
aws cloudformation describe-stacks --region $REGION > /dev/null && echo "CloudFormation OK"
aws lambda list-functions --region $REGION --max-items 1 > /dev/null && echo "Lambda OK"
aws cognito-idp list-user-pools --region $REGION --max-results 1 > /dev/null && echo "Cognito OK"
aws dynamodb list-tables --region $REGION --max-items 1 > /dev/null && echo "DynamoDB OK"
```

Si alguno responde *explicit deny in a service control policy*, esa región está bloqueada en esa cuenta.

**Para usar otra región que no sea `us-east-2`:**

1. En `backend/samconfig.toml`, cambia `region = "us-east-2"` en `[default.deploy.parameters]` (y en `[prod.deploy.parameters]` si se usa).
2. Antes de usar los scripts, exporta la región en la terminal: `export AWS_REGION=<región>`. `load-env.sh`, `set-role.sh` y `configure-google-idp.sh` usan `us-east-2` si no se indica otra.
3. En los comandos de esta guía, reemplaza `us-east-2` por tu región.

### 1.2 Conectar tu terminal a la cuenta

Los comandos se escriben en **Git Bash** (la terminal de VS Code), **no** en la consola web de AWS.

**Opción A: con tu inicio de sesión de la consola (recomendada si entras a AWS con usuario y contraseña).** Requiere AWS CLI 2.32 o superior (`aws --version`):

```bash
aws login --region us-east-2
```

Se abre el navegador, eliges tu sesión activa de la consola (o inicias sesión) y vuelves a la terminal. La CLI renueva las credenciales temporales sola mientras la sesión siga vigente; si un comando dice que la sesión expiró, repite `aws login`. Si tu acceso es por un portal de *IAM Identity Center*, usa `aws configure sso` en lugar de `aws login`.

**Opción B: con claves de acceso**, si el docente te dio un *Access Key ID* y un *Secret Access Key*:

```bash
aws configure
# AWS Access Key ID / Secret Access Key: las tuyas (no las compartas ni las subas al repo)
# Default region name: us-east-2
# Default output format: json
```

**Comprueba** que estás en la cuenta correcta:

```bash
aws sts get-caller-identity   # "Account" debe ser la cuenta donde vas a desplegar (Paper A Dev = 403351349608)
```

---

## 2. Desplegar el backend en AWS

Desde la carpeta del proyecto, en `develop` actualizado:

```bash
git checkout develop && git pull origin develop
cd backend
npm install
sam build
sam deploy
```

- `sam deploy` usa `backend/samconfig.toml`: stack **`aru-dev`** en **`us-east-2`**.
- Muestra la lista de recursos que va a crear y pregunta `Deploy this changeset? [y/N]`. Responde **`y`**.
- La primera vez tarda entre 5 y 10 minutos.
- En este primer despliegue `FrontendOrigin` todavía es `http://localhost:5173`; se cambia en el paso 4.

Al terminar, genera las variables para el frontend:

```bash
cd ..
scripts/load-env.sh aru-dev
```

Sale algo así (los valores son de ejemplo):

```
VITE_API_BASE_URL=https://abc123.execute-api.us-east-2.amazonaws.com
VITE_COGNITO_USER_POOL_ID=us-east-2_AbCdEf123
VITE_COGNITO_USER_POOL_CLIENT_ID=1a2b3c4d5e6f7g8h9i0j
VITE_COGNITO_HOSTED_UI_DOMAIN=aru-dev-123456789012.auth.us-east-2.amazoncognito.com
VITE_COGNITO_GOOGLE=true   # false si Google no está configurado
```

**Estos valores no son secretos**: van dentro de la página pública. Pásaselos a la persona que publica en Cloudflare.

> Si ya existía un stack `aru-dev` desplegado antes de habilitar el login con correo, `sam deploy` **reemplaza el User Pool**: se borran los usuarios de prueba, que tendrán que registrarse de nuevo. Los datos de DynamoDB y S3 no se tocan.

---

## 3. Publicar el frontend en Cloudflare Pages

Esto lo hace la persona con la cuenta de Cloudflare.

### 3.1 Acceso al repositorio

Cloudflare compila el frontend directamente desde GitHub:

1. El dueño del repo (Leonardo) agrega a esa persona en **GitHub → repo → Settings → Collaborators** usando su **usuario de GitHub**.
2. Al conectar Cloudflare con GitHub (paso 3.2), GitHub pide **instalar o autorizar la app «Cloudflare Workers and Pages»** en el repo `Amta_Form_Platform_Aru`. Si el repo pertenece a otra cuenta, puede que el dueño tenga que aprobarlo.

### 3.2 Crear el proyecto

En el panel de Cloudflare: **Workers & Pages → Create → Pages → Connect to Git**. Elige el repo y configura:

| Campo | Valor |
|---|---|
| Production branch | `develop` (o `main` si el equipo ya unió `develop` a `main`) |
| Framework preset | `None` (o `Vite`) |
| Root directory | `plataforma_Amta/frontend` |
| Build command | `npm run build` |
| Build output directory | `dist` |

**Environment variables** (en *Production*, y también en *Preview* si se usan ramas de prueba):

| Variable | Valor |
|---|---|
| `NODE_VERSION` | `26` |
| `VITE_API_BASE_URL` | el del paso 2 |
| `VITE_COGNITO_USER_POOL_ID` | el del paso 2 |
| `VITE_COGNITO_USER_POOL_CLIENT_ID` | el del paso 2 |
| `VITE_COGNITO_HOSTED_UI_DOMAIN` | el del paso 2 |
| `VITE_COGNITO_GOOGLE` | `true` si Google está configurado (`load-env.sh` lo calcula; ver paso 7) |
| `VITE_USE_MOCK_API` | `false` |

Pulsa **Save and Deploy**. Al terminar, Cloudflare da la dirección, por ejemplo **`https://aru.pages.dev`**.

Notas:
- Las variables `VITE_*` se copian dentro de la página **al compilar**. Si cambias una, ve a **Deployments → Retry deployment** para que se aplique.
- No hace falta configurar redirecciones: Cloudflare Pages sirve `index.html` para rutas como `/admin` o `/batch` (modo SPA).
- Cada `git push` a la rama elegida vuelve a publicar la página sola.

---

## 4. Conectar el backend con la dirección de Cloudflare

AWS solo acepta logins y subidas de audio desde la dirección autorizada en `FrontendOrigin`. Cámbiala por la de Cloudflare: **exacta, con `https://` y sin `/` al final**.

En `backend/samconfig.toml`, en `[default.deploy.parameters]`, reemplaza `FrontendOrigin=http://localhost:5173` por tu dirección:

```toml
parameter_overrides = "Environment=dev BatchExpiryHours=72 AudioPresignedTtl=900 FrontendOrigin=https://aru.pages.dev"
```

Y vuelve a desplegar:

```bash
cd backend
sam build && sam deploy
```

Esto actualiza el **callback del login** de Cognito, el **CORS de la API** y el **CORS del bucket de audios**.

> Mientras `FrontendOrigin` sea la dirección de Cloudflare, el frontend en `localhost` contra este backend no podrá iniciar sesión. Para desarrollar se usa el entorno local.

---

## 5. Crear las cuentas de administrador y revisor

1. La persona entra a la página publicada, pulsa **«Ingresar o crear cuenta» → Sign up**, escribe su correo y una contraseña (mínimo 8 caracteres, con minúsculas y números) y confirma el código que le llega por correo. Queda como **Colaborador**.
2. Te pasa el correo con el que se registró.
3. Desde la carpeta del proyecto, con tus credenciales de AWS:

   ```bash
   scripts/aws/set-role.sh ana@empresa.com Admins       # administradora
   scripts/aws/set-role.sh luis@empresa.com Reviewers   # revisor
   ```

4. La persona **cierra sesión y vuelve a entrar**. Ya ve el panel.

Otros usos:

```bash
scripts/aws/set-role.sh --listar                              # usuarios y sus roles
scripts/aws/set-role.sh luis@empresa.com Reviewers --quitar   # quitar un rol
ARU_STACK=aru-prod scripts/aws/set-role.sh ana@empresa.com Admins   # otro stack
```

La **primera cuenta de administrador** (la tuya) se crea igual: te registras en la página y te asignas `Admins` con el script.

También se puede hacer a mano en la consola de AWS: **Cognito → User pools → `aru-dev` → Users → (usuario) → Add user to group**.

---

## 6. Cargar el banco de frases y comprobar

Como **Administrador**:

1. **Banco de frases → Seleccionar archivo** → `datos/banco_inicial_aru_350.csv`. Debe decir **350 importadas · 0 rechazadas**.
2. Con otra cuenta (o la misma, que también es colaboradora), graba 2 o 3 tarjetas **desde un celular real**.
3. **Auditoría:** escucha el audio, aprueba una y rechaza otra.
4. **Dashboard** e **Historial:** aparecen los datos.
5. **Exportar dataset:** en AWS la cola se procesa sola; en unos segundos aparece **Descargar**. Abre el CSV y comprueba que no tiene correos ni nombres.

Si todo eso funciona, el despliegue está completo (criterio de T7.3).

### 6.1 Cómo interpretar las alarmas de CloudWatch

En **CloudWatch → Alarmas**, las alarmas del stack aparecen con el prefijo `aru-dev-`:

| Alarma | Qué significa |
|---|---|
| `*FunctionErrorsAlarm` | Tasa de errores de una Lambda > 5 % en 5 minutos. Revisa **CloudWatch Logs** de esa función. |
| `ExportFunctionDurationAlarm` | `ExportFunction` superó 240 s. Revisa el tamaño de la exportación, los logs y el estado del job. |
| `AruHttpApi5xxAlarm` | El HTTP API devolvió errores 5XX. Revisa los logs de las Lambdas y los accesos a API Gateway. |

Los logs se conservan **7 días**. La alarma de Budgets se configura con `BudgetNotificationEmail`; confirma el correo de suscripción que envía AWS para que las alertas de USD 15 y USD 19 lleguen de verdad.

---

## 7. (Opcional) Habilitar «Continuar con Google»

Sin esto, el login funciona con correo y contraseña. Para agregar Google:

1. En **Google Cloud Console → APIs y servicios → Credenciales → Crear ID de cliente OAuth** (tipo *Aplicación web*):
   - **Orígenes autorizados de JavaScript:** `https://<VITE_COGNITO_HOSTED_UI_DOMAIN>`
   - **URI de redireccionamiento autorizados:** `https://<VITE_COGNITO_HOSTED_UI_DOMAIN>/oauth2/idpresponse`
   - Configura también la pantalla de consentimiento (nombre de la app, correo de soporte).
2. Guarda el **client secret** en AWS sin subirlo al repo:

   ```bash
   read -rsp "Google Client Secret: " GOOGLE_CLIENT_SECRET; echo
   aws ssm put-parameter --name /aru/google/client_secret --type SecureString \
     --value "$GOOGLE_CLIENT_SECRET" --region us-east-2 --overwrite
   unset GOOGLE_CLIENT_SECRET
   ```

3. Agrega el **client ID** al despliegue: en `samconfig.toml`, añade `GoogleClientId=<client-id>.apps.googleusercontent.com` a `parameter_overrides` y ejecuta `sam build && sam deploy`.
4. Carga el secreto en Cognito:

   ```bash
   scripts/configure-google-idp.sh aru-dev
   ```

5. En Cloudflare, pon `VITE_COGNITO_GOOGLE=true` y **Retry deployment**. El login muestra el botón **«Continuar con Google»**, y la página de Cognito también lo ofrece.

Si una persona usa Google y también se registró con correo, son dos cuentas en Cognito con el mismo correo. `set-role.sh` asigna el rol a las dos.

---

## 8. Problemas frecuentes

| Síntoma | Causa | Solución |
|---|---|---|
| Cognito muestra `redirect_mismatch` o `Invalid redirect_uri` | `FrontendOrigin` no coincide con la dirección de Cloudflare | Paso 4: misma dirección exacta, con `https://` y sin `/` final |
| La página carga pero las acciones fallan con error de red o CORS | La API no acepta la dirección de Cloudflare | Igual que arriba; después de `sam deploy`, recarga la página |
| No llega el código de verificación | El correo de Cognito por defecto tiene un límite diario (~50) y puede caer en spam | Revisa spam; para muchos usuarios, configurar Amazon SES en Cognito |
| Después de asignar el rol sigue sin ver el panel | El token guarda los roles al iniciar sesión | Cerrar sesión y volver a entrar |
| `set-role.sh` dice que no hay usuario con ese correo | No se registró o lo hizo con otro correo | Que se registre primero; revisa con `--listar` |
| Cloudflare: el build falla | Carpeta raíz o comando mal configurados | Root `plataforma_Amta/frontend`, comando `npm run build`, salida `dist`, `NODE_VERSION=26` |
| Cloudflare: la página dice que el inicio de sesión no está configurado | Faltan variables `VITE_COGNITO_*` | Agrégalas y **Retry deployment** |
| La página de Cognito está en inglés | El Hosted UI clásico no se traduce | Esperado; opcionalmente activar *Managed login* en Cognito y personalizarlo |
| `sam deploy` dice que el stack está en `ROLLBACK_COMPLETE` | Un despliegue anterior falló y quedó el stack vacío | `sam delete --stack-name aru-dev --region us-east-2 --no-prompts` y vuelve a desplegar |
| `sam deploy` falla con *explicit deny in a service control policy* | La región está bloqueada en esa cuenta | En «Paper A Dev», usa `us-east-2` (ya está en `samconfig.toml`; no pases `--region us-east-1`). En otra cuenta, comprueba la región como en 1.1 |
| `sam deploy` falla con *not authorized to perform* (sin SCP) | A tu usuario le falta un permiso | El error dice qué acción falta; pídesela al docente o administrador de la cuenta |
| `Unable to locate credentials` o `ExpiredToken` | La terminal no tiene sesión de AWS o expiró | Repite `aws login --region us-east-2` (o `aws configure`) |

---

## 9. Costos y limpieza

- Con poco uso, Lambda, API Gateway, DynamoDB (on-demand), SQS y Cognito quedan dentro de la capa gratuita o cuestan centavos. S3 cobra por almacenamiento de audios.
- Cloudflare Pages es gratuito para este uso.
- Para borrar todo el backend: `sam delete --stack-name aru-dev --region us-east-2`. Ojo: borra usuarios y datos. Si el bucket de audios tiene archivos, hay que vaciarlo antes.
