# Aru — Diseño técnico

**Versión:** 1.0  
**Fuente:** PRD Aru v1.0 + README del repositorio  
**Región:** us-east-2 (Ohio)  
**Cuenta AWS:** Paper A Dev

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

Aru usa una **arquitectura serverless en AWS**. No hay servidores que administrar; la escala es automática y el costo sigue el uso real.

```
Navegador (React SPA)
        │
        │  HTTPS
        ▼
AWS Amplify Hosting  ←── GitHub / deploy manual con SAM
        │
        │  Tokens JWT (Cognito)
        ▼
Amazon API Gateway (HTTP API)
        │
        │  Autorizador JWT nativo
        ▼
AWS Lambda (Node.js 22.x + TypeScript)
   ├── batches          → DynamoDB (Lotes, Lexico_Base)
   ├── responses        → DynamoDB (Respuestas)
   ├── upload-url       → S3 (presigned PUT)
   ├── lexicon          → DynamoDB (Lexico_Base)
   ├── reviews          → DynamoDB (Revisiones, Respuestas)
   ├── metrics          → DynamoDB (lectura agregada)
   └── export           → DynamoDB + S3 (presigned GET)
        │
        ├── Amazon DynamoDB (5 tablas, modo bajo demanda)
        └── Amazon S3 (bucket privado, cifrado SSE-S3)

Amazon Cognito
   ├── User Pool (Google OAuth)
   └── Grupos: Admins | Reviewers | Collaborators
```

**Decisión de alojamiento del frontend:** el PRD menciona AWS Amplify Hosting o S3 + CloudFront. El repositorio ya usa Vite + React. Se propone **AWS Amplify Hosting** por su integración directa con SAM y el soporte nativo de HTTPS. *(Decisión pendiente: confirmar con Sebastián antes de la Entrega 1.)*

---

## 2. Componentes y contratos de integración

Esta sección define qué produce cada componente, qué consume y cuál es el contrato que permite trabajo en paralelo.

### 2.1 Amazon Cognito

**Responsable:** Sebastián Chacón  
**Produce:**
- Token JWT con claims: `sub`, `email`, `cognito:groups`
- Grupos: `Admins`, `Reviewers`, `Collaborators`

**Contrato con frontend:** el frontend usa `@aws-amplify/auth` para iniciar sesión con Google y obtener el token JWT. Lo incluye como header `Authorization: Bearer <token>` en cada petición a la API.

**Contrato con backend:** cada Lambda extrae `cognito:groups` del token validado por API Gateway. Si el grupo no coincide con el requerido, la Lambda retorna `403 Forbidden`.

**Parámetros que el frontend necesita (outputs del stack SAM):**
- `UserPoolId`
- `UserPoolClientId`
- `IdentityPoolId` (si se usa para S3 directo)
- URL del hosted UI de Cognito

### 2.2 API Gateway (HTTP API)

**Responsable:** Sebastián Chacón (infraestructura) / Leonardo Carrillo (rutas de negocio)  
**Produce:** endpoints REST con autorizador JWT nativo de Cognito  
**Contrato con frontend:**
- Base URL exportada como output SAM: `ApiBaseUrl`
- Todas las rutas requieren `Authorization: Bearer <token>`
- Respuestas en JSON con estructura estándar:
  ```json
  { "data": { ... } }          // éxito
  { "error": "mensaje" }       // error de negocio
  ```
- Códigos HTTP: 200 OK, 201 Created, 400 Bad Request, 403 Forbidden, 404 Not Found, 409 Conflict, 500 Internal Server Error

**CORS:** habilitado para el origen del frontend (Amplify URL), con headers `Authorization` y `Content-Type`.

### 2.3 AWS Lambda

**Responsable:** Leonardo Carrillo  
**Cada función sigue esta estructura interna:**
```
handler.ts       ← recibe el evento API Gateway, extrae body/params
validator.ts     ← valida y parsea la entrada
service.ts       ← lógica de negocio
repository.ts    ← acceso a DynamoDB y S3
```

**Contrato con infraestructura:** cada función necesita variables de entorno inyectadas por SAM:
- `TABLE_LEXICO`, `TABLE_USUARIOS`, `TABLE_LOTES`, `TABLE_RESPUESTAS`, `TABLE_REVISIONES`
- `AUDIO_BUCKET_NAME`
- `AUDIO_PRESIGNED_URL_TTL_SECONDS` (default: 900)
- `BATCH_EXPIRY_HOURS` (default: 72)
- `COGNITO_USER_POOL_ID`

### 2.4 Amazon DynamoDB

**Responsable:** Leonardo Carrillo (diseño de acceso) / Sebastián Chacón (creación del recurso SAM)  
**Modo:** bajo demanda (PAY_PER_REQUEST)  
**Tablas:** ver sección 3.

### 2.5 Amazon S3

**Responsable:** Sebastián Chacón  
**Bucket:** `aru-audio-{env}` (ej. `aru-audio-prod`)  
**Contrato con frontend:** el frontend llama a `POST /audio-upload-url` y recibe una presigned PUT URL. Sube el archivo directamente desde el navegador con `Content-Type: audio/webm` o `audio/mp4`. El frontend **nunca** envía el archivo al API Gateway.

**Contrato con backend:** la Lambda de `upload-url` genera la URL con `PutObject` y TTL ≤ 15 minutos. El campo `audio_key` que se guarda en DynamoDB sigue el patrón: `audios/{speaker_uuid}/{respuesta_id}.{ext}`.

**Configuración:**
- Acceso público: bloqueado
- Cifrado: SSE-S3
- CORS en el bucket: permitir PUT desde el origen del frontend

### 2.6 Frontend (React SPA)

**Responsable:** Joaquin Bermejo  
**Consume:**
- Outputs SAM: `ApiBaseUrl`, `UserPoolId`, `UserPoolClientId`
- API Gateway (todas las rutas del colaborador y administrador)
- S3 vía presigned URL (PUT de audio)

**Contrato con backend:** el frontend no interpreta estados internos de DynamoDB; solo usa las respuestas de la API. El campo `batch.currentIndex` indica la tarjeta a mostrar.

---

## 3. Modelo de datos — DynamoDB

### 3.1 Tabla `Lexico_Base`

**Clave primaria:** `palabra_id` (String, UUID)

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `palabra_id` | S | UUID generado al importar |
| `texto_es` | S | Texto en español |
| `tipo` | S | `"palabra"` o `"frase"` |
| `categoria` | S | Categoría temática |
| `estado` | S | `"pendiente"` \| `"asignada"` \| `"completada"` \| `"rechazada"` |
| `veces_texto` | N | Respuestas de texto aprobadas |
| `veces_audio` | N | Respuestas de audio aprobadas |
| `reservas_activas` | N | Lotes activos que contienen este elemento |
| `creado_en` | S | ISO 8601 |

**GSI:** `estado-index` → PK `estado`, SK `creado_en` (para listar elementos por estado).

### 3.2 Tabla `Usuarios`

**Clave primaria:** `user_id` (String, UUID seudónimo)  
**Acceso:** solo funciones Lambda con rol IAM que lo permita explícitamente. Los colaboradores no pueden leer esta tabla.

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `user_id` | S | UUID seudónimo (Speaker_UUID) |
| `cognito_sub` | S | Sub del token Cognito (nunca expuesto en API) |
| `email` | S | Email de Google (nunca expuesto en API) |
| `nombre` | S | Nombre de Google (nunca expuesto) |
| `grupo` | S | `"Admins"` \| `"Reviewers"` \| `"Collaborators"` |
| `variante_dialectal` | S | Región opcional |
| `forma_aprendizaje` | S | Opcional |
| `consentimiento_version` | S | Versión del texto aceptado |
| `consentimiento_fecha` | S | ISO 8601 |
| `estado_verificacion` | S | `"nuevo"` \| `"verificado"` \| `"suspendido"` |
| `total_aportes` | N | Tarjetas guardadas (no saltadas) |
| `total_aprobados` | N | Respuestas con decisión aprobada |

**GSI:** `cognito_sub-index` → PK `cognito_sub` (para buscar el UUID por sub al hacer login).

### 3.3 Tabla `Lotes`

**Clave primaria:** `lote_id` (String, UUID)

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `lote_id` | S | UUID |
| `user_id` | S | Speaker_UUID del colaborador |
| `palabra_ids` | L | Lista ordenada de IDs del lote |
| `indice_actual` | N | Índice 0-based de la próxima tarjeta pendiente |
| `estado` | S | `"activo"` \| `"completado"` \| `"vencido"` |
| `ultima_actividad` | S | ISO 8601 — para liberar reservas vencidas |
| `creado_en` | S | ISO 8601 |

**GSI:** `user_id-index` → PK `user_id`, SK `creado_en` (para buscar el lote activo de un usuario).

### 3.4 Tabla `Respuestas`

**Clave primaria:** `respuesta_id` (String, UUID)

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `respuesta_id` | S | UUID + clave de idempotencia |
| `palabra_id` | S | FK a Lexico_Base |
| `speaker_uuid` | S | FK a Usuarios.user_id |
| `texto_es` | S | Copia del texto para consistencia en exportación |
| `traduccion_aymara` | S | Traducción principal |
| `audio_key` | S | Ruta S3: `audios/{uuid}/{respuesta_id}.{ext}` |
| `variantes` | L | Lista de `{texto, region?, audio_key?}` |
| `comentario` | S | Comentario opcional del colaborador |
| `saltada` | BOOL | `true` si el colaborador usó «Saltar» |
| `estado_revision` | S | `"pendiente"` \| `"aprobada"` \| `"rechazada"` |
| `timestamp` | S | ISO 8601 |

**GSI 1:** `palabra_id-index` → PK `palabra_id`, SK `timestamp`  
**GSI 2:** `estado_revision-index` → PK `estado_revision`, SK `timestamp` (para cola de auditoría)

### 3.5 Tabla `Revisiones`

**Solo inserción.** Nunca se modifica ni elimina un registro.  
**Clave primaria:** `revision_id` (String, UUID)

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `revision_id` | S | UUID |
| `respuesta_id` | S | FK a Respuestas |
| `revisor_id` | S | Speaker_UUID del revisor |
| `decision` | S | `"aprobada"` \| `"rechazada"` |
| `motivo` | S | Obligatorio si rechazada |
| `comentario` | S | Obligatorio si rechazada, opcional si aprobada |
| `fecha` | S | ISO 8601 |

**GSI 1:** `respuesta_id-index` → PK `respuesta_id`, SK `fecha` (línea de tiempo de una muestra)  
**GSI 2:** `revisor_id-index` → PK `revisor_id`, SK `fecha` (historial por revisor)

---

## 4. API — Contratos por ruta

Todas las rutas requieren `Authorization: Bearer <token>`. El autorizador JWT de API Gateway valida la firma y vigencia del token; cada Lambda verifica el grupo.

### 4.1 Colaborador

#### `GET /me`
- **Grupo:** todos
- **Respuesta 200:**
  ```json
  {
    "user_id": "uuid",
    "grupo": "Collaborators",
    "variante_dialectal": "La Paz",
    "consentimiento_aceptado": true,
    "lote_activo": { "lote_id": "uuid", "total": 20, "indice_actual": 7 }
  }
  ```

#### `POST /consent`
- **Grupo:** Collaborators
- **Body:** `{ "version": "1.0" }`
- **Respuesta 201:** `{ "fecha": "2026-11-30T14:00:00Z" }`
- **Idempotente:** si ya existe consentimiento de la misma versión, retorna 200.

#### `PUT /me/profile`
- **Grupo:** Collaborators
- **Body:** `{ "variante_dialectal": "Oruro", "forma_aprendizaje": "nativo" }`
- **Respuesta 200:** perfil actualizado.

#### `POST /batches`
- **Grupo:** Collaborators
- **Body:** `{ "tamano": 20 }` — valores válidos: 10, 20, 50, 100, 500
- **Lógica:** selecciona N elementos sin colisión con lotes previos del usuario, usa escritura condicional para reservas.
- **Respuesta 201:** `{ "lote_id": "uuid", "total": 20, "indice_actual": 0 }`
- **Respuesta 409:** si el usuario ya tiene un lote activo.
- **Respuesta 400:** si no hay suficientes elementos disponibles.

#### `GET /batches/current`
- **Grupo:** Collaborators
- **Respuesta 200:**
  ```json
  {
    "lote_id": "uuid",
    "indice_actual": 7,
    "total": 20,
    "tarjeta_actual": {
      "palabra_id": "uuid",
      "texto_es": "agua",
      "tipo": "palabra",
      "categoria": "naturaleza"
    }
  }
  ```
- **Respuesta 404:** si no hay lote activo.

#### `POST /audio-upload-url`
- **Grupo:** Collaborators
- **Body:** `{ "respuesta_id": "uuid", "content_type": "audio/webm" }`
- **Respuesta 200:** `{ "upload_url": "https://s3...", "audio_key": "audios/..." }`
- La URL tiene TTL de 900 segundos (15 min).

#### `POST /responses`
- **Grupo:** Collaborators
- **Header:** `Idempotency-Key: <uuid-por-tarjeta>`
- **Body:**
  ```json
  {
    "palabra_id": "uuid",
    "lote_id": "uuid",
    "traduccion_aymara": "uma",
    "audio_key": "audios/...",
    "variantes": [{ "texto": "unu", "region": "Oruro" }],
    "comentario": "uso informal",
    "saltada": false
  }
  ```
- **Respuesta 201:** `{ "respuesta_id": "uuid" }`
- **Respuesta 409:** si ya existe una respuesta con la misma `Idempotency-Key` (retorna la respuesta original, no duplica).
- **Validación:** si `saltada = false`, `traduccion_aymara` y `audio_key` son obligatorios.

### 4.2 Administrador — Léxico

#### `POST /admin/lexicon/import`
- **Grupo:** Admins
- **Body:** multipart/form-data con el archivo CSV o Excel.
- **Respuesta 200:**
  ```json
  {
    "importadas": 48,
    "rechazadas": 2,
    "errores": [
      { "fila": 12, "motivo": "campo tipo inválido: 'oracion'" },
      { "fila": 23, "motivo": "texto_es vacío" }
    ]
  }
  ```

#### `POST /admin/lexicon`
- **Grupo:** Admins
- **Body:** `{ "texto_es": "luna", "tipo": "palabra", "categoria": "naturaleza" }`
- **Respuesta 201:** `{ "palabra_id": "uuid" }`

### 4.3 Revisión e historial

#### `GET /review/next`
- **Grupo:** Reviewers, Admins
- **Prioridad:** muestras de colaboradores en muestreo (estado `nuevo`) primero.
- **Respuesta 200:** objeto completo de la muestra (frase, traducción, variantes, comentario, audio_key, speaker_uuid).
- **Respuesta 204:** si no hay muestras pendientes.

#### `POST /reviews`
- **Grupo:** Reviewers, Admins
- **Body:**
  ```json
  {
    "respuesta_id": "uuid",
    "decision": "rechazada",
    "motivo": "audio inaudible o con ruido",
    "comentario": "Se escucha ruido de fondo en toda la grabación."
  }
  ```
- **Validación:** si `decision = "rechazada"`, `motivo` y `comentario` son obligatorios.
- **Respuesta 201:** `{ "revision_id": "uuid" }`
- **Efecto colateral:** actualiza `estado_revision` en la Respuesta; si rechazada, decrementa `veces_texto` / `veces_audio` del elemento y lo devuelve a la cola.

#### `GET /reviews`
- **Grupo:** Reviewers, Admins
- **Query params:** `revisor_id`, `decision`, `motivo`, `categoria`, `fecha_desde`, `fecha_hasta`, `frase`, `page`, `limit`
- **Respuesta 200:** `{ "items": [...], "next_token": "..." }`

### 4.4 Administrador — Métricas y exportación

#### `GET /admin/metrics`
- **Grupo:** Admins
- **Respuesta 200:**
  ```json
  {
    "total_muestras_meta": 100000,
    "aprobadas": 1240,
    "pendientes_revision": 83,
    "colaboradores_activos": 12,
    "horas_audio": 4.2,
    "por_variante": { "La Paz": 800, "Oruro": 440 },
    "por_categoria": { "naturaleza": 300, "familia": 200 },
    "por_tipo": { "palabra": 1000, "frase": 240 }
  }
  ```

#### `POST /admin/export`
- **Grupo:** Admins
- **Body:** `{ "formato": "csv", "solo_aprobadas": true }`
- **Lógica:** genera el archivo en memoria o en S3 temporal, retorna presigned GET URL.
- **Respuesta 200:** `{ "download_url": "https://s3...", "total_registros": 1240 }`
- **Garantía:** el archivo generado nunca contiene campos `email`, `nombre`, `cognito_sub`.

---

## 5. Flujos principales

### 5.1 Flujo de registro y consentimiento

```
Navegador → GET / → Amplify sirve la SPA
SPA → Cognito Hosted UI → Google OAuth
Google → Cognito callback → token JWT
SPA → GET /me → Lambda me
  ↳ busca cognito_sub en GSI de Usuarios
  ↳ si no existe: crea usuario nuevo con UUID, grupo Collaborators, estado "nuevo"
  ↳ si consentimiento_version es null → redirige a pantalla de consentimiento (pantalla 02)
SPA → POST /consent → Lambda consent → guarda version + fecha
SPA → redirige a selección de lote (pantalla 03)
```

### 5.2 Flujo de traducción (tarjeta por tarjeta)

```
SPA → GET /batches/current → Lambda batches → retorna tarjeta_actual
Usuario escribe traducción y graba audio
SPA → POST /audio-upload-url → Lambda upload-url → presigned PUT URL (TTL 15 min)
SPA → PUT directo a S3 (audio)
SPA → POST /responses (con Idempotency-Key) → Lambda responses
  ↳ valida entrada
  ↳ verifica idempotencia (si ya existe: retorna 409 con la respuesta original)
  ↳ guarda Respuesta en DynamoDB
  ↳ incrementa indice_actual en Lote
  ↳ actualiza veces_texto / veces_audio en Lexico_Base (escritura condicional)
  ↳ actualiza ultima_actividad en Lote
SPA → muestra siguiente tarjeta o pantalla de fin de lote
```

**Fallo de red:** si el PUT a S3 o el POST /responses falla, la SPA conserva el estado local y muestra «Reintentar». Al reintentar reutiliza la misma `Idempotency-Key` para no duplicar.

### 5.3 Flujo de auditoría

```
Revisor → GET /review/next → Lambda reviews
  ↳ busca Respuestas con estado_revision = "pendiente"
  ↳ prioriza colaboradores en estado "nuevo"
  ↳ retorna la muestra completa + presigned GET URL del audio (TTL 15 min)
Revisor escucha y lee → pulsa Aprobar o Rechazar
SPA → POST /reviews → Lambda reviews
  ↳ valida que si decision = "rechazada", motivo y comentario estén presentes
  ↳ inserta registro en Revisiones
  ↳ actualiza estado_revision en Respuesta
  ↳ si rechazada: decrementa contadores en Lexico_Base, elemento vuelve a cola
  ↳ si aprobada: evalúa si el colaborador debe pasar a "verificado"
```

### 5.4 Liberación de reservas vencidas

```
CloudWatch Events (cron cada hora) → Lambda batch-cleanup
  ↳ busca Lotes con estado = "activo" y ultima_actividad < (ahora - 72h)
  ↳ por cada lote vencido:
      ↳ estado → "vencido"
      ↳ decrementa reservas_activas en cada elemento del lote
```

*Nota: la Lambda `batch-cleanup` no está en la lista de rutas API porque no la invoca el frontend; la invoca CloudWatch Events.*

---

## 6. Frontend — Estructura y componentes

**Stack:** React 18 + Vite + TypeScript  
**Autenticación:** `@aws-amplify/auth` v6  
**Estilo:** Tailwind CSS (propuesto) o CSS modules — *(decisión pendiente: confirmar con Joaquin)*  
**Identidad visual:** granate aguayo `#9E1B32` (primario), azul Titicaca `#1F4E79` (secundario), amarillo quinua `#E8A33D` (acento), verde puna `#3C7A4A` (éxito), fondo arena `#F7F1E8`. Tipografía Inter.

### 6.1 Estructura de carpetas

```
frontend/src/
├── components/
│   ├── ui/              ← Button, Input, Badge, Modal, Spinner
│   ├── layout/          ← AppShell, Navbar, ProtectedRoute
│   └── common/          ← CharacterPicker, AudioPlayer, ProgressBar
├── features/
│   ├── auth/            ← LoginPage, ConsentPage, ProfilePage
│   ├── batch/           ← BatchSelectPage, BatchEndPage, useBatch
│   ├── card/            ← CardPage, VariantsSection, CommentField
│   ├── recorder/        ← AudioRecorder, useMediaRecorder
│   └── admin/
│       ├── dashboard/   ← DashboardPage, MetricsCard
│       ├── audit/       ← AuditPage, ReviewCard, useReview
│       ├── history/     ← HistoryPage, RevisionTimeline
│       ├── lexicon/     ← LexiconPage, ImportForm, LexiconTable
│       └── export/      ← ExportPage
├── services/
│   ├── api.ts           ← cliente HTTP (fetch + token + retry)
│   ├── s3.ts            ← subida directa por presigned URL
│   └── idempotency.ts   ← generación y persistencia de claves por tarjeta
├── hooks/
│   ├── useAuth.ts
│   └── useCurrentBatch.ts
├── routes/
│   └── index.tsx        ← React Router, rutas protegidas por grupo
├── styles/
│   └── tokens.css       ← variables CSS con la paleta
└── utils/
    ├── aymara.ts        ← insertar caracteres especiales en cursor
    └── format.ts        ← fechas, duración de audio
```

### 6.2 Pantallas y rutas

| Ruta | Pantalla (mockup) | Grupos |
|------|-------------------|--------|
| `/login` | 01 — Ingreso con Google | Público |
| `/consent` | 02/06 — Consentimiento y privacidad | Collaborators (sin consentimiento) |
| `/batch` | 03 — Elegir / continuar lote | Collaborators |
| `/batch/card` | 04 — Tarjeta de traducción | Collaborators |
| `/batch/end` | 05 — Fin de lote | Collaborators |
| `/admin/dashboard` | 07 — Dashboard | Admins |
| `/admin/audit` | 08 — Auditoría | Reviewers, Admins |
| `/admin/lexicon` | 09 — Banco de frases | Admins |
| `/admin/users` | 10 — Colaboradores | Admins |
| `/admin/export` | 11 — Exportar dataset | Admins |
| `/admin/history` | 12 — Historial de revisiones | Reviewers, Admins |

### 6.3 Componentes críticos

**`AudioRecorder`**
- Usa `MediaRecorder` del navegador.
- Estados: `idle → recording → stopped → playing`
- Acepta `audio/webm` (Chrome/Android) y `audio/mp4` (Safari/iOS).
- Al detener emite un `Blob` y llama a `onRecordingReady(blob)`.
- Duración máxima: 30 s con alerta visual a los 25 s.

**`CharacterPicker`**
- Botones para: `ä`, `ï`, `ü`, `'` (apóstrofo de consonantes glotalizadas).
- Al pulsar un botón inserta el carácter en la posición del cursor del `<textarea>` referenciado vía `ref`.

**`ProtectedRoute`**
- Envuelve rutas que requieren grupo específico.
- Si el token no tiene el grupo requerido, redirige a `/login` o muestra 403.

**`api.ts`**
- `baseURL` leída de variable de entorno `VITE_API_BASE_URL`.
- Adjunta token JWT de Amplify en cada petición.
- Reintenta automáticamente ante 5xx (máximo 3 intentos con backoff exponencial).
- Lanza errores tipados `ApiError { status, message }`.

---

## 7. Backend — Estructura y responsabilidades

### 7.1 Estructura de carpetas

```
backend/
├── template.yaml          ← definición SAM de todos los recursos
├── samconfig.toml         ← configuración de despliegue
└── src/
    ├── functions/
    │   ├── batches/       ← POST /batches, GET /batches/current
    │   ├── responses/     ← POST /responses
    │   ├── upload-url/    ← POST /audio-upload-url
    │   ├── lexicon/       ← POST /admin/lexicon, POST /admin/lexicon/import
    │   ├── reviews/       ← GET /review/next, POST /reviews, GET /reviews
    │   ├── metrics/       ← GET /admin/metrics
    │   ├── export/        ← POST /admin/export
    │   ├── me/            ← GET /me, POST /consent, PUT /me/profile
    │   └── batch-cleanup/ ← invocado por CloudWatch Events (no expuesto en API)
    └── lib/
        ├── dynamo.ts      ← cliente DynamoDB Document Client
        ├── s3.ts          ← presigned URL helper
        ├── auth.ts        ← extracción y verificación de grupo desde token
        ├── validation.ts  ← validadores reutilizables (zod)
        ├── idempotency.ts ← verificación de clave de idempotencia en DynamoDB
        └── errors.ts      ← clases de error tipadas + handler de respuesta
```

### 7.2 Convenciones

- Cada función Lambda tiene su propio `package.json` o se empaqueta con `esbuild` desde `template.yaml`.
- El runtime es Node.js 22.x (consistente con el setup actual del repositorio).
- Los tipos de las tablas DynamoDB se definen en `lib/types.ts` y se comparten con el frontend mediante un paquete local o copia manual.
- Las escrituras condicionales para atomicidad usan `ConditionExpression` de DynamoDB.
- Los errores de validación retornan 400 con detalle por campo.

---

## 8. Infraestructura AWS — SAM

### 8.1 Recursos en `template.yaml`

| Recurso SAM | Tipo AWS | Notas |
|-------------|----------|-------|
| `AruUserPool` | `AWS::Cognito::UserPool` | Google como IdP externo |
| `AruUserPoolClient` | `AWS::Cognito::UserPoolClient` | Para el frontend |
| `AdminsGroup` | `AWS::Cognito::UserPoolGroup` | |
| `ReviewersGroup` | `AWS::Cognito::UserPoolGroup` | |
| `CollaboratorsGroup` | `AWS::Cognito::UserPoolGroup` | |
| `AruHttpApi` | `AWS::Serverless::HttpApi` | Autorizador JWT nativo, CORS |
| `LexicoBaseTable` | `AWS::DynamoDB::Table` | PAY_PER_REQUEST, GSI estado-index |
| `UsuariosTable` | `AWS::DynamoDB::Table` | PAY_PER_REQUEST, GSI cognito_sub-index |
| `LotesTable` | `AWS::DynamoDB::Table` | PAY_PER_REQUEST, GSI user_id-index |
| `RespuestasTable` | `AWS::DynamoDB::Table` | PAY_PER_REQUEST, 2 GSI |
| `RevisionesTable` | `AWS::DynamoDB::Table` | PAY_PER_REQUEST, 2 GSI |
| `AudioBucket` | `AWS::S3::Bucket` | BlockPublicAccess, SSE-S3, CORS |
| `BatchCleanupRule` | `AWS::Events::Rule` | Cron cada hora → `BatchCleanupFunction` |
| Lambda (8 funciones) | `AWS::Serverless::Function` | Variables de entorno desde parámetros |

### 8.2 Outputs del stack (consumidos por el frontend)

| Output | Descripción |
|--------|-------------|
| `ApiBaseUrl` | URL base del HTTP API |
| `UserPoolId` | ID del User Pool de Cognito |
| `UserPoolClientId` | Client ID para el frontend |
| `AudioBucketName` | Nombre del bucket de audio |

### 8.3 IAM — Principio de mínimo privilegio

- Cada Lambda tiene su propio rol IAM con permisos específicos.
- `BatchCleanupFunction`: `dynamodb:Query`, `dynamodb:UpdateItem` en Lotes y Lexico_Base.
- `UploadUrlFunction`: `s3:PutObject` en `AudioBucket` con prefijo `audios/*`.
- `ExportFunction`: `dynamodb:Scan` en Respuestas, `s3:PutObject` en prefijo `exports/*`.
- `MeFunction`: `dynamodb:GetItem`, `dynamodb:PutItem`, `dynamodb:UpdateItem` en Usuarios.
- Ninguna Lambda tiene `dynamodb:*` ni `s3:*` globales.
- Ninguna clave de acceso AWS se guarda en el repositorio; el despliegue usa el perfil AWS CLI del desarrollador o CI/CD.

### 8.4 Parámetros de despliegue (`samconfig.toml`)

```toml
[default.deploy.parameters]
stack_name = "aru-prod"
region = "us-east-2"
confirm_changeset = true
resolve_s3 = true
s3_prefix = "aru"
capabilities = "CAPABILITY_IAM"
```

---

## 9. Seguridad

| Capa | Control |
|------|---------|
| Transporte | HTTPS obligatorio en Amplify y API Gateway |
| Autenticación | Cognito JWT, validado por API Gateway antes de llegar a Lambda |
| Autorización | Cada Lambda verifica el grupo en `cognito:groups` del token |
| Bucket S3 | Acceso público bloqueado; solo presigned URLs con TTL ≤ 15 min |
| DynamoDB Usuarios | IAM: solo las Lambdas `me` y `export` tienen acceso |
| Exportación | La Lambda de exportación filtra explícitamente `email`, `nombre`, `cognito_sub` antes de escribir el archivo |
| Repositorio | `.gitignore` incluye `.env*`; los outputs de SAM se cargan desde variables de entorno en el frontend |
| Validación de entrada | Todos los bodies se validan con zod antes de tocar DynamoDB |

---

## 10. Monitoreo y costos

| Herramienta | Uso |
|-------------|-----|
| AWS Budgets | Alerta cuando el gasto acumulado supera USD 15 (alerta temprana) y USD 19 (crítica). Umbral absoluto mensual. |
| CloudWatch Logs | Logs automáticos de cada Lambda; retención de 7 días para minimizar costos. |
| CloudWatch Alarms | Alarma si tasa de errores 5xx de cualquier Lambda supera el 5 % en 5 minutos. |
| DynamoDB modo bajo demanda | Sin costos de capacidad aprovisionada; solo se paga por lecturas/escrituras reales. |

**Estimación de costos en desarrollo (< 1.000 usuarios activos):**
- Lambda: prácticamente USD 0 (capa gratuita cubre 1 M invocaciones/mes).
- DynamoDB: < USD 1/mes con tráfico bajo.
- S3: < USD 0.50/mes para los primeros 10.000 audios (≈ 50 GB a ~5 MB por audio).
- Cognito: gratuito hasta 50.000 MAU.
- API Gateway HTTP API: USD 1 por millón de solicitudes.

---

## 11. Decisiones de diseño pendientes

| Decisión | Estado | Responsable |
|----------|--------|-------------|
| Framework CSS del frontend (Tailwind vs CSS modules) | Pendiente | Joaquin Bermejo |
| Alojamiento frontend: Amplify Hosting vs S3+CloudFront | Pendiente | Sebastián Chacón |
| Gestión de tipos compartidos frontend/backend (paquete local vs copia) | Pendiente | Leonardo + Joaquin |
| Runtime Node.js: el repositorio actual usa 22.x pero el PRD indica 20.x. Se propone mantener 22.x. | Pendiente confirmación | Sebastián Chacón |
| Estrategia de testing: Jest + Testing Library (propuesto) | Pendiente | Todo el equipo |
| Variables de entorno del frontend: `.env.local` manual vs script que lea outputs SAM | Pendiente | Sebastián + Joaquin |

> **Contradicción identificada entre documentos:** el PRD (sección 7) indica Node.js 20 como runtime, pero el `template.yaml` del repositorio ya usa Node.js 22.x. Se recomienda usar 22.x (LTS activo) y actualizar el PRD. Sebastián debe confirmar antes de la Entrega 1.
