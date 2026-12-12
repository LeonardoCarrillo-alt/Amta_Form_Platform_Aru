# Aru — Diseño técnico

**Versión:** 1.4  
**Versiones anteriores:** v1.3  
**Fuente:** PRD Aru v1.4 (`PRD.md`) · `specs/requirements.md` v1.4  
**Región AWS:** us-east-2 (Ohio). La organización de la cuenta Paper A Dev bloquea el uso de us-east-1 mediante una política SCP (ver docs/despliegue.md, sección 1.1).
**Cuenta AWS:** Paper A Dev
**Runtime:** Node.js 26.x (nodejs26.x) — Active LTS desde octubre de 2026. Lanzado en mayo de 2026 y disponible en AWS Lambda. (DP-1: disponibilidad y compatibilidad validadas en us-east-2 mediante el despliegue de prueba del 11 de diciembre de 2026).
**Cambios respecto a v1.3:** corregido runtime propuesto a `nodejs26.x` (Active LTS); batch-cleanup usa tres Queries separadas por estado (no `IN` en PK); SQS `VisibilityTimeout` = 1800 s; corregida idempotencia de respuestas a `TransactWriteItems` atómica; corregida búsqueda por frase (campo `texto_es` desnormalizado en `Revisiones`); corregida consulta de métricas de colaboradores activos (tres Queries por estado); exportación reanudable con checkpoints; `GET /admin/export/{job_id}` genera presigned URL al momento de la consulta; corregido flujo de primer login con API Amplify v6; DP-8 marcado como deshabilitado por defecto; corregida atomicidad del cleanup (TransactWriteItems por par asignación-reserva); aclarado que `active_batch_id` se limpia al terminar la compensación, no antes.

---

## Índice

1. [Arquitectura general](#1-arquitectura-general)
2. [Componentes y contratos de integración](#2-componentes-y-contratos-de-integración)
3. [Modelo de datos — DynamoDB](#3-modelo-de-datos--dynamodb)
4. [API — Contratos por ruta](#4-api--contratos-por-ruta)
5. [Flujos principales](#5-flujos-principales)
6. [Frontend — Estructura y componentes](#6-frontend--estructura-y-componentes)
7. [Backend — Estructura y responsabilidades](#7-backend--estructura-y-responsabilidades)
8. [Infraestructura AWS — SAM](#8-infraestructura-aws--sam)
9. [Seguridad](#9-seguridad)
10. [Monitoreo y costos](#10-monitoreo-y-costos)
11. [Decisiones de diseño pendientes](#11-decisiones-de-diseño-pendientes)

---

## 1. Arquitectura general

```
Navegador (React SPA)
        │  HTTPS
        ▼
Cloudflare Pages      ← configurado por separado; NO es un recurso SAM
        │               Variables de entorno = outputs del stack SAM
        │  JWT (Cognito)
        ▼
Amazon API Gateway (HTTP API)
        │  Autorizador JWT nativo
        ▼
AWS Lambda (Node.js 26.x + TypeScript)
   ├── me             → DynamoDB: Usuarios
   ├── batches        → DynamoDB: Lotes, Lexico_Base, Asignaciones, Usuarios
   ├── responses      → DynamoDB: Respuestas, Lotes, Asignaciones,
   │                              Usuarios, Idempotency, Lexico_Base
   │                  → S3: HeadObject para validar audio
   ├── upload-url     → S3: presigned POST (CreatePresignedPost)
   ├── lexicon        → DynamoDB: Lexico_Base
   ├── reviews        → DynamoDB: Revisiones, Respuestas, Lexico_Base, Usuarios
   │                  → S3: presigned GET para audio
   ├── metrics        → DynamoDB: Respuestas (GSI)
   ├── export         → DynamoDB: Respuestas (GSI)
   │                  → S3: escribe archivo, presigned GET
   │                  → SQS: recibe trabajos de exportación
   ├── users          → DynamoDB: Usuarios
   └── batch-cleanup  → DynamoDB: Lotes (GSI), Asignaciones, Lexico_Base
                        invocado por EventBridge
        │
        ├── Amazon DynamoDB (7 tablas, PAY_PER_REQUEST)
        └── Amazon S3 (bucket privado, SSE-S3)

Amazon Cognito
   ├── User Pool + Hosted UI + correo/contraseña + Google IdP opcional
   └── Grupos: Admins | Reviewers | Collaborators

Amazon SQS
   └── ExportQueue (+ DLQ) → export Lambda
```

**Alojamiento del frontend:** Cloudflare Pages (cuenta de Amta AI) compila `plataforma_Amta/frontend` desde GitHub (`npm run build` → `dist`). Los outputs SAM (`ApiBaseUrl`, `UserPoolId`, `UserPoolClientId`, `CognitoHostedUIDomain`) se cargan como variables `VITE_*` del proyecto de Pages; `scripts/load-env.sh` las genera. *(DP-12 resuelta: Cloudflare Pages en lugar de Amplify Hosting. La librería `aws-amplify` del frontend solo implementa el login con Cognito.)*

---

## 2. Componentes y contratos de integración

### 2.1 Amazon Cognito

**Responsable:** Sebastián Chacón

**Recursos SAM requeridos:**
- `AruUserPool` — User Pool con correo/contraseña verificado y Google como IdP externo opcional (`Condition: HasGoogle`).
- `AruUserPoolDomain` — dominio del Hosted UI (ej. `aru-prod.auth.us-east-2.amazoncognito.com`).
- `AruGoogleIdP` — `AWS::Cognito::UserPoolIdentityProvider` con `ProviderType: Google`; solo se crea cuando `GoogleClientId` tiene un valor real.
- `AruUserPoolClient` — sin `client_secret` (SPA pública), `AllowedOAuthFlows: code`, `CallbackURLs`, `LogoutURLs`, scopes `openid email profile`.
- `AdminsGroup`, `ReviewersGroup`, `CollaboratorsGroup` — `AWS::Cognito::UserPoolGroup`.

**Flujo de asignación de grupo inicial:**
1. El usuario inicia sesión por primera vez con correo/contraseña de Cognito o, si está habilitado, con Google.
2. `GET /me` lo busca por `cognito_sub` en el GSI de `Usuarios`. Si no existe, lo crea con `grupo: "Collaborators"`.
3. La Lambda `me` llama a `cognito-idp:AdminAddUserToGroup` para añadir al usuario al grupo `Collaborators` en Cognito.
4. El token del usuario no incluye el grupo en la primera petición porque el `AdminAddUserToGroup` ocurre durante `GET /me`, que se ejecuta con el token inicial. Para obtener el token actualizado con el claim `cognito:groups`, el frontend llama a `fetchAuthSession({ forceRefresh: true })` (API de `@aws-amplify/auth` v6) después de recibir la respuesta de `GET /me`. Solo entonces procede a navegar a rutas que requieren el grupo. Ninguna otra ruta del backend debe permitir el acceso a un usuario que todavía no tenga el grupo `Collaborators` asignado en su token.
5. Los grupos `Admins` y `Reviewers` se asignan exclusivamente mediante un procedimiento administrativo manual (`aws cognito-idp admin-add-user-to-group`) o desde la consola AWS. Ningún usuario puede asignarse a sí mismo privilegios administrativos.

**Secreto de Google OAuth:** se guarda en AWS SSM Parameter Store como `SecureString` bajo la ruta `/aru/google/client_secret`. El recurso `AruGoogleIdP` en SAM **no** puede referenciar este secreto directamente con `!Sub '{{resolve:ssm-secure:...}}'` porque la propiedad `ProviderDetails` de `AWS::Cognito::UserPoolIdentityProvider` no soporta referencias SSM seguras en CloudFormation. La estrategia es:
- El stack SAM crea el recurso `AruGoogleIdP` con un placeholder en `ProviderDetails`.
- Un script post-despliegue `scripts/configure-google-idp.sh` lee el secreto de SSM y actualiza el Identity Provider usando `aws cognito-idp update-identity-provider`. Ver tarea T1.1b.

**Contrato con frontend:**
- `@aws-amplify/auth` v6: Cognito Hosted UI (correo/contraseña o Google opcional) → callback → token JWT.
- El token incluye `cognito:groups` como claim. Se usa en cada petición a la API: `Authorization: Bearer <token>`.
- `signOut()` invalida la sesión local y redirige al Hosted UI para logout global.

**Contrato con backend:**
- API Gateway valida firma y expiración del token antes de invocar cualquier Lambda.
- Cada Lambda extrae `cognito:groups` de `event.requestContext.authorizer.jwt.claims["cognito:groups"]`. Si el grupo no coincide con el requerido, retorna 403.

**Outputs SAM:**
- `UserPoolId`
- `UserPoolClientId`
- `CognitoHostedUIDomain`

---

### 2.2 API Gateway (HTTP API)

**Responsable:** Sebastián Chacón (infraestructura) / Leonardo Carrillo (implementación de rutas)

**CORS:** Dos configuraciones según entorno:
- Desarrollo: `AllowOrigins: ["http://localhost:5173"]`
- Producción: `AllowOrigins: ["https://<proyecto>.pages.dev"]` — el dominio exacto se inyecta como parámetro SAM en el despliegue.

`AllowHeaders: Authorization, Content-Type, Idempotency-Key`  
`AllowMethods: GET, POST, PUT, DELETE`  
`MaxAge: 300`

**Formato de respuesta estándar:**
- Éxito: `{ "data": { ... } }`
- Error: `{ "error": "mensaje legible", "code": "codigo_maquina" }`
- Códigos HTTP: 200, 201, 202, 204, 400, 403, 404, 409, 500

**Output SAM:** `ApiBaseUrl`

---

### 2.3 AWS Lambda

**Responsable:** Leonardo Carrillo

**Runtime:** `nodejs26.x`. Empaquetado con `esbuild` (un bundle minificado por función).

**Estructura interna de cada función:**
```
handler.ts       ← extrae body/params del evento, llama al servicio
validator.ts     ← valida y parsea con zod
service.ts       ← lógica de negocio pura
repository.ts    ← acceso a DynamoDB y S3
```

**Variables de entorno inyectadas por SAM:**
- `TABLE_LEXICO`, `TABLE_USUARIOS`, `TABLE_LOTES`, `TABLE_RESPUESTAS`
- `TABLE_REVISIONES`, `TABLE_ASIGNACIONES`, `TABLE_IDEMPOTENCY`
- `AUDIO_BUCKET_NAME`
- `AUDIO_PRESIGNED_TTL_SECONDS` (default: 900)
- `BATCH_EXPIRY_HOURS` (default: 72)
- `EXPORT_QUEUE_URL`
- `N_MAX` (default: 5, DP-3)
- `ENVIRONMENT` (`dev` | `prod`)

---

### 2.4 Amazon DynamoDB

**Responsable:** Leonardo Carrillo (patrones de acceso) / Sebastián Chacón (recursos SAM)  
**Modo:** PAY_PER_REQUEST en todas las tablas. Ver sección 3.

---

### 2.5 Amazon S3

**Responsable:** Sebastián Chacón  
**Bucket:** `aru-audio-<account-id>-<env>` — el sufijo de Account ID garantiza unicidad global.

**Convención de nombres de objetos:**
- Audio principal: `audios/{speaker_uuid}/{respuesta_id}.{webm|mp4}`
- Audio de variante: `audios/{speaker_uuid}/{respuesta_id}_v{n}.{webm|mp4}`
- Exportaciones activas: `exports/{job_id}.{csv|jsonl}`
- Estado de trabajos de exportación: `exports/jobs/{job_id}.json`

**Flujo de subida de audio — presigned POST:**

> La clave `respuesta_id` es generada por el **frontend** antes de solicitar la URL firmada. El mismo UUID se usa en `POST /audio-upload-url`, en la clave S3 y en `POST /responses`.

1. Frontend genera un UUID v4 como `respuesta_id` y lo persiste en `localStorage`.
2. Frontend llama a `POST /audio-upload-url` con `{ respuesta_id, lote_id, palabra_id, content_type, variante_index }`.
3. Lambda `upload-url` valida los parámetros: verifica que el `lote_id` pertenece al usuario, que el `palabra_id` está en el lote, y que el `content_type` es `audio/webm` o `audio/mp4`. El `speaker_uuid` lo extrae del token, nunca del body.
4. Lambda genera una presigned POST mediante `CreatePresignedPost` con:
   - `Key`: `audios/{speaker_uuid}/{respuesta_id}.{ext}` (ext calculada del content_type)
   - Condición `content-length-range: [1, 10485760]` (máx 10 MB)
   - Condición `Content-Type` fijo al valor validado
   - Expiración: 900 s (15 min)
5. Lambda retorna `{ url, fields, audio_key }`.
6. Frontend construye `FormData` con todos los `fields` + el Blob en el campo `file`. Hace `fetch(url, { method: "POST", body: formData })` directamente a S3.
7. S3 aplica las condiciones de la política. Un archivo > 10 MB recibe 400.

**Configuración del bucket:**
- Block Public Access: todos los ajustes activados.
- Cifrado: SSE-S3.
- Versionado: desactivado.
- CORS:
  ```yaml
  CorsConfiguration:
    CorsRules:
      - AllowedOrigins: ["https://<frontend-domain>", "http://localhost:5173"]
        AllowedMethods: [POST, GET]
        AllowedHeaders: ["*"]
        MaxAge: 3000
  ```

---

### 2.6 Amazon SQS (exportación asíncrona)

**Responsable:** Sebastián Chacón (cola e infra) / Leonardo Carrillo (lógica de procesamiento)

- `ExportQueue`: cola estándar, `VisibilityTimeout: 1800 s` (30 minutos — mayor que el timeout de `ExportFunction` de 300 s, con margen amplio para acomodar reintentos y latencia). Un mensaje SQS puede ser entregado más de una vez en casos excepcionales; la Lambda de exportación debe ser idempotente usando el `job_id` y el checkpoint.
- `ExportDLQ`: dead-letter queue, `maxReceiveCount: 3`.
- `ExportFunction` atiende tanto el evento HTTP (`POST /admin/export`) como el evento SQS.

---

### 2.7 Frontend (React SPA)

**Responsable:** Joaquin Bermejo

**Stack:** React + Vite + TypeScript. Las versiones exactas deben resolverse en T0.1 (ver `specs/audit.md` §6). El diseño especifica React 18 y TypeScript 5.x estable; el `package.json` actual del repositorio usa React 19 y TypeScript 7 beta. La decisión de versión es tarea de Entrega 1.

**Consume:**
- Outputs SAM: `ApiBaseUrl`, `UserPoolId`, `UserPoolClientId`, `CognitoHostedUIDomain`
- API Gateway (todas las rutas)
- S3 vía presigned POST (subida de audio)

---

## 3. Modelo de datos — DynamoDB

### Resumen

| Tabla | PK | SK | GSI |
|-------|----|----|-----|
| `Lexico_Base` | `palabra_id` | — | `estado-creado_en-index` |
| `Usuarios` | `user_id` | — | `cognito_sub-index`, `estado_verificacion-index` |
| `Lotes` | `lote_id` | — | `user_id-estado-index`, `estado-ultima_actividad-index` |
| `Asignaciones` | `user_id` | `palabra_id` | — |
| `Respuestas` | `respuesta_id` | — | `estado_revision-timestamp-index`, `palabra_id-timestamp-index` |
| `Revisiones` | `revision_id` | — | `respuesta_id-fecha-index`, `revisor_id-fecha-index` |
| `Idempotency` | `idempotency_key` | — | — (TTL en `expires_at`) |

---

### 3.1 Tabla `Lexico_Base`

**PK:** `palabra_id` (S, UUID)

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `palabra_id` | S | UUID generado al importar |
| `texto_es` | S | Texto en español |
| `tipo` | S | `"palabra"` \| `"frase"` |
| `categoria` | S | Categoría temática |
| `estado` | S | `"pendiente"` \| `"asignada"` \| `"completada"` \| `"rechazada"` |
| `aprobadas_texto` | N | Respuestas de texto con `estado_revision = "aprobada"`. Solo se incrementa al aprobar, se decrementa al rechazar. No se toca en `POST /responses`. |
| `aprobadas_audio` | N | Ídem para audio. |
| `reservas_activas` | N | Número de asignaciones en estado `"asignada"` actualmente. Se incrementa al crear el lote (una reserva por elemento), se decrementa cuando la asignación pasa a `"respondida"`, `"saltada"` o `"liberada"`. |
| `creado_en` | S | ISO 8601 UTC |

**Condición de elegibilidad para asignación (P0):**
- `estado` ≠ `"completada"` y ≠ `"rechazada"`
- `aprobadas_texto + reservas_activas < N_máx`
- `aprobadas_audio + reservas_activas < N_máx`

**Estado `"rechazada":** permite a un administrador excluir un elemento del banco. Requiere el endpoint `PUT /admin/lexicon/{palabra_id}` (ver §4.4). Sin ese endpoint, no se expone el estado a usuarios ni a la lógica de asignación.

**GSI:** `estado-creado_en-index` → PK `estado`, SK `creado_en`.

---

### 3.2 Tabla `Usuarios`

**PK:** `user_id` (S, UUID seudónimo = Speaker_UUID)

**Acceso IAM:** `me`, `batches` (GetItem para `estado_cuenta`), `responses` (GetItem para `variante_dialectal`), `upload-url` (solo lectura: `Query` en el GSI `cognito_sub-index` para resolver el Speaker_UUID), `reviews`, `users`, `export` y `batch-cleanup` (UpdateItem de `active_batch_id`). Ver §8.3.

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `user_id` | S | Speaker_UUID. Nunca expuesto junto con datos personales. |
| `cognito_sub` | S | Sub del token Cognito. Solo para login. Nunca en respuestas de API ni exportaciones. |
| `email` | S | Email de Google. Solo uso interno del equipo admin. |
| `nombre` | S | Nombre de Google. Solo uso interno. |
| `grupo` | S | `"Admins"` \| `"Reviewers"` \| `"Collaborators"` |
| `variante_dialectal` | S | Región opcional del perfil |
| `forma_aprendizaje` | S | Opcional |
| `consentimiento_version` | S | Versión aceptada. Nulo si no ha aceptado. |
| `consentimiento_fecha` | S | ISO 8601 UTC |
| `estado_verificacion` | S | `"nuevo"` \| `"verificado"` — progreso en el proceso de verificación de calidad |
| `estado_cuenta` | S | `"activo"` \| `"suspendido"` — estado de acceso a la plataforma |
| `active_batch_id` | S | `lote_id` del lote activo actual, o `null`. Usado como bloqueo atómico: impide crear dos lotes activos simultáneamente mediante escritura condicional. |
| `primeras_revisiones_completadas` | N | Cuántas de las primeras 20 respuestas del ciclo actual han sido revisadas (primera revisión). Se incrementa una sola vez por respuesta, usando el campo `contada_en_verificacion` de `Respuestas` como guardia. |
| `primeras_aprobadas` | N | Cuántas de las primeras 20 han sido aprobadas en su primera revisión (ciclo actual). |
| `orden_verificacion_ciclo` | N | Contador de ciclos. Inicia en 1; se incrementa en 1 cada vez que un administrador revierte la verificación. Las respuestas de ciclos anteriores (`ciclo_verificacion < orden_verificacion_ciclo`) no se contabilizan en el ciclo nuevo. |
| `total_aportes` | N | Respuestas guardadas (no saltadas). |
| `total_aprobados` | N | Respuestas con `estado_revision = "aprobada"`. |
| `muestreo_contador` | N | Contador cíclico 0–9 para colaboradores verificados. Cada respuesta lo incrementa; cuando llega a 1 (cada 10), la tarjeta entra a la cola manual. |

**GSI 1:** `cognito_sub-index` → PK `cognito_sub`.  
**GSI 2:** `estado_verificacion-index` → PK `estado_verificacion`.

---

### 3.3 Tabla `Lotes`

**PK:** `lote_id` (S, UUID)

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `lote_id` | S | UUID |
| `user_id` | S | Speaker_UUID |
| `palabra_ids` | L | Lista ordenada de IDs del lote |
| `palabras_adquiridas` | N | Cuántos elementos ya tienen su reserva adquirida en `Lexico_Base`. Permite al cleanup liberar solo las realmente adquiridas. |
| `indice_actual` | N | Índice 0-based de la próxima tarjeta pendiente |
| `estado` | S | `"provisionando"` \| `"activo"` \| `"completado"` \| `"vencido"` \| `"fallido"` \| `"fallido_compensado"` |
| `ultima_actividad` | S | ISO 8601 UTC. Actualizado en cada `POST /responses`. |
| `creado_en` | S | ISO 8601 UTC |

**Estados de `Lotes`:**
- `"provisionando"`: el lote fue creado (registro existe) pero las escrituras de Asignaciones y Lexico_Base aún no terminaron. Se libera tras 30 minutos de inactividad (ventana de seguridad para lotes grandes).
- `"activo"`: creación completada. El colaborador puede traducir.
- `"completado"`: el colaborador terminó todas las tarjetas.
- `"vencido"`: 72 h de inactividad. batch-cleanup lo marcó como vencido.
- `"fallido"`: alguna fase de escritura falló. Pendiente de compensación.
- `"fallido_compensado"`: el cleanup liberó las reservas del lote fallido.

**GSI 1:** `user_id-estado-index` → PK `user_id`, SK `estado`.  
**GSI 2:** `estado-ultima_actividad-index` → PK `estado`, SK `ultima_actividad`. Permite al batch-cleanup encontrar globalmente todos los lotes vencidos o fallidos sin conocer los `user_id`.

---

### 3.4 Tabla `Asignaciones`

**PK:** `user_id` (S) · **SK:** `palabra_id` (S)

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `user_id` | S | Speaker_UUID |
| `palabra_id` | S | FK a `Lexico_Base` |
| `lote_id` | S | Lote en el que fue asignado |
| `estado` | S | `"asignada"` \| `"respondida"` \| `"saltada"` \| `"liberada"` |
| `asignado_en` | S | ISO 8601 UTC |

**Estados de `Asignaciones`:**
- `"asignada"`: reserva activa, aún no respondida.
- `"respondida"`: el colaborador guardó su traducción.
- `"saltada"`: el colaborador usó «Saltar».
- `"liberada"`: el lote venció o falló; la reserva fue liberada. El elemento nunca vuelve a asignarse al mismo usuario.

**Sin GSI:** la PK compuesta `(user_id, palabra_id)` es el único acceso necesario. Para listar todas las asignaciones de un usuario, se usa `Query` con `KeyConditionExpression: user_id = :uid`, que es eficiente sin GSI porque `user_id` es la partition key.

---

### 3.5 Tabla `Respuestas`

**PK:** `respuesta_id` (S, UUID generado por el **frontend**)

> **Generación del `respuesta_id`:** a partir de v1.3, el frontend genera el UUID antes de solicitar la presigned POST URL. El backend valida que sea un UUID v4 válido y que no exista ya un registro con ese ID para ese usuario. Esto elimina la inconsistencia de v1.2 donde el ID se generaba en el backend pero se necesitaba antes.

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `respuesta_id` | S | UUID v4 generado por el frontend |
| `palabra_id` | S | FK a `Lexico_Base` |
| `speaker_uuid` | S | FK a `Usuarios.user_id` |
| `lote_id` | S | FK a `Lotes` |
| `texto_es` | S | Copia del texto para consistencia en exportación |
| `traduccion_aymara` | S | Traducción principal. Ausente si `saltada = true`. |
| `audio_key` | S | Ruta S3. Ausente si `saltada = true`. |
| `duracion_audio_seg` | N | Duración en segundos. Enviado por el cliente. Ausente si `saltada = true`. |
| `variantes` | L | Lista de `{ texto: S, region?: S, audio_key?: S, duracion_audio_seg?: N }` |
| `comentario` | S | Comentario opcional |
| `saltada` | BOOL | `true` si el colaborador usó «Saltar» |
| `estado_revision` | S | `"pendiente"` \| `"aprobada"` \| `"rechazada"`. Ausente si `saltada = true`. |
| `en_revision_hasta` | S | ISO 8601 UTC. Expiración de la reserva de auditoría. |
| `en_revision_por` | S | Speaker_UUID del revisor que tiene la reserva. |
| `variante_dialectal` | S | Copiado de `Usuarios.variante_dialectal` al guardar. Para métricas sin join. |
| `tipo` | S | Copiado de `Lexico_Base.tipo`. Para métricas sin join. |
| `categoria` | S | Copiado de `Lexico_Base.categoria`. Para métricas sin join. |
| `orden_colaborador` | N | Número de secuencia de esta respuesta para el colaborador (1, 2, 3…), basado en `total_aportes + 1` antes de incrementar. Las respuestas con `orden_colaborador <= 20` son las elegibles para el ciclo de verificación inicial. |
| `ciclo_verificacion` | N | Valor de `orden_verificacion_ciclo` del colaborador al momento de guardar. Permite saber a qué ciclo pertenece si se revierte y reinicia la verificación. |
| `contada_en_verificacion` | BOOL | `true` si ya fue contabilizada en `primeras_revisiones_completadas` / `primeras_aprobadas`. Se actualiza con `UpdateItem` condicional para garantizar un único conteo. |
| `timestamp` | S | ISO 8601 UTC de creación |

**GSI 1:** `estado_revision-timestamp-index` → PK `estado_revision`, SK `timestamp`.  
Proyección: `ALL` (necesario para exportación y métricas que leen todos los campos).

**GSI 2:** `palabra_id-timestamp-index` → PK `palabra_id`, SK `timestamp`.  
Proyección: `INCLUDE` — atributos proyectados: `speaker_uuid`, `estado_revision`, `traduccion_aymara`.

---

### 3.6 Tabla `Revisiones`

**Solo inserción.** PK: `revision_id` (S, UUID)

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `revision_id` | S | UUID |
| `respuesta_id` | S | FK a `Respuestas` |
| `revisor_id` | S | Speaker_UUID del revisor. Valor `"SYSTEM"` si es aprobación automática (DP-8). |
| `decision` | S | `"aprobada"` \| `"rechazada"` |
| `tipo_revision` | S | `"manual"` \| `"automatica"` |
| `motivo` | S | Obligatorio si `decision = "rechazada"`. Uno de los cuatro valores de F6.3. |
| `comentario` | S | Obligatorio si rechazada, opcional si aprobada |
| `estado_anterior` | S | Estado de la respuesta antes de esta decisión (para auditoría de transiciones) |
| `fecha` | S | ISO 8601 UTC |
| `categoria` | S | Copiado de `Respuestas.categoria` al insertar (para filtros en historial sin join) |
| `texto_es` | S | Copiado de `Respuestas.texto_es` al insertar. Permite `FilterExpression contains(texto_es, :frase)` en `GET /reviews` sin necesidad de join. El GSI `revisor_id-fecha-index` proyecta `ALL` para incluir este campo. |

**GSI 1:** `respuesta_id-fecha-index` → PK `respuesta_id`, SK `fecha`. Proyección: `ALL`.  
**GSI 2:** `revisor_id-fecha-index` → PK `revisor_id`, SK `fecha`. Proyección: `ALL` (incluye `texto_es` y `categoria` para soportar FilterExpression en `GET /reviews` sin scan adicional).

---

### 3.7 Tabla `Idempotency`

**PK:** `idempotency_key` (S, UUID generado por el cliente)

> **Propósito:** garantizar atomicidad. `PutItem` condicional con `attribute_not_exists(idempotency_key)` es una operación atómica en DynamoDB. Si dos peticiones llegan simultáneamente con la misma clave, solo una crea el registro; la otra recibe `ConditionalCheckFailedException` y retorna el `respuesta_id` original.

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `idempotency_key` | S | UUID enviado por el cliente en el header `Idempotency-Key` |
| `respuesta_id` | S | UUID del registro `Respuestas` creado con esta clave |
| `request_hash` | S | Hash SHA-256 del body de la solicitud. Si la misma clave llega con un body diferente, se retorna 409. |
| `expires_at` | N | **Unix epoch seconds** (entero). DynamoDB TTL opera sobre este campo. No usar ISO 8601. La expiración es asíncrona: no garantiza borrado exacto en el momento indicado, solo que el registro se borrará eventualmente después de esa marca. |

**TTL:** 24 horas desde la creación. Los reintentos dentro de 24 h reciben la respuesta original.

**Sin GSI.** El único acceso es por `idempotency_key`.

---

## 4. API — Contratos por ruta

Todas las rutas requieren `Authorization: Bearer <token>`.

### 4.1 Perfil y consentimiento

#### `GET /me`
- **Grupo:** todos los autenticados
- **Efecto al primer login:** crea el usuario en `Usuarios` con UUID nuevo, `grupo: "Collaborators"`, `estado_verificacion: "nuevo"`, `estado_cuenta: "activo"`. Llama a `cognito-idp:AdminAddUserToGroup` para asignar el grupo en Cognito.
- **Respuesta 200:**
  ```json
  {
    "user_id": "uuid",
    "grupo": "Collaborators",
    "variante_dialectal": "La Paz",
    "consentimiento_aceptado": true,
    "estado_cuenta": "activo",
    "lote_activo": { "lote_id": "uuid", "total": 20, "partial": false, "indice_actual": 7 }
  }
  ```

#### `POST /consent`
- **Grupo:** Collaborators
- **Body:** `{ "version": "1.0" }`
- **Idempotente:** misma versión → 200 con fecha original. Nueva versión → actualiza.
- **Respuesta 201:** `{ "fecha": "2026-12-01T10:00:00Z" }`

#### `PUT /me/profile`
- **Grupo:** Collaborators
- **Body:** `{ "variante_dialectal": "Oruro", "forma_aprendizaje": "nativo" }` (ambos opcionales)
- **Respuesta 200:** perfil actualizado.

---

### 4.2 Lotes

#### `POST /batches`
- **Grupo:** Collaborators
- **Precondiciones:** consentimiento aceptado; `estado_cuenta = "activo"`; sin lote activo.
- **Body:** `{ "tamano": 20 }` — valores válidos: 10, 20, 50, 100, 500

**Estrategia de creación — bloqueo atómico y dos fases:**

**Fase de selección (lecturas):**
1. `GetItem` en `Usuarios` para verificar consentimiento y `estado_cuenta`.
2. Verificar `active_batch_id` en `Usuarios`: si no es nulo, retorna 409.
3. `Query` en `Asignaciones` con PK `user_id` para obtener todos los `palabra_id` ya asignados.
4. `Query` en `Lexico_Base` (GSI `estado-creado_en-index`) para seleccionar N elementos elegibles: `estado ≠ completada/rechazada` Y `aprobadas_texto + reservas_activas < N_máx` Y `aprobadas_audio + reservas_activas < N_máx` Y `palabra_id ∉ asignaciones_previas`.
5. Si hay menos de N disponibles: usar todos los disponibles. Si hay 0: retornar `400 sin_elementos_disponibles`.

**Fase de escritura para lotes ≤ 49 elementos:**

Una única `TransactWriteItems` (máx 100 acciones, 4 MB) con:
- 1 `PutItem` en `Lotes` (estado `"activo"`)
- 1 `UpdateItem` en `Usuarios`: establecer `active_batch_id = lote_id` con condición `attribute_not_exists(active_batch_id) OR active_batch_id = :null` (bloqueo atómico)
- N `PutItem` en `Asignaciones` (estado `"asignada"`)
- N `UpdateItem` condicional en `Lexico_Base`: incrementar `reservas_activas`, condición `aprobadas_texto + reservas_activas < N_máx`

Límite seguro: 1 (Lote) + 1 (Usuario) + 49 (Asignaciones) + 49 (Lexico) = 100 acciones exactas para N=49.

**Fase de escritura para lotes > 49 elementos:**
1. `PutItem` en `Lotes` con estado `"provisionando"`, `palabras_adquiridas = 0`.
2. `UpdateItem` en `Usuarios`: establecer `active_batch_id = lote_id` con la misma condición de bloqueo.
3. Procesar en bloques de 49: por cada bloque, `PutItem` en `Asignaciones` + `UpdateItem` condicional en `Lexico_Base`. Incrementar `palabras_adquiridas` en `Lotes` al finalizar cada bloque exitosamente.
4. Al terminar todos los bloques: `UpdateItem` en `Lotes` cambiando estado a `"activo"`.
5. **Compensación si falla un bloque:** el `Lote` queda en `"fallido"`. El campo `palabras_adquiridas` indica cuántas reservas están activas. El `active_batch_id` del usuario **permanece** hasta que el batch-cleanup complete la compensación — el colaborador no puede crear otro lote mientras la compensación no finalice. El batch-cleanup libera exactamente esas reservas, pone el lote en `"fallido_compensado"` y solo entonces limpia `active_batch_id` en `Usuarios`.

> **Límite de DynamoDB confirmado:** `TransactWriteItems` acepta hasta 100 acciones, agrega hasta 4 MB y no permite dos acciones sobre el mismo ítem. El diseño respeta todos estos límites.

- **Respuesta 201:** `{ "lote_id": "uuid", "total": 15, "requested_size": 20, "partial": true, "indice_actual": 0 }`  
  (`partial: true` cuando `total < requested_size`)
- **Respuesta 400:** `{ "error": "sin_elementos_disponibles" }`
- **Respuesta 409:** `{ "error": "lote_activo_existente", "lote_id": "uuid" }`

#### `GET /batches/current`
- **Grupo:** Collaborators
- **Respuesta 200:**
  ```json
  {
    "lote_id": "uuid",
    "indice_actual": 7,
    "total": 20,
    "partial": false,
    "tarjeta_actual": {
      "palabra_id": "uuid",
      "texto_es": "agua",
      "tipo": "palabra",
      "categoria": "naturaleza"
    }
  }
  ```
- **Respuesta 404:** sin lote activo.

---

### 4.3 Respuestas y audio

#### `POST /audio-upload-url`
- **Grupo:** Collaborators
- **Body:** `{ "respuesta_id": "uuid-v4", "lote_id": "uuid", "palabra_id": "uuid", "content_type": "audio/webm", "variante_index": null }`
- **Validaciones:**
  - `content_type` debe ser `"audio/webm"` o `"audio/mp4"`.
  - `respuesta_id` debe ser UUID v4 válido.
  - `lote_id` pertenece al usuario y está en estado `"activo"`.
  - `palabra_id` está en la posición `indice_actual` del lote.
  - `estado_cuenta = "activo"` y consentimiento aceptado.
  - El `speaker_uuid` lo extrae el backend del token; nunca del body.
- **Respuesta 200:**
  ```json
  {
    "url": "https://aru-audio-123456789-prod.s3.amazonaws.com/",
    "fields": {
      "key": "audios/{speaker_uuid}/{respuesta_id}.webm",
      "Content-Type": "audio/webm",
      "Policy": "...",
      "X-Amz-Signature": "...",
      "X-Amz-Credential": "...",
      "X-Amz-Date": "...",
      "X-Amz-Algorithm": "..."
    },
    "audio_key": "audios/{speaker_uuid}/{respuesta_id}.webm"
  }
  ```

#### `POST /responses`
- **Grupo:** Collaborators
- **Header:** `Idempotency-Key: <uuid-único-por-tarjeta>`
- **Body:**
  ```json
  {
    "respuesta_id": "uuid-v4",
    "palabra_id": "uuid",
    "lote_id": "uuid",
    "traduccion_aymara": "uma",
    "audio_key": "audios/...",
    "duracion_audio_seg": 4.2,
    "variantes": [{ "texto": "unu", "region": "Oruro" }],
    "comentario": "uso informal",
    "saltada": false
  }
  ```
- **Validaciones:** si `saltada = false`: `traduccion_aymara`, `audio_key`, `duracion_audio_seg` obligatorios. Si `saltada = true`: esos campos deben estar ausentes.
- **Idempotencia y persistencia — operación transaccional atómica:**

  > **Problema de atomicidad:** un `PutItem` condicional en `Idempotency` seguido de operaciones separadas no es atómico. Si la Lambda falla entre ambos pasos, queda una clave de idempotencia registrada sin respuesta, lo que impide reintentar. La solución es una única `TransactWriteItems` que incluya el registro de idempotencia y todas las modificaciones que deben ocurrir conjuntamente.

  **Paso previo (lectura):**
  - Verificar `estado_cuenta = "activo"`.
  - Leer el lote activo y confirmar que `palabra_id` está en la posición `indice_actual`.
  - Leer `variante_dialectal` de `Usuarios` para desnormalizar.
  - Si `saltada = false`, ejecutar `HeadObject` en S3 para validar el audio (DP-7 resuelto).

  **Verificación de idempotencia (antes de la transacción):**
  - Intentar leer `Idempotency` por `idempotency_key` con lectura consistente.
  - Si ya existe y `request_hash` coincide → retornar 200 con `{ respuesta_id, ya_existia: true }`.
  - Si ya existe y `request_hash` difiere → retornar 409.
  - Si no existe → proceder a la transacción.

  > **Nota:** la lectura previa y la condición `attribute_not_exists` dentro de la transacción protegen conjuntamente contra duplicados. La condición dentro de `TransactWriteItems` sigue siendo necesaria porque otra petición puede haber insertado la clave entre la lectura previa y la transacción.

  **Transacción `TransactWriteItems` (máx 100 acciones, 4 MB):**
  ```
  1. PutItem en Idempotency
       Condición: attribute_not_exists(idempotency_key)
       {idempotency_key, respuesta_id, request_hash, expires_at}

  2. PutItem en Respuestas
       {respuesta_id, palabra_id, speaker_uuid, lote_id, texto_es,
        traduccion_aymara, audio_key, duracion_audio_seg, variantes,
        comentario, saltada, estado_revision, variante_dialectal, tipo, categoria, timestamp}

  3. UpdateItem en Asignaciones
       Condición: estado = "asignada"
       Actualiza: estado → "respondida" | "saltada"

  4. UpdateItem en Lexico_Base
       Condición: reservas_activas >= 1
       Actualiza: reservas_activas - 1

  5. UpdateItem en Lotes
       Actualiza: indice_actual + 1, ultima_actividad = ahora
       (Si lote completado: además estado → "completado")

  6. UpdateItem en Usuarios (si saltada = false)
       Actualiza: total_aportes + 1
       (Si lote completado: además active_batch_id → null)
  ```

  **Acciones 7 y 8 (solo si DP-8 está aprobado y el colaborador es verificado y la tarjeta es de muestreo):**
  ```
  7. PutItem en Revisiones  ← solo con DP-8 aprobado
       {revision_id, respuesta_id, revisor_id: "SYSTEM",
        tipo_revision: "automatica", decision: "aprobada", fecha}

  8. UpdateItem en Lexico_Base  ← solo con DP-8 aprobado
       Actualiza: aprobadas_texto + 1, aprobadas_audio + 1
  ```

  > **Límites reales:** para el flujo normal (no DP-8), la transacción tiene 6 acciones. Con DP-8 activado, 8 acciones. Ambas están dentro del límite de 100. Se opera sobre 6 ítems distintos; ninguna acción repite el mismo ítem dentro de la transacción.

  > **Si la transacción falla** con `ConditionalCheckFailedException` en la acción 1 (idempotency): retornar la respuesta original. Si falla en otra acción (ej. 3 o 4): retornar 500 y permitir que el cliente reintente — la clave de idempotencia no quedó registrada, por lo que el reintento ejecutará la transacción nuevamente.

- **DP-8 — Aprobación automática (deshabilitada por defecto):** mientras DP-8 no esté aprobado por el equipo, **todas** las respuestas se guardan con `estado_revision = "pendiente"`, independientemente del `estado_verificacion` del colaborador. Las acciones 7 y 8 de la transacción solo se incluyen cuando DP-8 está explícitamente habilitado mediante la variable de entorno `ENABLE_AUTO_APPROVE=true`. No se ejecuta aprobación automática en producción hasta esa aprobación.
- **Respuesta 201:** `{ "respuesta_id": "uuid" }`

---

### 4.4 Léxico

#### `GET /admin/lexicon`
- **Grupo:** Admins
- **Query params:** `estado`, `tipo`, `categoria`, `limit`, `next_token`
- **Implementación:** GSI `estado-creado_en-index` para filtrar por estado sin scan.
- **Respuesta 200:** `{ "items": [...], "next_token": "..." }`

#### `POST /admin/lexicon`
- **Grupo:** Admins
- **Body:** `{ "texto_es": "luna", "tipo": "palabra", "categoria": "naturaleza" }`
- **Respuesta 201:** `{ "palabra_id": "uuid" }`

#### `POST /admin/lexicon/import`
- **Grupo:** Admins
- **Body:** `multipart/form-data` con campo `file` (CSV o Excel). Columnas: `texto_es`, `tipo`, `categoria`.
- **Lógica:** valida cada fila independientemente. Importa en bloques de 25 con `BatchWriteItem`. Reintenta `UnprocessedItems` máximo 3 veces.
- **Respuesta 200:** `{ "importadas": 48, "rechazadas": 2, "errores": [{ "fila": 12, "motivo": "..." }] }`

#### `PUT /admin/lexicon/{palabra_id}`
- **Grupo:** Admins
- **Body:** `{ "estado": "rechazada" }` — para excluir un elemento del banco.
- **Respuesta 200:** `{ "palabra_id": "uuid", "estado": "rechazada" }`

---

### 4.5 Revisiones

#### `GET /review/next`
- **Grupo:** Reviewers, Admins
- **Lógica:**
  1. `Query` en GSI `estado_revision-timestamp-index` donde `estado_revision = "pendiente"`. Filtra candidatos con `en_revision_hasta` ausente o expirado. La condición en el item base (`UpdateItem` condicional a continuación) garantiza que no se reserva una muestra que ya fue revisada desde que se leyó del GSI.
  2. Prioriza colaboradores con `estado_verificacion = "nuevo"` (campo `variante_dialectal` disponible en `Respuestas`; para el estado del colaborador se requiere un `GetItem` adicional en `Usuarios`).
  3. `UpdateItem` condicional en `Respuestas`: establece `en_revision_hasta = ahora + 10 min` y `en_revision_por = speaker_uuid_del_revisor`, con condición `estado_revision = "pendiente" AND (attribute_not_exists(en_revision_hasta) OR en_revision_hasta < :ahora)`. La condición sobre `estado_revision` impide reservar una muestra que ya fue revisada entre la lectura del GSI y la escritura.
  4. Si la condición falla: reintenta con la siguiente candidata. Máximo 3 reintentos.
  5. Genera presigned GET URL del `audio_key` (TTL 15 min).
- **Respuesta 200:** muestra completa con `audio_url` y `variantes[].audio_url`.
- **Respuesta 204:** sin muestras disponibles.

#### `POST /reviews/{respuesta_id}/reserve` *(re-revisión de muestra ya revisada)*
- **Grupo:** Reviewers, Admins
- **Lógica:** misma que `GET /review/next` paso 3, pero sobre una `respuesta_id` específica. La condición verifica `attribute_not_exists(en_revision_hasta) OR en_revision_hasta < :ahora` (no importa el `estado_revision` previo — la muestra puede estar aprobada o rechazada).
- **Respuesta 200:** muestra completa con `audio_url`.
- **Respuesta 409:** si la muestra está siendo revisada por otro revisor.

#### `GET /reviews/{respuesta_id}/sample` *(solo lectura, Historial)*
- **Grupo:** Reviewers, Admins
- **Lógica:** `GetItem` en `Respuestas` y presigned GET del `audio_key` y de cada `variantes[].audio_key` (TTL 15 min). **No reserva ni escribe nada**; no expone `en_revision_por` ni `en_revision_hasta`.
- **Uso:** el panel de detalle del Historial (T4.3) muestra la traducción, variantes, comentario y audio de una muestra ya revisada sin tener que pasar por «Cambiar decisión».
- **Respuesta 200:** muestra completa con `audio_url`, `variantes[].audio_url` y `estado_revision`.
- **Respuesta 404:** `respuesta_no_encontrada`.

#### `POST /reviews`
- **Grupo:** Reviewers, Admins
- **Body:**
  ```json
  {
    "respuesta_id": "uuid",
    "decision": "rechazada",
    "motivo": "audio inaudible o con ruido",
    "comentario": "Ruido de fondo durante toda la grabación."
  }
  ```
- **Validaciones:** si rechazada, `motivo` y `comentario` obligatorios. `motivo` debe ser uno de los cuatro valores definidos.
- **Lógica:**
  1. `GetItem` en `Respuestas` para leer `en_revision_hasta`, `en_revision_por` y `estado_revision` actual.
  2. Verificar: `en_revision_por == speaker_uuid_del_revisor` Y `en_revision_hasta > ahora`.
  3. Si falla → 409 `reserva_invalida`.
  4. `PutItem` en `Revisiones` con `estado_anterior = estado_revision_actual`, `tipo_revision: "manual"`.
  5. `UpdateItem` en `Respuestas`: actualizar `estado_revision`, limpiar `en_revision_hasta` y `en_revision_por`.
  6. **Actualización de contadores según transición:**
     - Pendiente → aprobada: incrementar `aprobadas_texto`, `aprobadas_audio` en `Lexico_Base`; incrementar `total_aprobados` en `Usuarios`.
     - Aprobada → rechazada: decrementar `aprobadas_texto`, `aprobadas_audio` en `Lexico_Base`; decrementar `total_aprobados` en `Usuarios`.
     - Rechazada → aprobada: incrementar (ídem pendiente → aprobada).
     - Aprobada → aprobada o rechazada → rechazada: no modificar contadores.
     - Pendiente → rechazada: no modificar contadores.
  7. **Contadores de verificación inicial:** Identificar si `respuesta_id` pertenece al conjunto de las primeras 20 respuestas del colaborador. Para esto, `Respuestas` incluye el campo `orden_colaborador` (N) — número de secuencia asignado al guardar la respuesta en `POST /responses`, basado en `total_aportes` del momento de creación. Si `orden_colaborador <= 20` **y** la respuesta no ha sido contabilizada antes en la verificación (`contada_en_verificacion = false` en `Respuestas`):
       - Incrementar `primeras_revisiones_completadas` en `Usuarios`.
       - Si `decision = "aprobada"`: incrementar `primeras_aprobadas`.
       - Marcar `contada_en_verificacion = true` en `Respuestas` (una sola vez, mediante `UpdateItem` condicional).
       - Las re-revisiones de la misma muestra no vuelven a incrementar estos contadores.
       - Luego llamar a `evaluarVerificacion`.
  8. `evaluarVerificacion`: si `primeras_revisiones_completadas == 20` y `primeras_aprobadas >= 18` → `estado_verificacion = "verificado"`.
  9. **Reinicio de verificación (`PUT /admin/users/:id` con `estado_verificacion: "nuevo"`):** reiniciar `primeras_revisiones_completadas = 0`, `primeras_aprobadas = 0`, y actualizar `orden_verificacion_ciclo` en `Usuarios` (entero que se incrementa en 1 con cada reinicio). Solo las respuestas cuyo `ciclo_verificacion` coincida con el ciclo actual del usuario se contabilizan. Las respuestas del ciclo anterior quedan con `ciclo_verificacion` menor y no se reevalúan.
- **Respuesta 201:** `{ "revision_id": "uuid" }`

#### `GET /reviews`
- **Grupo:** Reviewers, Admins
- **Query params:** `revisor_id`, `decision`, `motivo`, `categoria`, `fecha_desde`, `fecha_hasta`, `respuesta_id`, `busqueda_frase`, `limit`, `next_token`
- **Implementación de filtros:**
  - `revisor_id` y `fecha_desde/fecha_hasta`: usan el GSI `revisor_id-fecha-index` con `KeyConditionExpression`.
  - `respuesta_id`: usa el GSI `respuesta_id-fecha-index`.
  - `categoria`, `decision`, `motivo`, `busqueda_frase`: se aplican como FilterExpression después de la Query. El campo `categoria` está desnormalizado en `Revisiones` (v1.3+).
  - **Búsqueda por frase (`busqueda_frase`):** FilterExpression con `contains(texto_es, :frase)` sobre los resultados del GSI. *Limitación conocida:* no es una búsqueda full-text escalable; para datasets > 50.000 revisiones puede ser lenta. Una búsqueda escalable requeriría Amazon OpenSearch, fuera del presupuesto actual. Esta limitación debe ser visible en la interfaz.
- **Respuesta 200:** `{ "items": [...], "next_token": "..." }`

---

### 4.6 Métricas

#### `GET /admin/metrics`
- **Grupo:** Admins
- **Implementación:** consulta el GSI `estado_revision-timestamp-index` de `Respuestas`. Los campos `variante_dialectal`, `categoria` y `tipo` están desnormalizados en `Respuestas`, por lo que los desgloses no requieren join. La función pagina todos los resultados del GSI para agregar. Para datasets grandes puede ser lento; una mejora futura (P2) sería mantener contadores agregados actualizados transaccionalmente.
- **Colaboradores activos (últimas 24 h):** el GSI `estado_revision-timestamp-index` tiene `estado_revision` como PK, por lo que no se puede hacer una consulta global por rango de `timestamp` sin especificar el PK. Para este cálculo, se ejecutan tres Queries separadas (una por cada valor de `estado_revision`: `"pendiente"`, `"aprobada"`, `"rechazada"`), cada una con `timestamp >= (ahora - 24h)` como condición en la SK. Se acumulan los `speaker_uuid` distintos de las tres Queries. Las respuestas saltadas (`saltada = true`) no tienen `estado_revision` y no se incluyen — esto es correcto porque las saltadas no son aportes. La ventana es deslizante real (calculada en el momento de la solicitud), no inicio del día UTC.
- **Respuesta 200:**
  ```json
  {
    "total_muestras_meta": 100000,
    "aprobadas": 1240,
    "pendientes_revision": 83,
    "colaboradores_activos_hoy": 12,
    "duracion_total_audio_seg": 15120,
    "por_variante": { "La Paz": 800, "Oruro": 440 },
    "por_categoria": { "naturaleza": 300, "familia": 200 },
    "por_tipo": { "palabra": 1000, "frase": 240 }
  }
  ```

---

### 4.7 Exportación (asíncrona)

#### `POST /admin/export`
- **Grupo:** Admins
- **Body:** `{ "formato": "csv" | "jsonl", "solo_aprobadas": true }`
- **Lógica:**
  1. Genera un `job_id` (UUID).
  2. Escribe `exports/jobs/{job_id}.json` en S3 con `{ "estado": "pendiente", "formato", "solo_aprobadas", "creado_en" }`.
  3. Envía un mensaje a `ExportQueue` con `{ "job_id", "formato", "solo_aprobadas" }`.
  4. Retorna 202 inmediatamente.
- **Respuesta 202:** `{ "job_id": "uuid", "estado": "pendiente" }`

#### `GET /admin/export/{job_id}`
- **Grupo:** Admins
- **Lógica:** lee `exports/jobs/{job_id}.json` de S3.
- **Respuesta 200 (completado):** `{ "estado": "completado", "download_url": "<nueva presigned GET URL generada en el momento de esta solicitud, TTL 1 hora>", "s3_key": "exports/{job_id}.csv", "total_registros": 1240 }`. El campo `s3_key` permite regenerar la URL en cada consulta. La URL no se guarda en el archivo de estado del job — se genera al momento de responder.
- **Respuesta 200 (en proceso):** `{ "estado": "procesando", "progreso": 0.45 }`
- **Respuesta 200 (error):** `{ "estado": "error", "mensaje": "..." }`

**Procesamiento en la Lambda (evento SQS) — diseño reanudable:**

El procesamiento puede superar los 300 s para datasets muy grandes. Para soportar esto sin depender de que una sola ejecución complete todo:

1. Lee `exports/jobs/{job_id}.json` para obtener parámetros y el checkpoint anterior (`last_evaluated_key`, `upload_id`, `parts`).
2. Actualiza el archivo de estado a `"procesando"`.
3. Si no existe `upload_id` todavía: inicia multipart upload con `CreateMultipartUpload`, guarda `upload_id` en el checkpoint.
4. Procesa páginas de 1.000 registros mediante `Query` en GSI `estado_revision-timestamp-index` (usando `ExclusiveStartKey = last_evaluated_key`) y acumula hasta que la parte serializada alcance al menos 5 MiB (`MIN_PART_BYTES`), o se agoten los datos. S3 exige ≥ 5 MiB por parte salvo la última.
5. Escribe la parte procesada a S3 con `UploadPart`, guarda el `ETag` y el `PartNumber` en la lista `parts` del checkpoint.
6. Guarda el checkpoint actualizado (`last_evaluated_key`, `upload_id`, `parts`, `registros_procesados`) en `exports/jobs/{job_id}.json`.
7. Si quedan más registros (`last_evaluated_key` no es null): encola un nuevo mensaje en `ExportQueue` con `{ "job_id", "continuacion": true }`. La Lambda termina sin completar el upload.
8. Si no quedan más registros: llama a `CompleteMultipartUpload` con todas las `parts`. Actualiza el estado del job a `"completado"` con `s3_key` (no `download_url` — la URL se genera al consultar `GET /admin/export/{job_id}`).
9. Si falla: llama a `AbortMultipartUpload` si existe `upload_id`. Actualiza estado a `"error"`. El handler **propaga** el error en eventos SQS (no lo convierte en respuesta HTTP), para que la cola reintente y, tras 3 intentos, entregue el mensaje a la DLQ. La cola entrega de a un mensaje (`BatchSize: 1`).

**Idempotencia:** si la Lambda recibe el mismo `job_id` dos veces (SQS puede re-entregar), verifica el checkpoint. Si `upload_id` y `last_evaluated_key` ya existen, retoma desde el punto guardado sin duplicar partes. Si el upload ya fue completado, retorna sin hacer nada.

**Permisos S3:** `export` necesita `s3:PutObject` (cubre `CreateMultipartUpload`, `UploadPart` y `CompleteMultipartUpload`), `s3:GetObject` para leer el archivo/estado y `s3:AbortMultipartUpload` para abortar. Ver §8.3.

---

### 4.8 Gestión de colaboradores

#### `GET /admin/users`
- **Grupo:** Admins
- **Query params:** `estado_verificacion`, `estado_cuenta`, `limit`, `next_token`
- **Respuesta 200:** lista con `user_id`, `grupo`, `variante_dialectal`, `estado_verificacion`, `estado_cuenta`, `total_aportes`, `total_aprobados`. **Nunca incluye `email`, `nombre`, `cognito_sub`.**

#### `PUT /admin/users/{user_id}`
- **Grupo:** Admins
- **Body:** `{ "estado_verificacion": "nuevo" | "verificado" }` o `{ "estado_cuenta": "activo" | "suspendido" }` — los dos campos son independientes.
- **Efectos:**
  - `estado_verificacion: "nuevo"`: reinicia `primeras_revisiones_completadas = 0`, `primeras_aprobadas = 0` e incrementa `orden_verificacion_ciclo` en 1. Las respuestas de ciclos anteriores no se contabilizan en el nuevo ciclo.
  - `estado_cuenta: "suspendido"`: el usuario no puede crear lotes ni guardar respuestas. Las Lambdas `batches` y `responses` verifican `estado_cuenta`.
  - Suspender no modifica `estado_verificacion`. Reactivar conserva el estado de verificación previo.
- **Respuesta 200:** `{ "user_id": "uuid", "estado_verificacion": "...", "estado_cuenta": "..." }`

---

## 5. Flujos principales

### 5.1 Registro y consentimiento

```
1. SPA carga desde Cloudflare Pages
2. signInWithRedirect() → Cognito Hosted UI (correo/contraseña o Google opcional) → token JWT
3. SPA → GET /me
      Lambda me:
        - Busca cognito_sub en GSI cognito_sub-index de Usuarios
        - Si no existe: crea registro, llama a AdminAddUserToGroup("Collaborators")
        - Si consentimiento_version == null → consentimiento_aceptado: false
4. SPA detecta consentimiento_aceptado: false → /consent (pantalla 02)
   Antes: `fetchAuthSession({ forceRefresh: true })` (API de `@aws-amplify/auth` v6) para renovar el token con el grupo asignado.
5. POST /consent → guarda version + fecha
6. SPA → /batch (pantalla 03)
```

---

### 5.2 Traducción tarjeta a tarjeta

```
Inicio: el frontend tiene un respuesta_id UUID v4 en localStorage (o lo genera ahora)

1. GET /batches/current → tarjeta_actual
2. Usuario escribe traducción y graba audio (Blob en memoria, borrador en localStorage)
3. POST /audio-upload-url (con respuesta_id del frontend) → { url, fields, audio_key }
4. POST multipart/form-data a S3 (fields + Blob)
   - Si falla: Blob sigue en memoria, mostrar «Reintentar»
5. POST /responses con Idempotency-Key (desde localStorage)
      Lambda responses:
        - PutItem condicional en Idempotency (atómico)
        - HeadObject en S3 para validar audio_key (DP-7 resuelto)
        - PutItem en Respuestas
        - UpdateItem en Asignaciones: "asignada" → "respondida" (libera reserva individual)
        - UpdateItem condicional en Lexico_Base: decrementa reservas_activas
        - UpdateItem en Lotes: incrementa indice_actual
        - Si aprobación automática (DP-8): PutItem en Revisiones tipo "automatica"
   - 201: limpiar localStorage de esta tarjeta, avanzar al índice siguiente
   - Fallo: conservar Idempotency-Key y borrador, mostrar «Reintentar»
6. Si indice_actual < total: siguiente tarjeta
   Si indice_actual == total: lote completado → actualizar estado, limpiar active_batch_id
```

---

### 5.3 Auditoría (primera revisión)

```
1. GET /review/next
      - Query GSI estado_revision-timestamp-index (estado = "pendiente")
      - UpdateItem condicional: en_revision_hasta = +10 min, en_revision_por = revisor
        Condición: estado_revision = "pendiente" AND (no reserva activa O expirada)
      - Si falla: reintenta hasta 3 veces con otra muestra
      - Genera presigned GET URL del audio (TTL 15 min)
2. Revisor escucha y decide
3. POST /reviews
      - Verifica en_revision_por y en_revision_hasta
      - PutItem en Revisiones (inmutable)
      - UpdateItem en Respuestas (nuevo estado_revision, limpia reserva)
      - Actualiza contadores según transición de estado
      - Evalúa verificación si primeras_revisiones_completadas < 20
```

### 5.4 Re-revisión (muestra ya revisada)

```
1. POST /reviews/{respuesta_id}/reserve
      - UpdateItem condicional: en_revision_hasta = +10 min, en_revision_por = revisor
        Condición: attribute_not_exists(en_revision_hasta) OR en_revision_hasta < :ahora
        (sin restricción sobre estado_revision previo)
2. POST /reviews (mismo flujo que primera revisión)
      - estado_anterior guardado en el nuevo registro de Revisiones
      - Contadores se ajustan según la transición
```

---

### 5.5 Limpieza de lotes vencidos

```
EventBridge rate(1 hour) → batch-cleanup:
1. **Dos Queries separadas** en GSI `estado-ultima_actividad-index` — una con `estado = "activo"` y otra con `estado = "provisionando"`, y una tercera con `estado = "fallido"`. DynamoDB `KeyConditionExpression` no soporta `IN` en la partition key; se requieren Queries separadas para cada valor. Se procesan en paralelo.
   Filtro adicional para "activo" y "provisionando": `ultima_actividad < (ahora - 72h)`.
   Para "fallido": sin restricción de tiempo (cleanup inmediato).
2. Por cada lote a limpiar:
   a. `UpdateItem` en `Lotes`: estado → `"vencido"` (o `"fallido_compensado"` si ya era `"fallido"`), con condición `estado IN ["activo","provisionando","fallido"]` para garantizar idempotencia.
   b. Leer `palabras_adquiridas` del lote (indica cuántas asignaciones se crearon).
   c. Para cada `palabra_id` en las primeras `palabras_adquiridas` posiciones de `palabra_ids`:
      - Usar **`TransactWriteItems`** con dos acciones atómicas:
        ```
        1. UpdateItem en Asignaciones (user_id, palabra_id):
              Actualiza: estado → "liberada"
              Condición: estado = "asignada"   ← solo libera si aún estaba activa; idempotente
        2. UpdateItem en Lexico_Base (palabra_id):
              Actualiza: reservas_activas - 1
              Condición: reservas_activas >= 1  ← impide negativos; idempotente
        ```
      - Si la transacción falla porque la condición 1 no se cumple (ya estaba `"liberada"`), la condición 2 tampoco aplica. No se decrementa dos veces.
      - Procesar en sub-bloques de 24 pares (48 acciones por transacción, dentro del límite de 100).
   d. **Solo después de compensar todas las reservas:** `UpdateItem` en `Usuarios`: `active_batch_id → null`, con condición `active_batch_id = lote_id`.
3. Procesar en bloques de 25 lotes para evitar throttling. Dentro de cada lote, los pares de asignación-reserva se procesan en sub-bloques.
```

---

## 6. Frontend — Estructura y componentes

**Stack:** React + Vite + TypeScript. *(Las versiones exactas se confirman en T0.1; ver `specs/audit.md` §6.)*  
**Autenticación:** `@aws-amplify/auth` v6  
**Estilo:** *(DP-13: Tailwind CSS preferido; JB confirma.)*  
**Identidad visual:** granate `#9E1B32`, azul Titicaca `#1F4E79`, amarillo quinua `#E8A33D`, verde puna `#3C7A4A`, fondo arena `#F7F1E8`. Tipografía Inter.

### 6.1 Estructura de carpetas

> **Ruta canónica del frontend:** el repositorio actual tiene el frontend en `plataforma_Amta/frontend/`. La decisión de mover o mantener esa ubicación queda en T0.1. Hasta que T0.1 no confirme la ruta definitiva, todos los scripts y referencias deben usar `plataforma_Amta/frontend/`. La estructura interna `src/` descrita aquí aplica independientemente de la ruta raíz del frontend.

```
{ruta_frontend}/src/
├── components/
├── components/
│   ├── ui/              ← Button, Input, Badge, Modal, Spinner, Alert
│   ├── layout/          ← AppShell, Navbar, ProtectedRoute
│   └── common/          ← CharacterPicker, AudioPlayer, ProgressBar
├── features/
│   ├── auth/            ← LoginPage, ConsentPage, PrivacyPage
│   ├── batch/           ← BatchSelectPage, BatchEndPage, useBatch
│   ├── card/            ← CardPage, VariantsSection, CommentField
│   ├── recorder/        ← AudioRecorder, useMediaRecorder
│   └── admin/
│       ├── dashboard/   ← DashboardPage, MetricsCard
│       ├── audit/       ← AuditPage, ReviewCard, useReview
│       ├── history/     ← HistoryPage, RevisionTimeline
│       ├── lexicon/     ← LexiconPage, ImportForm, LexiconTable
│       ├── export/      ← ExportPage, useExportJob
│       └── users/       ← UsersPage, UserRow
├── services/
│   ├── api.ts           ← cliente HTTP (token + retry)
│   ├── s3.ts            ← subida presigned POST (FormData)
│   └── idempotency.ts   ← localStorage por (lote_id, indice)
├── hooks/
│   ├── useAuth.ts
│   └── useCurrentBatch.ts
├── routes/
│   └── index.tsx        ← React Router v6, rutas por grupo
├── styles/
│   └── tokens.css       ← variables CSS con la paleta
└── utils/
    ├── aymara.ts        ← inserción de caracteres en cursor
    └── format.ts        ← fechas ISO, duración MM:SS
```

### 6.2 Pantallas y rutas

| Ruta | Pantalla | Grupos |
|------|----------|--------|
| `/login` | 01 — Login | Público |
| `/consent` | 02 — Consentimiento | Collaborators sin consentimiento |
| `/privacy` | 06 — Privacidad | Collaborators |
| `/batch` | 03 — Elegir / continuar lote | Collaborators |
| `/batch/card` | 04 — Tarjeta de traducción | Collaborators |
| `/batch/end` | 05 — Fin de lote | Collaborators |
| `/admin/dashboard` | 07 — Dashboard | Admins |
| `/admin/audit` | 08 — Auditoría | Reviewers, Admins |
| `/admin/lexicon` | 09 — Banco de frases | Admins |
| `/admin/users` | 10 — Colaboradores | Admins |
| `/admin/export` | 11 — Exportar dataset | Admins |
| `/admin/history` | 12 — Historial de revisiones | Reviewers, Admins |

### 6.3 Componentes y servicios críticos

**`idempotency.ts`**
- Genera y persiste en `localStorage` una clave UUID por `(lote_id, indice)` bajo `idempotency:{lote_id}:{indice}`.
- Persiste el `respuesta_id` bajo `respuesta_id:{lote_id}:{indice}` (el frontend lo genera antes de pedir la presigned URL).
- Persiste el borrador de texto bajo `draft:{lote_id}:{indice}`.
- Se limpia al confirmar guardado exitoso (recibir 201 de `POST /responses`).

**`AudioRecorder`**
- Detecta codec: `audio/webm;codecs=opus` en Chrome, `audio/mp4` en Safari.
- Estados: `idle → recording → stopped → playing`.
- Alerta a 25 s, detención automática a 30 s.
- Mide duración por diferencia de tiempo de grabación.
- Emite `onRecordingReady({ blob, durationSeg, contentType })`.
- El Blob queda en estado del componente hasta confirmar 201.

**`s3.ts`**
- Recibe `{ url, fields, audio_key }`.
- Construye `FormData` con `fields` primero, luego el Blob en `file`.
- `fetch(url, { method: "POST", body: formData })`.

**`ExportPage` / `useExportJob`**
- Llama a `POST /admin/export` → recibe `job_id`.
- Hace polling a `GET /admin/export/{job_id}` cada 5 s hasta que `estado = "completado"` o `"error"`.
- Muestra spinner con progreso si está disponible.

**`api.ts`**
- `baseURL` desde `VITE_API_BASE_URL`.
- Token JWT de Amplify en `Authorization: Bearer`.
- Retry ante 5xx: 3 intentos, backoff 1 s, 2 s, 4 s.
- `ApiError { status, message, code }`.

---

## 7. Backend — Estructura y responsabilidades

```
backend/
├── template.yaml
├── samconfig.toml
└── src/
    ├── functions/
    │   ├── me/
    │   ├── batches/
    │   ├── responses/
    │   ├── upload-url/
    │   ├── lexicon/
    │   ├── reviews/
    │   ├── metrics/
    │   ├── export/        ← maneja HTTP (POST /admin/export, GET /admin/export/{id})
    │   │                     y evento SQS (procesamiento del archivo)
    │   ├── users/
    │   └── batch-cleanup/
    └── lib/
        ├── types.ts
        ├── dynamo.ts
        ├── s3.ts
        ├── auth.ts        ← requireGroup(), requireActiveAccount()
        ├── validation.ts  ← wrapper zod
        ├── idempotency.ts ← PutItem condicional atómico en Idempotency
        ├── verification.ts← evaluarVerificacion()
        └── errors.ts      ← ApiError, ValidationError → toHttpResponse()
```

**Convenciones:**
- Runtime: `nodejs26.x`. Empaquetado con `esbuild`.
- `TransactWriteItems` para lotes ≤ 49 elementos. Estrategia en dos fases para lotes mayores.
- Escrituras condicionales con `ConditionExpression` para atomicidad.
- Errores 400 con `{ "error": "...", "campos": { "campo": "motivo" } }`.

---

## 8. Infraestructura AWS — SAM

### 8.1 Recursos

| Recurso SAM | Tipo AWS | Notas |
|-------------|----------|-------|
| `AruUserPool` | `AWS::Cognito::UserPool` | Correo/contraseña verificado + Google IdP opcional |
| `AruUserPoolDomain` | `AWS::Cognito::UserPoolDomain` | Dominio Hosted UI |
| `AruGoogleIdP` | `AWS::Cognito::UserPoolIdentityProvider` | ProviderType: Google, condicional (`HasGoogle`). Secret via script post-deploy. |
| `AruUserPoolClient` | `AWS::Cognito::UserPoolClient` | Sin secret, flujo code, callbacks definidos |
| `AdminsGroup` / `ReviewersGroup` / `CollaboratorsGroup` | `AWS::Cognito::UserPoolGroup` | |
| `AruHttpApi` | `AWS::Serverless::HttpApi` | JWT nativo, CORS por entorno |
| `LexicoBaseTable` | `AWS::DynamoDB::Table` | PAY_PER_REQUEST, GSI `estado-creado_en-index` |
| `UsuariosTable` | `AWS::DynamoDB::Table` | PAY_PER_REQUEST, GSI `cognito_sub-index`, `estado_verificacion-index` |
| `LotesTable` | `AWS::DynamoDB::Table` | PAY_PER_REQUEST, GSI `user_id-estado-index`, `estado-ultima_actividad-index` |
| `AsignacionesTable` | `AWS::DynamoDB::Table` | PAY_PER_REQUEST, PK `user_id` + SK `palabra_id` |
| `RespuestasTable` | `AWS::DynamoDB::Table` | PAY_PER_REQUEST, GSI `estado_revision-timestamp-index` (ALL), `palabra_id-timestamp-index` (INCLUDE) |
| `RevisionesTable` | `AWS::DynamoDB::Table` | PAY_PER_REQUEST, GSI `respuesta_id-fecha-index`, `revisor_id-fecha-index` |
| `IdempotencyTable` | `AWS::DynamoDB::Table` | PAY_PER_REQUEST, PK `idempotency_key`, TTL en `expires_at` (N, epoch seconds) |
| `AudioBucket` | `AWS::S3::Bucket` | BlockPublicAccess, SSE-S3, CORS POST+GET |
| `ExportQueue` | `AWS::SQS::Queue` | VisibilityTimeout 1800 s, retención 24 h, RedrivePolicy → ExportDLQ |
| `ExportDLQ` | `AWS::SQS::Queue` | Dead-letter queue |
| `BatchCleanupRule` | `AWS::Events::Rule` | `rate(1 hour)` → BatchCleanupFunction |
| `MeFunction` | `AWS::Serverless::Function` | |
| `BatchesFunction` | `AWS::Serverless::Function` | |
| `ResponsesFunction` | `AWS::Serverless::Function` | |
| `UploadUrlFunction` | `AWS::Serverless::Function` | |
| `LexiconFunction` | `AWS::Serverless::Function` | Timeout 30 s |
| `ReviewsFunction` | `AWS::Serverless::Function` | |
| `MetricsFunction` | `AWS::Serverless::Function` | |
| `ExportFunction` | `AWS::Serverless::Function` | Timeout 300 s (5 min); evento HTTP + SQS |
| `UsersFunction` | `AWS::Serverless::Function` | |
| `BatchCleanupFunction` | `AWS::Serverless::Function` | Timeout 60 s |

**Total: 10 Lambdas, 7 tablas DynamoDB, 1 bucket S3, 2 colas SQS.**

### 8.2 Outputs del stack

| Output | Descripción |
|--------|-------------|
| `ApiBaseUrl` | URL base del HTTP API |
| `UserPoolId` | ID del User Pool |
| `UserPoolClientId` | Client ID para el frontend |
| `CognitoHostedUIDomain` | Dominio Hosted UI |
| `AudioBucketName` | Nombre del bucket |
| `ExportQueueUrl` | URL de la cola de exportación |

### 8.3 IAM — Mínimo privilegio

| Lambda | DynamoDB | S3 |
|--------|----------|----|
| `MeFunction` | GetItem/PutItem/UpdateItem en Usuarios; Query en GSI cognito_sub-index | — |
| `BatchesFunction` | GetItem en Usuarios (estado_cuenta); Query en Asignaciones (PK user_id); PutItem en Lotes; PutItem en Asignaciones; Query+UpdateItem en Lexico_Base; UpdateItem en Usuarios (active_batch_id); TransactWriteItems | — |
| `ResponsesFunction` | PutItem en Idempotency (dentro de TransactWriteItems); PutItem en Respuestas (dentro de TransactWriteItems); UpdateItem en Lotes; UpdateItem en Asignaciones; UpdateItem en Usuarios; UpdateItem en Lexico_Base; GetItem en Usuarios (variante_dialectal, orden_verificacion_ciclo); PutItem en Revisiones (solo si DP-8 aprobado, dentro de TransactWriteItems); TransactWriteItems | s3:GetObject en `audios/*` (HeadObject) |
| `UploadUrlFunction` | `Query` en Usuarios (GSI `cognito_sub-index`) y `GetItem` en Lotes | s3:PutObject en `audios/*` (para firmar la presigned POST) |
| `LexiconFunction` | PutItem/BatchWriteItem/UpdateItem/Query en Lexico_Base | — |
| `ReviewsFunction` | Query+UpdateItem en Respuestas; PutItem en Revisiones; Query en Revisiones (GSI); UpdateItem en Lexico_Base; UpdateItem en Usuarios; GetItem en Usuarios | s3:GetObject en `audios/*` (presigned GET) |
| `MetricsFunction` | Query en Respuestas (GSI estado_revision-timestamp-index) | — |
| `ExportFunction` | Query en Respuestas (GSI estado_revision-timestamp-index) | s3:PutObject en `exports/*`; s3:GetObject en `exports/jobs/*` y `exports/*` |
| `UsersFunction` | Query en Usuarios (GSI estado_verificacion-index); Scan en Usuarios (sin filtro); UpdateItem en Usuarios | — |
| `BatchCleanupFunction` | Query en Lotes (GSI estado-ultima_actividad-index); UpdateItem en Lotes; UpdateItem en Asignaciones; UpdateItem en Lexico_Base; UpdateItem en Usuarios (active_batch_id) | — |

**MeFunction** también necesita: `cognito-idp:AdminAddUserToGroup` en el User Pool.

> **Modificación autorizada (T1.5):** el responsable del proyecto autorizó conceder a `UploadUrlFunction` únicamente las lecturas DynamoDB necesarias para sus validaciones de §4.3: `Query` sobre el GSI `cognito_sub-index` de `Usuarios` y `GetItem` sobre `Lotes`. No se conceden escrituras, `Scan` ni acceso a `Lexico_Base`, porque el código no los requiere.

**Secreto Google OAuth:** en SSM Parameter Store como SecureString `/aru/google/client_secret`. El script `scripts/configure-google-idp.sh` lo lee y configura el IdP con `aws cognito-idp update-identity-provider` (si el IdP ya fue creado por CloudFormation con placeholder) o `aws cognito-idp create-identity-provider` (si no existe todavía). El script verifica primero la existencia del recurso para elegir la operación correcta. Nunca almacena el secreto en texto plano ni en logs.

### 8.4 Estrategia de despliegue

```bash
# Backend
cd backend
sam build          # o sam build --use-container
sam deploy         # usa samconfig.toml, pide confirmación del changeset

# Post-deploy (entorno dev)
./scripts/configure-google-idp.sh aru-dev us-east-2
./scripts/load-env.sh aru-dev > plataforma_Amta/frontend/.env.local
```

**`samconfig.toml` — entornos separados:**
```toml
# Entorno de desarrollo (primer despliegue)
[default.deploy.parameters]
stack_name         = "aru-dev"
region             = "us-east-2"
confirm_changeset  = true
resolve_s3         = true
s3_prefix          = "aru"
capabilities       = "CAPABILITY_IAM"
parameter_overrides = "Environment=dev BatchExpiryHours=72 AudioPresignedTtl=900 FrontendOrigin=http://localhost:5173"

# Entorno de producción (despliegue posterior)
[prod.deploy.parameters]
stack_name         = "aru-prod"
region             = "us-east-2"
confirm_changeset  = true
resolve_s3         = true
s3_prefix          = "aru"
capabilities       = "CAPABILITY_IAM"
parameter_overrides = "Environment=prod BatchExpiryHours=72 AudioPresignedTtl=900 FrontendOrigin=https://<proyecto>.pages.dev"
```

> **El primer despliegue usa `aru-dev`**. El stack de producción `aru-prod` se crea en la Entrega 4 (smoke test). No usar `aru-prod` como configuración por defecto durante el desarrollo.

---

## 9. Seguridad

| Capa | Control |
|------|---------|
| Transporte | HTTPS obligatorio. API Gateway no expone HTTP. |
| Autenticación | JWT validado por API Gateway antes de cualquier Lambda. |
| Autorización | Cada Lambda verifica grupo en `cognito:groups`. El frontend solo refuerza visualmente. |
| Asignación de grupos | Solo `me` puede asignar `Collaborators` vía `AdminAddUserToGroup`. Los grupos superiores se asignan manualmente. |
| Bucket S3 | Block Public Access. Presigned POST con `content-length-range` máx 10 MB. Presigned GET con TTL ≤ 15 min (auditoría) o 1 h (exportación). |
| Tabla Usuarios | IAM: acceso restringido a `me`, `batches` (GetItem), `responses` (GetItem), `upload-url` (Query en GSI `cognito_sub-index`, solo lectura), `reviews`, `users`, `export` y `batch-cleanup` (UpdateItem de `active_batch_id`). |
| Validación del audio | `HeadObject` en `responses` antes de guardar. La clave S3 incluye `speaker_uuid` del token. |
| Idempotencia | `PutItem` condicional atómico. Sin ventana de race entre Query y PutItem. |
| Reserva de auditoría | `en_revision_por` y condición `estado_revision = "pendiente"` en el `UpdateItem` de reserva. |
| Exportación | Filtrado explícito de `email`, `nombre`, `cognito_sub`. Solo datos de `Respuestas`. |
| Repositorio | `.gitignore` cubre `.env*`, credenciales. Secretos en Parameter Store. |
| Entrada | Todos los bodies validados con zod. |
| Lotes | Bloqueo atómico por usuario via `active_batch_id` en `Usuarios`. |

---

## 10. Monitoreo y costos

| Herramienta | Configuración |
|-------------|---------------|
| AWS Budgets | USD 15 (alerta temprana) y USD 19 (crítica). Umbral absoluto mensual. Email del equipo. Budgets alerta pero **no detiene** el consumo automáticamente. |
| CloudWatch Logs | Retención: 7 días en todas las funciones. |
| CloudWatch Alarms | Separadas por función: `{Nombre}Function-Errors > 5% en 5 min`. Alarm adicional para `ExportFunction` por duración > 240 s. |
| API Gateway | Logs de acceso en nivel ERROR. Metric `5XXError` separada de los errores Lambda. |

**Estimación de costos — tres escenarios:**

| Servicio | Desarrollo (< 1.000 resp.) | 50.000 respuestas | 100.000 respuestas |
|----------|---------------------------|-------------------|-------------------|
| Lambda | ~USD 0 | ~USD 0 | ~USD 0.20 |
| DynamoDB | < USD 0.50 | ~USD 2 | ~USD 4 |
| S3 (almacenamiento) | < USD 0.10 | USD 1.15–5.75 *(50–250 GB)* | USD 2.30–11.50 *(100–500 GB)* |
| S3 (solicitudes) | negligible | ~USD 0.20 | ~USD 0.40 |
| Cognito | Gratuito | Gratuito | Gratuito (< 50k MAU) |
| API Gateway HTTP | ~USD 0 | ~USD 0.10 | ~USD 0.20 |
| CloudWatch Logs | < USD 0.50 | < USD 0.50 | < USD 0.50 |
| SQS (exportación) | negligible | negligible | negligible |
| **Total estimado** | **< USD 2** | **USD 4–9** | **USD 7–17** |

> El escenario de 100.000 respuestas puede acercarse al límite de USD 20 dependiendo del tamaño promedio de los audios. El rango USD 7–17 asume audios de 1–5 MB promedio. Las alertas de Budgets a USD 15 y USD 19 permiten reaccionar antes de agotarlo.

---

## 11. Decisiones de diseño pendientes

Ver `specs/requirements.md` §8 para la lista completa. Las que afectan directamente la implementación:

| ID | Decisión | Impacto técnico |
|----|----------|----------------|
| DP-1 | **RESUELTO:** Node.js 26.x (`nodejs26.x`) validado en local y en el despliegue de prueba en us-east-2. | `template.yaml`, herramientas de build |
| DP-3 | N_objetivo=3, N_máx=5, α=1 — confirmar | Variable de entorno `N_MAX`, lógica de selección |
| DP-5 | Umbral verificación ≥18/20 — confirmar | `lib/verification.ts` |
| DP-6 | Duración reserva auditoría = 10 min — confirmar | Lambda `reviews`, campo `en_revision_hasta` |
| DP-8 | Aprobación automática para verificados — confirmar | Lambda `responses`, tabla `Revisiones` |
| DP-12 | **Resuelta:** Cloudflare Pages (cuenta de Amta AI) | Proceso de despliegue (`docs/despliegue.md`) |
| DP-13 | Tailwind CSS — JB confirma formalmente | `frontend/package.json` |
