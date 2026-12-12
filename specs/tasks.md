# Aru — Backlog de implementación

**Versión:** 1.4  
**Basado en:** `PRD.md` v1.4 · `specs/requirements.md` v1.4 · `specs/design.md` v1.4  
**Estado:** T0.1–T0.5, T1.1a, T1.1b, T1.2, T1.4, T1.6, T1.7, T1.8, T2.1–T2.5, T3.1–T3.7, T4.1, T4.2, T4.3, T5.1, T5.2, T6.1, T6.2, T6.3 y T6.4 implementadas y validadas localmente. El flujo E2E de colaborador, revisor, administrador y exportación fue probado mediante SAM Local, DynamoDB Local y LocalStack (ver «Demo local E2E» en `specs/audit.md`, sección 11).

El stack `aru-dev` también fue desplegado en una cuenta AWS de prueba, en la región `us-east-2` (Ohio). Se verificaron los recursos principales: 7 tablas DynamoDB, bucket S3, Cognito, Google IdP, API Gateway, SQS, EventBridge, alarmas CloudWatch y AWS Budgets. Se creó un administrador de prueba mediante invitación de Cognito.

T1.3 y las funcionalidades pendientes de integración requieren completar las validaciones end-to-end correspondientes. T7.1 está completada (con excepción acotada de `:*` en log streams). T7.2 está implementada, pendiente de la primera ejecución de GitHub Actions y de activar la protección de la rama `main`. T7.3 está parcialmente completada: faltan la publicación del frontend en Cloudflare Pages, la configuración final del redirect URI de Google, la prueba real de inicio de sesión y el smoke test desde un dispositivo móvil. T7.4 queda pendiente de incorporar la evidencia final de estas pruebas.

Los bloqueos relacionados con los permisos IAM de `UploadUrlFunction` y las notificaciones de AWS Budgets fueron resueltos mediante decisiones del responsable del proyecto.

**Región de despliegue:** `us-east-2` (Ohio), debido a que la SCP de la organización bloquea `us-east-1`.  
**Hosting del frontend:** Cloudflare Pages (DP-12).

Evidencia y detalle de las pruebas en `specs/audit.md`, secciones 11, 12 y 13.

**Equipo:**
- **SC** — Sebastián Chacón: infraestructura AWS, SAM, Cognito, IAM, S3, CI/CD, monitoreo, costos, despliegue.
- **LC** — Leonardo Carrillo: backend Lambda, DynamoDB, lógica de negocio, API, revisiones, exportación.
- **JB** — Joaquin Bermejo: frontend React, UX, componentes, grabación de audio, panel administrativo.

**Prioridades:** P0 = MVP obligatorio · P1 = importante si MVP estable · P2 = nice to have, fuera del alcance inicial.

**Cambios respecto a v1.3:**
- Añadida T0.5 (inicialización SAM — SC).
- Corregida T0.3 (Node.js 26.x — Active LTS, disponible en Lambda).
- Corregida T0.4/T0.5 (entorno `aru-dev` para desarrollo; `aru-prod` separado).
- Corregida T1.6 (SQS VisibilityTimeout = 1800 s; Event Source Mapping en T6.2).
- Corregida T1.7 (EventBridge sin dependencia circular).
- Corregida T1.8 (ruta canónica `plataforma_Amta/frontend/`).
- Corregida T3.2 (Queries separadas por estado; liberación atómica de asignación-reserva; `active_batch_id` limpiado solo al finalizar compensación).
- Corregida T3.3 (idempotencia y respuesta en misma `TransactWriteItems`; DP-8 deshabilitado por defecto; `orden_colaborador` y `ciclo_verificacion`).
- Corregida T3.4 (Amplify v6: `fetchAuthSession({ forceRefresh: true })`).
- Corregida T4.1 (contadores de verificación con `orden_colaborador`, `ciclo_verificacion`, `contada_en_verificacion`; `texto_es` en Revisiones).
- Corregida T6.1 (tres Queries separadas para colaboradores activos; muestras pendientes como métrica explícita).
- Corregida T6.2 (exportación reanudable con checkpoints; URL generada en cada consulta GET, no almacenada; Event Source Mapping aquí).
- Corregida T6.3 (URL regenerable en cada consulta).
- Separada exportación básica P0 (T6.3) de dashboard P1 (T6.4).
- Corregida T7.1 (Gitleaks para escaneo de secretos).
- Corregida T7.3 (tamaños de lote válidos mínimo 10).

---

## Fase 0 — Fundamentos del repositorio

### T0.1 — Resolver versiones del frontend y unificar estructura de carpetas
| Campo | Valor |
|-------|-------|
| Requisito | DP-12, DP-13 |
| Responsable | SC |
| Apoyo | JB |
| Estimación | 3 h |
| Prioridad | P0 — bloqueante |
| Dependencias | — |
| Archivos | `plataforma_Amta/frontend/package.json`, raíz del repo, `.gitignore` raíz |
| Estado | Completada — evidencia en `specs/audit.md` §11. DP-13 sigue pendiente de confirmación de JB. |

**Descripción:** El `package.json` existente usa React 19 y TypeScript 7.0 beta. El diseño especifica React 18 y TypeScript 5.x estable. La carpeta del frontend está en `plataforma_Amta/frontend/`; el diseño espera `frontend/`. Confirmar con JB la ubicación y versiones definitivas.

**Criterios de aceptación:**
- `package.json` del frontend declara React `^18.x`, TypeScript `^5.x`, Vite `^5.x`.
- Carpeta del frontend con la estructura definida en `design.md` §6.1.
- `.gitignore` raíz excluye `node_modules/`, `.env*`, `dist/`, `.aws-sam/`.

**Pruebas:** `npm install` sin errores; `npm run build` sin errores de tipos.

**DoD:** Versiones confirmadas; DP-13 marcado como resuelto si JB confirma Tailwind.

---

### T0.2 — Crear `.env.example` y documentar configuración local
| Campo | Valor |
|-------|-------|
| Requisito | NF5 |
| Responsable | SC |
| Estimación | 1 h |
| Prioridad | P0 — bloqueante |
| Dependencias | T0.1 |
| Archivos | `.env.example` (frontend y raíz), `README.md` |
| Estado | Completada — evidencia en `specs/audit.md` §11. |

**Criterios de aceptación:**
- `.env.example` lista todas las `VITE_*` variables sin valores reales.
- `README.md` describe cómo generar `.env.local` con `scripts/load-env.sh`.
- Ninguna variable real committed.

**DoD:** Un miembro nuevo puede configurar el entorno leyendo solo el README.

---

### T0.3 — Validar compatibilidad del runtime de Node.js
| Campo | Valor |
|-------|-------|
| Requisito | DP-1 |
| Responsable | SC |
| Apoyo | LC |
| Estimación | 2 h |
| Prioridad | P0 — bloqueante |
| Dependencias | T0.5 |
| Archivos | `backend/template.yaml`, `backend/package.json` |
| Estado | Completada — DP-1 resuelto en `specs/audit.md`. |

**Descripción:** El repositorio actualmente usa `nodejs22.x` en `template.yaml`. Node.js 26.x está disponible en AWS Lambda (Active LTS desde octubre de 2026, lanzado en mayo de 2026). Actualizar el runtime a `nodejs26.x` y verificar que las herramientas de build (esbuild, ts-jest) son compatibles. Esta tarea **no modifica código ni dependencias** — solo actualiza la configuración del runtime en `template.yaml` y valida que el proyecto puede compilar con esta versión.

**Criterios de aceptación:**
- `sam validate` pasa con `nodejs26.x`.
- `sam local invoke` ejecuta una función de prueba sin errores.
- DP-1 marcado como resuelto en `specs/audit.md`.

**DoD:** `sam validate` verde con `nodejs26.x`; decisión DP-1 documentada.

---

### T0.4 — Actualizar `samconfig.toml`
| Campo | Valor |
|-------|-------|
| Requisito | NF9 |
| Responsable | SC |
| Estimación | 1 h |
| Prioridad | P0 |
| Dependencias | T0.5 |
| Archivos | `backend/samconfig.toml` |
| Estado | Completada — evidencia en `specs/audit.md` §11. |

**Criterios de aceptación:**
- `sam validate --lint` retorna 0 errores.
- `stack_name = "aru-dev"` (entorno de desarrollo), `region = "us-east-2"`.
- `parameter_overrides` incluye `Environment=dev`, `BatchExpiryHours`, `AudioPresignedTtl`, `FrontendOrigin`.
- El perfil de producción (`aru-prod`) queda separado en la sección `[prod.deploy.parameters]`.

---

### T0.5 — Inicialización del proyecto AWS SAM y estructura base del backend
| Campo | Valor |
|-------|-------|
| Requisito | NF9, toda la infraestructura backend |
| Responsable | SC |
| Apoyo | LC |
| Estimación | 4 h |
| Prioridad | P0 — **BLOQUEANTE** para toda la infraestructura |
| Dependencias | — |
| Archivos | `backend/template.yaml`, `backend/samconfig.toml`, `backend/src/` (estructura vacía) |
| Estado | Completada — evidencia en `specs/audit.md` §11. |

**Descripción:** El `backend/template.yaml` actual es el Hello World del template SAM inicial. Esta tarea lo reemplaza con el esqueleto de Aru. SC es el único responsable de crear y mantener el template SAM completo.

La tarea incluye:
1. Reemplazar `backend/template.yaml` con el esqueleto Aru v1.4: `Transform: AWS::Serverless-2016-10-31`, descripción, `Globals`, `Parameters` (Environment, BatchExpiryHours, AudioPresignedTtl, FrontendOrigin, NMax), `Outputs` (ApiBaseUrl, UserPoolId, UserPoolClientId, CognitoHostedUIDomain, AudioBucketName, ExportQueueUrl).
2. El esqueleto no incluye todavía los 10 Lambdas completos. Incluye la estructura de los recursos y los placeholders necesarios para que LC pueda añadir las funciones sin modificar la estructura de Outputs ni parámetros.
3. Crear la estructura de carpetas `backend/src/functions/` y `backend/src/lib/` vacías (sin código).
4. Actualizar `backend/samconfig.toml` con `stack_name = "aru-dev"` para el entorno de desarrollo, `region = "us-east-2"`. El perfil de producción (`aru-prod`) se configura por separado en la sección `[prod.deploy.parameters]`.
5. Ejecutar `sam validate --lint` sobre el esqueleto vacío y confirmar que pasa.

**Criterios de aceptación:**
- `backend/template.yaml` tiene `Transform: AWS::Serverless-2016-10-31`.
- Los `Parameters` y `Outputs` del diseño están presentes.
- La carpeta `hello-world/` puede coexistir o eliminarse (decisión de SC).
- `sam validate --lint` pasa.

**Pruebas:** `sam validate --lint` sin errores.

**DoD:** El esqueleto SAM está en el repositorio y validado. LC puede empezar a añadir Lambdas. Las siguientes tareas de infraestructura (T1.1a a T1.7) amplían este mismo template.

---

## Fase 1 — Infraestructura AWS base (SC)

### T1.1a — Cognito User Pool, dominio Hosted UI y grupos
| Campo | Valor |
|-------|-------|
| Requisito | F1.1, F1.7 |
| Responsable | SC |
| Estimación | 4 h |
| Prioridad | P0 — bloqueante para auth |
| Dependencias | T0.5 |
| Archivos | `backend/template.yaml` |
| Estado | **Desplegada en AWS** (`aru-dev`, `us-east-2`): User Pool, dominio, App Client y grupos creados. Outputs verificados. Falta confirmar login real por correo/Google y callback con el dominio definitivo de Cloudflare. Evidencia en `specs/audit.md` §13. |

**Descripción:** Añadir al template SAM: `AruUserPool`, `AruUserPoolDomain` (necesario para que `CognitoHostedUIDomain` sea un output válido), `AruUserPoolClient` (sin secret, flujo code, callbacks para dev y prod), `AdminsGroup`, `ReviewersGroup`, `CollaboratorsGroup`. El `AruGoogleIdP` se crea con placeholder; se configura después con T1.1b.

**Criterios de aceptación:**
- `sam validate` pasa.
- Outputs `UserPoolId`, `UserPoolClientId`, `CognitoHostedUIDomain` presentes.
- El Hosted UI acepta la URL de callback del frontend.

**DoD:** Despliegue exitoso; login con Google redirige correctamente al Hosted UI.

---

### T1.1b — Script `configure-google-idp.sh` para Google OAuth post-deploy
| Campo | Valor |
|-------|-------|
| Requisito | F1.1 |
| Responsable | SC |
| Estimación | 2 h |
| Prioridad | P0 — bloqueante para auth |
| Dependencias | T1.1a |
| Archivos | `scripts/configure-google-idp.sh`, `README.md` |
| Estado | **IdP Google configurado en AWS** con Client ID y secreto de SSM. Falta agregar el redirect URI de Cognito en Google Cloud y probar login Google. Evidencia en `specs/audit.md` §13. |

**Descripción:** CloudFormation no soporta SSM SecureString en `ProviderDetails` de Cognito. Este script lee `/aru/google/client_secret` de SSM Parameter Store y llama a `aws cognito-idp update-identity-provider` para configurar el IdP. El secret debe estar en SSM antes de ejecutar el script. No duplicar en otra tarea.

**Criterios de aceptación:**
- El script acepta `stack-name` y `region` como parámetros.
- Login con Google real produce token JWT con `cognito:groups`.
- Ningún secreto en el repositorio ni en logs de CloudFormation.

**DoD:** Login con Google real funciona en entorno dev.

---

### T1.2 — 7 tablas DynamoDB con índices completos
| Campo | Valor |
|-------|-------|
| Requisito | F2–F11, design.md §3 |
| Responsable | SC |
| Apoyo | LC (revisión de índices) |
| Estimación | 4 h |
| Prioridad | P0 — bloqueante para todo el backend |
| Dependencias | T0.5 |
| Archivos | `backend/template.yaml` |
| Estado | **Desplegada en AWS**: 7 tablas creadas en `aru-dev`; TTL de Idempotency `ENABLED` sobre `expires_at`. Evidencia en `specs/audit.md` §13. |

**Descripción:** Añadir al template SAM las 7 tablas con sus GSI exactos según `design.md` §3. `IdempotencyTable` debe tener TTL habilitado en `expires_at` (tipo N, epoch seconds). `RespuestasTable` GSI `estado_revision-timestamp-index` con proyección `ALL`; `palabra_id-timestamp-index` con proyección `INCLUDE`.

**Criterios de aceptación:**
- `sam validate` pasa.
- Cada tabla tiene exactamente los GSI de `design.md` §3, con PK, SK y proyección correctos.
- TTL habilitado en `IdempotencyTable` sobre `expires_at` (N).
- Todas las tablas en `PAY_PER_REQUEST`.

**DoD:** Tablas desplegadas; LC verifica patrones de acceso.

---

### T1.3 — Bucket S3 con CORS para presigned POST
| Campo | Valor |
|-------|-------|
| Requisito | F4.2, NF5 |
| Responsable | SC |
| Apoyo | LC |
| Estimación | 2 h |
| Prioridad | P0 |
| Dependencias | T0.5 |
| Archivos | `backend/template.yaml` |
| Estado | **Bucket desplegado**. Block Public Access (4/4), SSE-S3 y sin versionado verificados en AWS. Falta presigned POST autenticado desde navegador. Evidencia en `specs/audit.md` §13. |

**Descripción:** `AudioBucket` con Block Public Access total, SSE-S3, sin versionado. Nombre incluye `AccountId` para unicidad global: `aru-audio-${AWS::AccountId}-${Environment}`. CORS con `AllowedMethods: [POST, GET]`, `AllowedOrigins` parametrizable por entorno (`FrontendOrigin`).

**Criterios de aceptación:**
- Block Public Access: todos los ajustes activados.
- CORS permite POST y GET desde el origen del frontend.
- Intentar subir sin presigned URL → 403.

**DoD:** Una presigned POST generada por la Lambda funciona desde el navegador sin errores CORS.

---

### T1.4 — HTTP API Gateway con autorizador JWT y CORS
| Campo | Valor |
|-------|-------|
| Requisito | F1.8, NF5 |
| Responsable | SC |
| Apoyo | LC |
| Estimación | 2 h |
| Prioridad | P0 |
| Dependencias | T1.1a |
| Archivos | `backend/template.yaml` |
| Estado | **Desplegada en AWS**: 20 rutas, JWT authorizer y CORS. Verificado 401 sin token y preflight OPTIONS 204 con CORS. Falta prueba con token real. Evidencia en `specs/audit.md` §13. |

**Criterios de aceptación:**
- Sin token → 401. Con token válido → llega a la Lambda.
- Preflight OPTIONS → 200 con headers CORS correctos.
- Header `Idempotency-Key` está en `AllowHeaders`.

---

### T1.5 — Roles IAM de mínimo privilegio
| Campo | Valor |
|-------|-------|
| Requisito | NF5, PV2 |
| Responsable | SC |
| Apoyo | LC (revisión de permisos DynamoDB) |
| Estimación | 4 h |
| Prioridad | P0 |
| Dependencias | T1.2, T1.3 |
| Archivos | `backend/template.yaml` |
| Estado | **10 roles desplegados** con permisos explícitos. Bloqueo de `UploadUrlFunction` resuelto y PV2/design actualizados. Falta revisión cruzada final de IAM en AWS. Evidencia en `specs/audit.md` §13. |

**Descripción:** Políticas IAM individuales para cada una de las 10 Lambdas según `design.md` §8.3. `MeFunction` necesita `cognito-idp:AdminAddUserToGroup`. `ResponsesFunction` necesita `s3:GetObject` en `audios/*` para HeadObject. `UploadUrlFunction` necesita `s3:PutObject` en `audios/*` para firmar la presigned POST. Ningún rol tiene `dynamodb:*` ni `s3:*` globales.

**Criterios de aceptación:**
- Ningún rol tiene wildcards de acción o recurso.
- La lista de Lambdas con acceso a `UsuariosTable` coincide exactamente con `design.md` §8.3 y PV2.

**DoD:** Revisión cruzada documentada en `specs/audit.md`.

---

### T1.6 — SQS para exportación asíncrona
| Campo | Valor |
|-------|-------|
| Requisito | F7 (exportación grande), design.md §4.7 |
| Responsable | SC |
| Apoyo | LC |
| Estimación | 2 h |
| Prioridad | P0 |
| Dependencias | T0.5 |
| Archivos | `backend/template.yaml` |
| Estado | **Desplegada en AWS**: ExportQueue (VisibilityTimeout 1800 s, retención 24 h, redrive maxReceiveCount 3), ExportDLQ y Event Source Mapping verificados. Evidencia en `specs/audit.md` §13. |

**Descripción:** `ExportQueue` con `VisibilityTimeout: 1800` (30 minutos — mayor que el timeout de ExportFunction de 300 s, con margen para reintentos y latencia variable de SQS), retención 24 h. `ExportDLQ` con `maxReceiveCount: 3`. Output `ExportQueueUrl`. El Event Source Mapping que conecta esta cola con `ExportFunction` se define en T6.2, cuando la función exista, para evitar dependencias circulares.

**Criterios de aceptación:**
- `sam validate` pasa.
- `VisibilityTimeout = 1800 s` (30 min > timeout de ExportFunction de 300 s).
- `ExportFunction` está configurada con el evento SQS.

---

### T1.7 — AWS Budgets, CloudWatch Alarms y EventBridge
| Campo | Valor |
|-------|-------|
| Requisito | NF6, F2.5 |
| Responsable | SC |
| Estimación | 2 h |
| Prioridad | P0 |
| Dependencias | T0.5 |
| Archivos | `backend/template.yaml` o script de setup |
| Estado | **Desplegada en AWS**: 12 alarmas en estado OK, EventBridge `rate(1 hour)` con target Lambda, logs 7 días y Budget COST USD 20 con notificaciones absolutas 15/19. Falta confirmar la suscripción de correo de Budgets. Evidencia en `specs/audit.md` §13. |

**Criterios de aceptación:**
- Budgets: alertas a USD 15 y USD 19 al email del equipo.
- CloudWatch: una alarm por función Lambda (tasa de errores > 5 % en 5 min). Alarm separada para `ExportFunction` (duración > 240 s). `API-5XXError` como métrica independiente de API Gateway.
- Retención de logs: 7 días.
- `BatchCleanupRule` EventBridge `rate(1 hour)` definida en esta tarea. La regla apunta a `BatchCleanupFunction` (definida en T3.2). Para evitar dependencia circular, la regla se define con `!GetAtt BatchCleanupFunction.Arn` y SAM resuelve la referencia en el mismo template. T3.2 debe estar en el mismo template para que la referencia funcione — no en un stack separado.

---

### T1.8 — Script `load-env.sh`
| Campo | Valor |
|-------|-------|
| Requisito | DP-12 |
| Responsable | SC |
| Apoyo | JB |
| Estimación | 1 h |
| Prioridad | P0 |
| Dependencias | T1.1a, T1.4 |
| Archivos | `scripts/load-env.sh`, `README.md` |
| Estado | **Probado contra el stack real**: genera `VITE_API_BASE_URL`, `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_USER_POOL_CLIENT_ID`, `VITE_COGNITO_HOSTED_UI_DOMAIN` y `VITE_COGNITO_GOOGLE=true`. Evidencia en `specs/audit.md` §13. |

**Descripción:** Script bash que lee los outputs del stack SAM y genera `plataforma_Amta/frontend/.env.local` (ruta canónica actual; actualizar si T0.1 cambia la ubicación) con las cinco variables requeridas. No duplicar con T1.1b.

**Criterios de aceptación:**
- `load-env.sh <stack-name>` genera `plataforma_Amta/frontend/.env.local` (ruta canónica actual del repositorio) con `VITE_API_BASE_URL`, `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_USER_POOL_CLIENT_ID`, `VITE_COGNITO_HOSTED_UI_DOMAIN` y `VITE_COGNITO_GOOGLE`.
- Si T0.1 cambia la ruta del frontend, actualizar el script.
- `.env.local` está en `.gitignore`.

---

## Fase 2 — Backend base (LC)

### T2.1 — Estructura de carpetas y librería compartida `lib/`
| Campo | Valor |
|-------|-------|
| Requisito | design.md §7 |
| Responsable | LC |
| Estimación | 4 h |
| Prioridad | P0 — bloqueante para todo el backend |
| Dependencias | T0.5 |
| Archivos | `backend/src/`, `backend/jest.config.js`, `backend/src/tsconfig.json` |
| Estado | Completada — evidencia en `specs/audit.md` §11. Implementada en `jest.config.js` (no `.ts`) para no depender de `ts-node`. |

**Descripción:** Estructura de carpetas según `design.md` §7.1. Archivos `lib/`: `types.ts` (interfaces de las 7 tablas con todos los campos de `design.md` §3), `dynamo.ts`, `s3.ts` (presigned POST + GET + HeadObject), `auth.ts` (`requireGroup`, `requireActiveAccount`), `validation.ts` (wrapper zod), `idempotency.ts` (PutItem condicional atómico con `request_hash`), `verification.ts` (`evaluarVerificacion`), `errors.ts`. Configurar `jest.config.ts` y `tsconfig.json`.

**Criterios de aceptación:**
- `tsc --noEmit` pasa sin errores.
- Tests unitarios de `auth.ts` y `errors.ts` pasan.
- `idempotency.ts` implementa PutItem condicional con `attribute_not_exists(idempotency_key)` y verifica `request_hash`.
- `s3.ts` incluye helper de HeadObject.

**DoD:** `npm test` verde; `tsc --noEmit` sin errores.

---

### T2.2 — Lambda `me` (GET /me, POST /consent, PUT /me/profile)
| Campo | Valor |
|-------|-------|
| Requisito | F1.1–F1.6 |
| Responsable | LC |
| Apoyo | SC (variable de entorno Cognito) |
| Estimación | 5 h |
| Prioridad | P0 |
| Dependencias | T2.1, T1.2, T1.1a |
| Archivos | `backend/src/functions/me/`, `backend/template.yaml` |
| Estado | Completada (validación local) — 17 pruebas unitarias/integración con DynamoDB Local y grupo de Cognito inyectado; primer login, consentimiento idempotente y perfil verificados. En modo local (`AWS_SAM_LOCAL=true` + `ENVIRONMENT=local`) no se llama a Cognito y el bypass local asigna el grupo. La validación con Cognito real queda pendiente de despliegue. |

**Descripción:** `GET /me` crea el usuario si no existe (busca por GSI `cognito_sub-index`), genera UUID, llama a `AdminAddUserToGroup("Collaborators")`. La respuesta incluye `estado_cuenta`. Nunca retorna `email`, `nombre`, `cognito_sub`. `POST /consent` idempotente por versión.

**Criterios de aceptación:**
- Primer login: usuario con `estado_verificacion: "nuevo"`, `estado_cuenta: "activo"`, `active_batch_id: null`.
- Dos llamadas a `POST /consent` con misma versión → 200 la segunda.
- `GET /me` nunca expone datos personales.

**DoD:** Tests de integración pasan; función en `template.yaml` con permisos IAM correctos.

---

### T2.3 — Lambda `upload-url` (POST /audio-upload-url)
| Campo | Valor |
|-------|-------|
| Requisito | F4.2, NF2 |
| Responsable | LC |
| Apoyo | SC (bucket S3) |
| Estimación | 3 h |
| Prioridad | P0 |
| Dependencias | T2.1, T1.3 |
| Archivos | `backend/src/functions/upload-url/` |
| Estado | Implementada y validada localmente. Cuenta con pruebas unitarias y pruebas de integración utilizando DynamoDB Local y SAM Local. El bloqueo de permisos IAM fue resuelto mediante autorización del responsable del proyecto. La validación end-to-end en AWS queda pendiente de despliegue. Evidencia en `specs/audit.md` §11. |

**Descripción:** Validar todos los parámetros: `respuesta_id` (UUID v4), `lote_id` pertenece al usuario y está activo, `palabra_id` está en la posición `indice_actual`, `content_type` válido, `estado_cuenta = "activo"`. El `speaker_uuid` se extrae del token, nunca del body. Generar presigned POST con `content-length-range: [1, 10485760]`. La extensión de la clave S3 se calcula del `content_type`.

**Criterios de aceptación:**
- `content_type` inválido → 400.
- Un usuario no puede generar URL para `respuesta_id` de otro usuario.
- TTL = 900 s.
- Condición `content-length-range` en la presigned POST.

**DoD:** Tests pasan; función en `template.yaml`.

---

### T2.4 — Lambda `lexicon` (GET, POST individual, POST import, PUT estado)
| Campo | Valor |
|-------|-------|
| Requisito | F5.1–F5.4 |
| Responsable | LC |
| Estimación | 5 h |
| Prioridad | P0 |
| Dependencias | T2.1, T1.2 |
| Archivos | `backend/src/functions/lexicon/` |
| Estado | Completada — evidencia en `specs/audit.md` §11. Función y rutas HTTP en `template.yaml` (T1.4); validación end-to-end pendiente de despliegue. |

**Descripción:** `GET /admin/lexicon` con paginación por GSI. `POST /admin/lexicon` individual. `POST /admin/lexicon/import`: parsear CSV o Excel, validar cada fila independientemente, importar en bloques de 25 con `BatchWriteItem`, reintentar `UnprocessedItems` máximo 3 veces. `PUT /admin/lexicon/{palabra_id}` para cambiar estado (ej. `"rechazada"`). Timeout 30 s.

**Criterios de aceptación:**
- Una fila CSV inválida no bloquea las demás.
- El resumen incluye fila, campo y motivo de cada rechazo.
- `GET` retorna solo elementos del estado solicitado.

**Pruebas:** CSV con 3 válidas + 1 tipo inválido + 1 texto vacío → 3 importadas, 2 errores.

**DoD:** Tests pasan; función en `template.yaml` con timeout = 30 s.

---

### T2.5 — Lambda `users` (GET /admin/users, PUT /admin/users/:id)
| Campo | Valor |
|-------|-------|
| Requisito | F1.7, F10.5 |
| Responsable | LC |
| Estimación | 3 h |
| Prioridad | P0 |
| Dependencias | T2.1, T1.2 |
| Archivos | `backend/src/functions/users/` |
| Estado | Completada — evidencia en `specs/audit.md` §11. Función y rutas HTTP en `template.yaml` (T1.4); validación end-to-end pendiente de despliegue. |

**Descripción:** `GET /admin/users` usa GSI `estado_verificacion-index` si filtra, Scan con paginación si no. Respuesta **nunca** incluye `email`, `nombre`, `cognito_sub`. `PUT` acepta `{ "estado_verificacion": "nuevo" | "verificado" }` o `{ "estado_cuenta": "activo" | "suspendido" }` — independientes. Revertir verificación resetea `primeras_revisiones_completadas` y `primeras_aprobadas` a 0.

**Criterios de aceptación:**
- Reviewer → 403 en ambas rutas.
- Respuesta de `GET` no contiene datos personales.
- Suspender conserva `estado_verificacion`.

**DoD:** Tests pasan.

---

## Fase 3 — Flujo del colaborador (LC + JB)

### T3.1 — Lambda `batches` (POST /batches, GET /batches/current)
| Campo | Valor |
|-------|-------|
| Requisito | F2.1–F2.8, F9.0 |
| Responsable | LC |
| Apoyo | SC |
| Estimación | 10 h |
| Prioridad | P0 — ruta crítica |
| Dependencias | T2.1, T1.2 |
| Archivos | `backend/src/functions/batches/` |
| Estado | Completada (validación local) — evidencia en `specs/audit.md` §11. Función y rutas HTTP en `template.yaml` (T1.4/T1.5); validación end-to-end pendiente de despliegue. |

**Descripción:** Creación de lotes con bloqueo atómico por usuario (`active_batch_id`) y estrategia de dos fases según `design.md` §4.2. Lotes ≤ 49: `TransactWriteItems` máx 100 acciones (1 Lote + 1 Usuarios + N Asignaciones + N Lexico = 2+2N ≤ 100 para N≤49). Lotes > 49: estado `"provisionando"` → bloques de 49 → `"activo"`. Lotes parciales cuando hay menos elementos que los solicitados. Reglas de cobertura P0: condición `aprobadas_texto + reservas_activas < N_máx` Y `aprobadas_audio + reservas_activas < N_máx`. Selección MVP: menor cobertura con desempate aleatorio.

**Criterios de aceptación:**
- Dos peticiones simultáneas del mismo usuario → solo un lote (bloqueo atómico).
- Banco con 15 elementos, lote solicitado de 20 → `partial: true`, `total: 15`, `requested_size: 20`.
- Banco con 0 elementos → 400 `sin_elementos_disponibles`.
- Lote de 500 funciona sin superar límites de DynamoDB.
- Fallo en fase 2 → estado `"fallido"`; `active_batch_id` se conserva hasta que `batch-cleanup` compense (T3.2).

**Pruebas:** Test de concurrencia (dos peticiones paralelas del mismo usuario); test de lote parcial; test de lote > 49 con fallo simulado.

**DoD:** Todos los criterios verificados con tests.

---

### T3.2 — Lambda `batch-cleanup` (invocada por EventBridge)
| Campo | Valor |
|-------|-------|
| Requisito | F2.5, F2.8 |
| Responsable | LC |
| Apoyo | SC (EventBridge rule) |
| Estimación | 4 h |
| Prioridad | P0 |
| Dependencias | T2.1, T1.2, T1.7 |
| Archivos | `backend/src/functions/batch-cleanup/` |
| Estado | Completada — evidencia en `specs/audit.md` §11. Función y regla EventBridge en `template.yaml` (T1.7); validación end-to-end pendiente de despliegue. |

**Descripción:** Realiza **tres Queries separadas** en el GSI `estado-ultima_actividad-index` — una para `estado = "activo"`, otra para `"provisionando"` y otra para `"fallido"`. DynamoDB `KeyConditionExpression` no soporta `IN` en partition key. Las Queries de "activo" y "provisionando" filtran `ultima_actividad < (ahora - 72h)`. La de "fallido" no tiene restricción de tiempo. Por cada lote: (1) marcar el Lote como `"vencido"` o `"fallido_compensado"` con condición de estado; (2) para cada par `(user_id, palabra_id)` correspondiente a las primeras `palabras_adquiridas` posiciones, ejecutar **`TransactWriteItems` atómico** con dos acciones: cambiar Asignaciones de `"asignada"` a `"liberada"` (condición `estado = "asignada"`) y decrementar `reservas_activas` en Lexico_Base (condición `>= 1`); (3) **solo después de completar todas las compensaciones**: limpiar `active_batch_id` en Usuarios (condición `active_batch_id = lote_id`). Procesar en sub-bloques de 24 pares por transacción.

**Criterios de aceptación:**
- Lote activo con 73 h de inactividad → estado `"vencido"`.
- Solo las asignaciones en estado `"asignada"` se liberan; las `"respondida"` y `"saltada"` no se tocan.
- `reservas_activas` no llega a valores negativos.
- Idempotente: ejecutar dos veces sobre el mismo lote no produce cambios incorrectos ni decrementos dobles.
- El cambio de estado en Asignaciones y el decremento en Lexico_Base ocurren atómicamente (misma `TransactWriteItems`).
- `active_batch_id` del usuario se limpia **solo** después de compensar todas las reservas del lote.
- Lotes `"fallido"` → `"fallido_compensado"`.

**Pruebas:** Test con lote de 72:30 h (no limpia) y 73 h (limpia); test de idempotencia; test de que un lote fallido a mitad de compensación no deja `active_batch_id = null` prematuramente.

**DoD:** Tests pasan; invocable con `sam local invoke`.

---

### T3.3 — Lambda `responses` (POST /responses)
| Campo | Valor |
|-------|-------|
| Requisito | F3.7, F4.1–F4.7, F10.3 |
| Responsable | LC |
| Estimación | 10 h |
| Prioridad | P0 — ruta más crítica |
| Dependencias | T2.1, T2.3, T3.1 |
| Archivos | `backend/src/functions/responses/` |
| Estado | Completada (validación local) — evidencia en `specs/audit.md` §11. Función y rutas HTTP en `template.yaml` (T1.4/T1.5); validación end-to-end pendiente de despliegue. |

**Descripción:** La operación central es una única `TransactWriteItems` atómica que incluye: registro de idempotencia (`PutItem` condicional con `attribute_not_exists`), creación de la respuesta, cambio de estado en `Asignaciones`, decremento de `reservas_activas` en `Lexico_Base`, avance de `indice_actual` en `Lotes`, y actualización de `total_aportes` en `Usuarios`. La verificación previa de idempotencia (lectura + hash) se hace antes de la transacción como optimización, pero la condición `attribute_not_exists` dentro de la transacción es la garantía real de atomicidad. Si la transacción falla en la condición de idempotencia → retornar respuesta original. Si falla en otra acción → retornar 500 y permitir reintento (la clave no quedó registrada). `HeadObject` antes de la transacción (DP-7). Los campos `orden_colaborador` y `ciclo_verificacion` se calculan y guardan al crear la respuesta. DP-8 deshabilitado por defecto (`ENABLE_AUTO_APPROVE=false`).

**Criterios de aceptación:**
- Dos peticiones simultáneas con mismo `Idempotency-Key` → solo una crea la respuesta; la segunda retorna el `respuesta_id` original.
- Misma clave con body diferente (`request_hash` diferente) → 409.
- Si la transacción falla en una acción que no sea idempotencia, la clave no queda registrada y el cliente puede reintentar con la misma clave.
- HeadObject falla (audio no existe) → 400.
- Audio con clave que no comienza por `audios/{speaker_uuid}/` → 400.
- Colaborador suspendido → 403.
- La reserva del elemento se libera en la misma `TransactWriteItems` que guarda la tarjeta.
- `orden_colaborador` y `ciclo_verificacion` correctos en cada respuesta guardada.
- DP-8 deshabilitado por defecto: todas las respuestas van a `"pendiente"` sin importar `estado_verificacion`.

**Pruebas:** Test de idempotencia simultánea; test de HeadObject fallido; test de completación de lote.

**DoD:** Todos los criterios verificados.

---

### T3.4 — Frontend: configuración base, router, auth y pantallas 01–02
| Campo | Valor |
|-------|-------|
| Requisito | F1.1–F1.6 |
| Responsable | JB |
| Apoyo | SC (outputs SAM) |
| Estimación | 6 h |
| Prioridad | P0 |
| Dependencias | T0.1, T1.1a, T1.4, T1.8 |
| Archivos | `frontend/src/main.tsx`, `frontend/src/routes/`, `frontend/src/features/auth/`, `frontend/src/services/api.ts`, `frontend/src/hooks/useAuth.ts` |
| Estado | Implementada y probada localmente (modo simulado) — evidencia en `specs/audit.md` §11. Además, la demo local incluye login real con Google vía proxy, sin Cognito (`VITE_AUTH_MODE=local-google`), para mostrar el flujo completo. Pendiente: login real con Google contra el stack desplegado y prueba en Chrome Android / Safari iOS. |

**Descripción:** Configurar `@aws-amplify/auth` v6. Implementar `LoginPage` (01), `ConsentPage` (02), `PrivacyPage` (06). Implementar `ProtectedRoute`. `api.ts` con token JWT y retry ante 5xx (3 intentos, backoff 1–2–4 s). `useAuth.ts`. Al volver del login, forzar renovación del token con `fetchAuthSession({ forceRefresh: true })` (API de `@aws-amplify/auth` v6 — **no** `Auth.currentAuthenticatedUser()`, que es API de Amplify v5) para incluir el grupo `Collaborators` recién asignado en los claims del JWT.

**Criterios de aceptación:**
- Flujo login → consentimiento → selección de lote funciona end-to-end.
- Sin consentimiento, `/batch` redirige a `/consent`.
- Collaborator en `/admin/*` → 403 en pantalla.

**Pruebas:** Test de `ProtectedRoute` con grupo incorrecto; test de `api.ts` con retry simulado.

**DoD:** Flujo probado en Chrome para Android y Safari para iOS.

---

### T3.5 — Frontend: pantallas 03–05 y lógica de lote
| Campo | Valor |
|-------|-------|
| Requisito | F2.1–F2.8, F3.1–F3.7, F4.1–F4.7 |
| Responsable | JB |
| Apoyo | LC |
| Estimación | 10 h |
| Prioridad | P0 — ruta crítica |
| Dependencias | T3.4, T3.1, T3.3 |
| Archivos | `frontend/src/features/batch/`, `frontend/src/features/card/`, `frontend/src/services/idempotency.ts`, `frontend/src/utils/aymara.ts` |
| Estado | Completada (con API simulada) — evidencia en `specs/audit.md` §11. Pendiente conexión con la API desplegada. |

**Descripción:** `BatchSelectPage` (03) con aviso si `partial: true`. `CardPage` (04) con `CharacterPicker`, `VariantsSection`, `CommentField`, botón Saltar. `BatchEndPage` (05). `idempotency.ts` usando `localStorage` para claves, `respuesta_id` y borradores de texto. IndexedDB para Blob de audio si está disponible en el navegador.

**Criterios de aceptación:**
- Si hay lote parcial, el frontend informa cuántos elementos se asignaron.
- «Guardar y siguiente» deshabilitado sin traducción o audio.
- Al cerrar el navegador en la tarjeta 7 de 20 y volver, se muestra la tarjeta 7 con el borrador.
- `CharacterPicker` inserta en la posición del cursor.

**DoD:** Prueba manual end-to-end en móvil (Android Chrome + iOS Safari).

---

### T3.6 — Frontend: `AudioRecorder` y subida a S3 con presigned POST
| Campo | Valor |
|-------|-------|
| Requisito | F3.3, F4.2, NF2 |
| Responsable | JB |
| Apoyo | LC |
| Estimación | 7 h |
| Prioridad | P0 — ruta crítica |
| Dependencias | T3.4, T2.3 |
| Archivos | `frontend/src/features/recorder/`, `frontend/src/services/s3.ts` |
| Estado | Completada — evidencia en `specs/audit.md` §11. Pendiente subida real a S3 con el stack desplegado. |

**Descripción:** `AudioRecorder` detecta codec disponible. Estados: `idle → recording → stopped → playing`. Alerta a 25 s, detención automática a 30 s. Mide duración por diferencia de tiempo. Emite `onRecordingReady({ blob, durationSeg, contentType })`. `s3.ts` construye `FormData` con los `fields` de la presigned POST y sube directamente a S3. El Blob se conserva en memoria del componente hasta recibir 201; se persiste en IndexedDB si está disponible antes de la subida.

**Criterios de aceptación:**
- Chrome: audio WebM/Opus. Safari: MP4/AAC.
- Archivo > 10 MB: S3 retorna 400; el frontend muestra error claro.
- Si la subida falla, el Blob se conserva para reintentar.

**Pruebas:** Test del `FormData` con `fields` correctos; test de los estados de la máquina.

**DoD:** Grabación probada en dispositivo real Android e iOS.

---

### T3.7 — Frontend: mobile-first y accesibilidad
| Campo | Valor |
|-------|-------|
| Requisito | NF1, NF7, NF8 |
| Responsable | JB |
| Estimación | 3 h |
| Prioridad | P0 |
| Dependencias | T3.5, T3.6 |
| Archivos | `frontend/src/styles/tokens.css`, pantallas 01–05 |
| Estado | Completada — 0 violaciones de axe a 360 px y 1440 px; evidencia en `specs/audit.md` §11. |

**Criterios de aceptación:**
- Botones ≥ 48 px de alto en móvil.
- Pantallas correctas a 360 px de ancho.
- Controles de audio con `aria-label` descriptivos.
- Contraste nivel AA verificado con axe o Chrome DevTools.

**DoD:** Reporte de axe sin errores críticos; prueba visual documentada.

---

## Fase 4 — Auditoría y revisiones (LC + JB)

### T4.1 — Lambda `reviews` (GET /review/next, POST /reviews/{id}/reserve, POST /reviews, GET /reviews)
| Campo | Valor |
|-------|-------|
| Requisito | F6.1–F6.9, F8, F10.1–F10.6 |
| Responsable | LC |
| Estimación | 10 h |
| Prioridad | P0 |
| Dependencias | T2.1, T3.3 |
| Archivos | `backend/src/functions/reviews/`, `backend/src/lib/verification.ts` |
| Estado | Completada (validación local) — 17 pruebas unitarias de concurrencia, transiciones de contadores, re-revisión, verificación 20/18, búsqueda por frase, desnormalización de `texto_es` y renovación de reserva por el mismo revisor. Las rutas HTTP están en `template.yaml`; la validación con DynamoDB/AWS real queda pendiente de despliegue. |

**Descripción:** `GET /review/next` con `UpdateItem` condicional que incluye `estado_revision = "pendiente"` en la condición (evita reservar muestra ya revisada desde que fue leída del GSI). Reintentos hasta 3 veces. `POST /reviews/{id}/reserve` para re-revisión (sin restricción de `estado_revision` previo). `POST /reviews` con actualización de contadores según transición de estado, y actualización de contadores de verificación (`primeras_revisiones_completadas`, `primeras_aprobadas`) usando `orden_colaborador`, `ciclo_verificacion` y `contada_en_verificacion` para garantizar que cada respuesta se contabilice una sola vez en el ciclo correcto. `evaluarVerificacion` evalúa cuando `primeras_revisiones_completadas == 20`. `GET /reviews` con paginación, filtros, y `busqueda_frase` como FilterExpression sobre `texto_es` (campo desnormalizado en `Revisiones`, GSI `revisor_id-fecha-index` proyección ALL).

**Criterios de aceptación:**
- Dos revisores en paralelo reciben muestras diferentes.
- `POST /reviews` rechazado sin motivo ni comentario → 400.
- Transición aprobada → rechazada decrementa los contadores de aprobadas.
- Re-revisión de la misma muestra no incrementa `primeras_revisiones_completadas` ni `primeras_aprobadas` una segunda vez.
- Después de 20 revisiones (del ciclo actual) con ≥ 18 aprobadas: `estado_verificacion = "verificado"`.
- Re-revisión de muestra ya aprobada funciona (vía `POST /reviews/{id}/reserve`).
- `GET /reviews?busqueda_frase=agua` retorna revisiones de muestras que contienen «agua» (con advertencia de rendimiento documentada).
- `texto_es` está desnormalizado en `Revisiones` al crear el registro.

**Pruebas:** Test de concurrencia de revisores; test de cada transición de contadores; test de evaluación de verificación; test de búsqueda por frase.

**DoD:** Todos los criterios verificados con tests.

---

### T4.2 — Frontend: pantalla de auditoría (pantalla 08)
| Campo | Valor |
|-------|-------|
| Requisito | F6.1–F6.9 |
| Responsable | JB |
| Apoyo | LC |
| Estimación | 6 h |
| Prioridad | P0 |
| Dependencias | T3.4, T4.1 |
| Archivos | `frontend/src/features/admin/audit/` |
| Estado | Completada (validación local) — pruebas de UI para rechazo bloqueado sin motivo/comentario, atajos A/R/Espacio, 204, re-revisión y Speaker_UUID visible. Validación con backend real y Android pendiente de despliegue. |

**Criterios de aceptación:**
- Botón Rechazar deshabilitado sin motivo y comentario.
- Espacio reproduce el audio.
- Speaker_UUID visible, no nombre ni email.
- «Sin muestras pendientes» cuando recibe 204.
- Botones ≥ 48 px en móvil.

**DoD:** Probado en Chrome escritorio y Android.

---

### T4.3 — Frontend: pantalla de historial de revisiones (pantalla 12)
| Campo | Valor |
|-------|-------|
| Requisito | F8.1–F8.5 |
| Responsable | JB |
| Apoyo | LC |
| Estimación | 5 h |
| Prioridad | P1 |
| Dependencias | T3.4, T4.1 |
| Archivos | `frontend/src/features/admin/history/` |
| Estado | Completada (validación local) — filtros combinados por revisor/colaborador/decisión, resumen de aprobadas y rechazadas por colaborador, línea de tiempo cronológica, aviso de rendimiento y exportación CSV de todas las páginas filtradas. Validación con backend real pendiente de despliegue. |

**Descripción:** Tabla paginada con filtros. Campo de búsqueda por texto de frase (con aviso de rendimiento). Filtro por colaborador (`speaker_uuid` anónimo) con resumen de aprobadas/rechazadas. Panel de detalle con línea de tiempo. Resumen por revisor. Exportar CSV del historial filtrado.

**Criterios de aceptación:**
- Filtrar por revisor y decisión retorna filas correctas.
- Línea de tiempo muestra decisiones en orden cronológico.
- El campo de búsqueda muestra aviso de que puede ser lento para datasets grandes.

**DoD:** Prueba manual con datos reales.

---

## Fase 5 — Administración y léxico (LC + JB)

### T5.1 — Frontend: banco de frases (pantalla 09)
| Campo | Valor |
|-------|-------|
| Requisito | F5.1–F5.4 |
| Responsable | JB |
| Apoyo | LC |
| Estimación | 5 h |
| Prioridad | P0 |
| Dependencias | T3.4, T2.4 |
| Archivos | `frontend/src/features/admin/lexicon/` |
| Estado | Completada (validación local) — resumen de importación con fila/campo/motivo, cuatro estados diferenciados por color y paginación con `next_token`. Pruebas de UI y build pasan; falta validar con backend real. |

**Criterios de aceptación:**
- Resumen de importación muestra motivo por fila rechazada.
- Tabla diferencia visualmente estados pendiente, asignada, completada, rechazada.
- Paginación con `next_token`.

---

### T5.2 — Frontend: gestión de colaboradores (pantalla 10)
| Campo | Valor |
|-------|-------|
| Requisito | F10.5, F10.6 |
| Responsable | JB |
| Apoyo | LC |
| Estimación | 3 h |
| Prioridad | P0 |
| Dependencias | T3.4, T2.5 |
| Archivos | `frontend/src/features/admin/users/` |
| Estado | Completada (validación local) — tabla sin PII, acciones separadas de verificación y cuenta, y suspensión que conserva la verificación. Pruebas de UI y build pasan; falta validar con backend real. |

**Criterios de aceptación:**
- Ninguna fila muestra nombre, email o cognito_sub.
- Dos acciones separadas: cambiar verificación / cambiar estado de cuenta.
- Suspender no modifica estado de verificación.

---

## Fase 6 — Dashboard y exportación

### T6.1 — Lambda `metrics` (GET /admin/metrics)
| Campo | Valor |
|-------|-------|
| Requisito | F11.1–F11.4 |
| Responsable | LC |
| Estimación | 4 h |
| Prioridad | P1 |
| Dependencias | T2.1, T3.3 |
| Archivos | `backend/src/functions/metrics/` |
| Estado | Completada (validación local) — 3 pruebas unitarias: totales/desgloses, 3 Queries con ventana deslizante de 24 h, sin Scan y agregación de colaboradores distintos. Validación con DynamoDB/AWS real pendiente de despliegue. |

**Descripción:** Consulta el GSI `estado_revision-timestamp-index` de Respuestas paginando todos los resultados. Los desgloses por variante, categoría y tipo no requieren join (campos desnormalizados). **Colaboradores activos (últimas 24 h):** el GSI tiene `estado_revision` como PK, por lo que no es posible una consulta global por `timestamp`. Se ejecutan **tres Queries separadas** (una por `estado_revision`: `"pendiente"`, `"aprobada"`, `"rechazada"`), cada una con `timestamp >= (ahora - 24h)`. Se acumulan los `speaker_uuid` distintos de las tres. Ventana deslizante real, no inicio del día UTC. Las respuestas saltadas no tienen `estado_revision` y no se incluyen — correcto porque no son aportes. **Muestras pendientes de revisión:** Query con `estado_revision = "pendiente"` para contar total.

**Criterios de aceptación:**
- Totales de aprobadas y pendientes coinciden con un conteo directo en DynamoDB.
- La función no hace Scan completo de ninguna tabla.
- «Colaboradores activos» refleja ventana deslizante de 24 h calculada en el momento de la solicitud (tres Queries separadas por estado).
- «Muestras pendientes de revisión» aparece como métrica explícita en la respuesta.

**Pruebas:** Test con datos conocidos en DynamoDB local; test que verifica que `colaboradores_activos_hoy` usa tres Queries y no una Query con `IN`.

**DoD:** Tests pasan.

---

### T6.2 — Lambda `export` (POST /admin/export, GET /admin/export/:job_id, procesamiento SQS)
| Campo | Valor |
|-------|-------|
| Requisito | F7.1–F7.5 |
| Responsable | LC |
| Apoyo | SC (SQS + S3) |
| Estimación | 7 h |
| Prioridad | P0 |
| Dependencias | T2.1, T3.3, T1.6 |
| Archivos | `backend/src/functions/export/` |
| Estado | Completada y validada localmente end-to-end — 8 pruebas unitarias: creación/encolado, URL nueva por consulta, PII, solo aprobadas, cabecera CSV única, reanudación por checkpoint, idempotencia, aborto/estado `error`, exportación vacía, propagación de errores SQS y partes ≥ 5 MiB salvo la última. Correcciones tras revisión de JB: los errores SQS se propagan (reintento + DLQ), las partes acumulan hasta 5 MiB, `BatchSize: 1` y se quitaron acciones IAM inexistentes. Flujo local completo verificado: `POST /admin/export` → `scripts/local/process-export.sh` → `GET /admin/export/{id}` con `estado: completado` → descarga del CSV presignado. Falta validación real con 100k registros y entrega efectiva a la DLQ en AWS. |

**Descripción:** `POST /admin/export` crea job, escribe estado en S3 (`exports/jobs/{job_id}.json`), envía a SQS → retorna 202. `GET /admin/export/{job_id}` lee el estado del archivo S3 y, si el job está completado, **genera una nueva presigned GET URL en el momento de la consulta** (no almacena la URL en el job state; almacena solo el `s3_key`). El procesamiento es **reanudable**: procesa hasta 10.000 registros por invocación, guarda checkpoint (`last_evaluated_key`, `upload_id`, `parts`) en el job state, y si quedan registros encola un mensaje de continuación. Garantiza idempotencia por `job_id`. TTL de Lambda: 300 s. SQS `VisibilityTimeout`: 1800 s. El Event Source Mapping de SQS → ExportFunction se define en esta tarea (no en T1.6).

**Criterios de aceptación:**
- Archivo exportado no contiene `email`, `nombre`, `cognito_sub`.
- `solo_aprobadas = true` retorna solo registros aprobados.
- En tres filas aleatorias, texto_es, traduccion_aymara y audio_key coinciden con DynamoDB.
- Para 100.000 registros, el procesamiento se reanuda correctamente si la Lambda expira (checkpoint guardado).
- Dos invocaciones con el mismo `job_id` no duplican partes del archivo.
- Si falla, el mensaje va a la DLQ.
- `GET /admin/export/{job_id}` genera una nueva presigned URL en cada llamada cuando el estado es `"completado"`. La URL anterior puede haber expirado; la nueva siempre es válida por 1 hora desde el momento de la consulta.
- El Event Source Mapping de SQS → ExportFunction está definido en este template.

**Pruebas:** Test de ausencia de datos personales; test de idempotencia de procesamiento.

**DoD:** Tests pasan; función en `template.yaml` con timeout = 300 s.

---

### T6.3 — Frontend: exportación básica (pantalla 11) — P0
| Campo | Valor |
|-------|-------|
| Requisito | F7.1–F7.5 |
| Responsable | JB |
| Apoyo | LC |
| Estimación | 4 h |
| Prioridad | P0 |
| Dependencias | T3.4, T6.2 |
| Archivos | `frontend/src/features/admin/export/` |

**Descripción:** `ExportPage`: selector CSV/JSONL, checkbox «Solo aprobadas», botón Exportar que llama a `POST /admin/export` y recibe `job_id`. `useExportJob` hace polling a `GET /admin/export/{job_id}` cada 5 s. Muestra spinner y progreso. Cuando `estado = "completado"`, muestra botón Descargar.

**Criterios de aceptación:**
- Archivo exportado no contiene `email`, `nombre`, `cognito_sub`.
- `solo_aprobadas = true` retorna solo registros aprobados.
- El botón Descargar aparece cuando `estado = "completado"`.
- Si se pulsa Descargar dos veces separadas por más de 1 hora, la segunda llamada genera una nueva URL válida (el frontend llama a `GET /admin/export/{job_id}` cada vez, no guarda la URL anterior).
- Si `estado = "error"`, muestra mensaje descriptivo.

---

### T6.4 — Frontend: dashboard (pantalla 07) — P1
| Campo | Valor |
|-------|-------|
| Requisito | F11.1–F11.4 |
| Responsable | JB |
| Apoyo | LC |
| Estimación | 4 h |
| Prioridad | P1 |
| Dependencias | T3.4, T6.1 |
| Archivos | `frontend/src/features/admin/dashboard/` |

**Descripción:** Progreso global, métricas, desgloses por variante/categoría/tipo, botón Actualizar.

**Criterios de aceptación:**
- El dashboard muestra los totales correctos.
- «Colaboradores activos» refleja la última hora, no el día completo.

---

## Fase 7 — Seguridad, integración y despliegue (SC + LC + JB)

### T7.1 — Revisión integral de seguridad
| Campo | Valor |
|-------|-------|
| Requisito | NF5, PV1–PV7 |
| Responsable | SC |
| Apoyo | LC, JB |
| Estimación | 4 h |
| Prioridad | P0 — antes del despliegue final |
| Dependencias | todas las fases anteriores |
| Archivos | `specs/audit.md` |
| Estado | **Completada con excepción documentada.** IAM sin wildcards globales (solo `:*` acotado a cada log group para log streams), Gitleaks 0 leaks, S3 con Block Public Access 4/4 + SSE-S3 + sin versionado, exportación de muestra en AWS sin PII y checklist documentado. Evidencia en `specs/audit.md` §12 y §13. |

**Descripción:** Revisar roles IAM, verificar bucket S3, verificar ausencia de secretos en el repositorio.

**Criterios de aceptación:**
- Ningún rol IAM tiene wildcards.
- Escaneo de secretos con **Gitleaks** (`gitleaks detect --source . --verbose`) sobre el árbol de trabajo y el historial Git. Ningún secreto real en el repositorio. Gitleaks se instala solo para esta revisión; no es una dependencia de producción.
- `aws s3api get-public-access-block` confirma todos los ajustes activados en el bucket de audio.
- Una exportación de muestra no contiene campos personales.
- La lista de Lambdas con acceso a `UsuariosTable` coincide con PV2 de `specs/requirements.md`.
- Checklist de seguridad firmado en `specs/audit.md`.

**DoD:** Checklist completado; ningún secreto en el repositorio.

---

### T7.2 — Pipeline CI/CD
| Campo | Valor |
|-------|-------|
| Requisito | NF9 |
| Responsable | SC |
| Estimación | 3 h |
| Prioridad | P1 |
| Dependencias | T0.5 |
| Archivos | `.github/workflows/` o equivalente |
| Estado | **Implementado localmente:** `.github/workflows/ci.yml` con jobs backend/frontend y los comandos exigidos. Pendiente primera ejecución en GitHub Actions y activar branch protection en `main` para bloquear merges. Evidencia en `specs/audit.md` §12. |

**Criterios de aceptación:**
- El pipeline ejecuta `sam validate`, `npm test` (backend), `tsc --noEmit` (frontend), `npm run build` en cada push a `main`.
- Un PR con tests fallidos bloquea el merge.

---

### T7.3 — Despliegue de producción y smoke test
| Campo | Valor |
|-------|-------|
| Requisito | NF9 |
| Responsable | SC |
| Apoyo | LC, JB |
| Estimación | 3 h |
| Prioridad | P0 |
| Dependencias | todas las tareas de Fases 0–6 (P0 solamente) |
| Archivos | `README.md` |
| Estado | **Parcial:** `aru-dev` desplegado en AWS y administrador creado con invitación. Faltan Cloudflare Pages, redirect URI de Google, prueba de login real y smoke test completo desde celular/revisor/exportación/PII/Budgets. Evidencia en `specs/audit.md` §13. |

**Descripción:** Smoke test: (1) un colaborador completa un lote de **10 tarjetas** (tamaño mínimo válido) desde un celular real; (2) un revisor aprueba y rechaza muestras; (3) un administrador importa 3 frases, lanza una exportación y descarga el archivo; (4) verificar que el archivo no contiene PII; (5) verificar que el gasto en Budgets está por debajo de USD 15. El smoke test no depende de funcionalidades P1 (dashboard, historial completo). El despliegue no es bloqueado por tareas P1 no completadas.

**Criterios de aceptación:**
- Flujo completo funciona sin errores en producción.
- Gasto en Budgets < USD 15.
- El archivo exportado verificado manualmente no contiene PII.

**DoD:** Smoke test documentado en `README.md`; stack desplegado en us-east-2.

---

### T7.4 — Documentación final
| Campo | Valor |
|-------|-------|
| Responsable | SC |
| Apoyo | LC, JB |
| Estimación | 2 h |
| Prioridad | P0 |
| Dependencias | T7.3 |
| Estado | **Pendiente**: documentación de despliegue y administración ya existe; falta cerrar con la evidencia del smoke test T7.3. |

**Criterios de aceptación:**
- `README.md` incluye: configuración local, primer despliegue, scripts post-deploy, smoke test, cómo interpretar alarmas de CloudWatch.
- Un miembro nuevo puede clonar y llegar a un frontend funcional siguiendo solo el README.

---

## Resumen de esfuerzo

### Sebastián Chacón (SC)

| Tarea | Horas |
|-------|-------|
| T0.1 Versiones y estructura | 3 |
| T0.2 `.env.example` y README | 1 |
| T0.3 Validar runtime Node.js | 2 |
| T0.4 `samconfig.toml` | 1 |
| T0.5 Inicialización SAM (esqueleto) | 4 |
| T1.1a Cognito + Hosted UI | 4 |
| T1.1b Script Google IdP | 2 |
| T1.2 7 tablas DynamoDB | 4 |
| T1.3 Bucket S3 | 2 |
| T1.4 HTTP API Gateway | 2 |
| T1.5 Roles IAM | 4 |
| T1.6 SQS exportación | 2 |
| T1.7 Budgets + Alarms + EventBridge | 2 |
| T1.8 Script load-env | 1 |
| T7.1 Revisión de seguridad | 4 |
| T7.2 Pipeline CI/CD | 3 |
| T7.3 Despliegue + smoke test | 3 |
| T7.4 README final | 2 |
| **Total SC** | **46** |

### Leonardo Carrillo (LC)

| Tarea | Horas |
|-------|-------|
| T2.1 Estructura backend + lib/ | 4 |
| T2.2 Lambda me | 5 |
| T2.3 Lambda upload-url | 3 |
| T2.4 Lambda lexicon | 5 |
| T2.5 Lambda users | 3 |
| T3.1 Lambda batches | 10 |
| T3.2 Lambda batch-cleanup | 4 |
| T3.3 Lambda responses | 10 |
| T4.1 Lambda reviews | 10 |
| T6.1 Lambda metrics | 4 |
| T6.2 Lambda export (async) | 7 |
| **Total LC** | **65** |

### Joaquin Bermejo (JB)

| Tarea | Horas |
|-------|-------|
| T3.4 Config base, auth, pantallas 01–02 | 6 |
| T3.5 Pantallas 03–05 + idempotency localStorage | 10 |
| T3.6 AudioRecorder + S3 presigned POST | 7 |
| T3.7 Mobile-first + accesibilidad | 3 |
| T4.2 Pantalla auditoría (08) | 6 |
| T4.3 Pantalla historial (12) — P1 | 5 |
| T5.1 Banco de frases (09) | 5 |
| T5.2 Gestión colaboradores (10) | 3 |
| T6.3 Exportación (11) — P0 | 4 |
| T6.4 Dashboard (07) — P1 | 4 |
| **Total JB** | **53** |

**Total del proyecto: ~164 horas efectivas.**

---

## Dependencias críticas entre integrantes

| Punto de integración | Proveedor | Consumidor | Fase |
|----------------------|-----------|------------|------|
| Esqueleto SAM operativo | SC (T0.5) | LC (T2.1) | 0 |
| Outputs SAM: `UserPoolId`, `ApiBaseUrl` | SC (T1.1a, T1.4) | JB (T3.4) | 1 |
| Variables de entorno frontend | SC (T1.8) | JB (T3.4) | 1 |
| Contrato `POST /audio-upload-url` (presigned POST) | LC (T2.3) | JB (T3.6) | 2 |
| Contratos `POST /batches`, `GET /batches/current` (incluye `partial`) | LC (T3.1) | JB (T3.5) | 3 |
| Contrato `POST /responses` (incluye `respuesta_id` del cliente) | LC (T3.3) | JB (T3.5) | 3 |
| Contratos reviews (incluyendo re-revisión y `/reserve`) | LC (T4.1) | JB (T4.2) | 4 |
| Contrato `POST /admin/export` y `GET /admin/export/{job_id}` | LC (T6.2) | JB (T6.3) | 6 |
| Revisión IAM de las Lambdas | SC (T1.5) | LC (todo backend) | 1 |
| Nombre del bucket S3 (variable de entorno) | SC (T1.3) | LC (T2.3, T3.3) | 1 |

**Regla de integración:** cuando LC cambia el contrato de respuesta de una Lambda, notifica a JB **antes de hacer merge** a `main`. Cambios de outputs SAM que afectan variables de entorno del frontend los comunica SC.

---

## Primeras tareas que puede comenzar cada integrante en paralelo

| Integrante | Primera tarea | Puede comenzar cuando |
|------------|--------------|----------------------|
| SC | T0.5 — Inicialización SAM | Inmediatamente |
| LC | T2.1 — Estructura backend + lib/ | Cuando T0.5 esté completado (esqueleto SAM disponible) |
| JB | T0.1 — Versiones y estructura frontend | Inmediatamente, en paralelo con SC y LC |

---

## Matriz de trazabilidad de requisitos → tareas

| Requisito | Tarea(s) |
|-----------|----------|
| F1.1–F1.8 Autenticación | T0.5, T1.1a, T1.1b, T2.2, T3.4 |
| F2.1–F2.8 Lotes (incluyendo parciales y bloqueo atómico) | T3.1, T3.2 |
| F3.1–F3.7 Tarjeta de traducción | T3.5, T3.6 |
| F4.0–F4.7 Guardado (incluyendo `respuesta_id` cliente y localStorage) | T3.3, T3.5, T3.6 |
| F5.1–F5.4 Banco de frases | T2.4, T5.1 |
| F6.1–F6.9 Auditoría (incluyendo re-revisión) | T4.1, T4.2 |
| F7.1–F7.5 Exportación asíncrona | T6.2, T6.3 |
| F8.1–F8.5 Historial (incluyendo búsqueda por frase) | T4.1, T4.3 |
| F9.0 Cobertura P0 | T3.1 |
| F9.1–F9.4 Selección ponderada P1 | T3.1 (selección base); F9.2 es mejora futura |
| F10.1–F10.6 Colaborador verificado | T4.1, T2.5, T5.2 |
| F11.1–F11.4 Dashboard | T6.1, T6.4 |
| NF1 Mobile-first | T3.7, T4.2 |
| NF2 Audio + presigned POST | T2.3, T3.6 |
| NF3 Conectividad/retry | T3.4 (`api.ts`), T3.5, T3.6 |
| NF5 Seguridad + TTL | T1.3–T1.5, T7.1 |
| NF6 Costos | T1.7, T7.3 |
| NF9 Infraestructura SAM | T0.5, T1.1–T1.8, T7.2–T7.3 |
| PV1–PV7 Privacidad | T2.2, T3.4, T6.2, T7.1 |
| DP-1 Runtime | T0.3 (actualizar a nodejs26.x) |
| DP-7 HeadObject | T3.3 (resuelto) |


**Equipo:**
- **SC** — Sebastián Chacón: infraestructura AWS, SAM, Cognito, IAM, S3, CI/CD, monitoreo, costos, despliegue.
- **LC** — Leonardo Carrillo: backend Lambda, DynamoDB, lógica de negocio, API, revisiones, exportación.
- **JB** — Joaquin Bermejo: frontend React, UX, componentes, grabación de audio, panel administrativo.

**Prioridades:** P0 = MVP obligatorio · P1 = importante si MVP estable · P2 = nice to have, fuera del alcance inicial.
