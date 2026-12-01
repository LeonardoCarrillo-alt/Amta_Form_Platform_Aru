# Aru — Backlog de implementación

**Versión:** 1.3  
**Basado en:** `PRD.md` v1.3 · `specs/requirements.md` v1.3 · `specs/design.md` v1.3  
**Estado inicial de todas las tareas:** pendiente

**Equipo:**
- **SC** — Sebastián Chacón: infraestructura AWS, SAM, Cognito, IAM, S3, CI/CD, monitoreo, costos, despliegue.
- **LC** — Leonardo Carrillo: backend Lambda, DynamoDB, lógica de negocio, API, revisiones, exportación.
- **JB** — Joaquin Bermejo: frontend React, UX, componentes, grabación de audio, panel administrativo.

**Prioridades:** P0 = MVP obligatorio · P1 = importante si MVP estable · P2 = nice to have, fuera del alcance inicial.

---

## Fase 0 — Fundamentos del repositorio

### T0.1 — Resolver versiones del frontend y unificar estructura de carpetas
| Campo | Valor |
|-------|-------|
| Requisito | DP-1, DP-12, DP-13 |
| Responsable | SC |
| Apoyo | JB |
| Estimación | 3 h |
| Prioridad | P0 — bloqueante |
| Dependencias | — |
| Archivos | `plataforma_Amta/frontend/package.json`, raíz del repo, `.gitignore` raíz |

**Descripción:** El `package.json` existente usa React 19 y TypeScript 7.0 beta (prereleases inestables para producción). El diseño especifica React 18 y TypeScript 5.x estable. La carpeta del frontend está en `plataforma_Amta/frontend/`; el diseño espera `frontend/`. Confirmar con JB la ubicación y versiones definitivas y actualizar `package.json` a versiones estables.

**Criterios de aceptación:**
- `package.json` del frontend declara React `^18.x`, TypeScript `^5.x`, Vite `^5.x`.
- La carpeta del frontend tiene la ubicación y estructura definidas en `design.md` §6.1.
- `.gitignore` raíz excluye `node_modules/`, `.env*`, `dist/`, `.aws-sam/`.

**Pruebas:** `npm install` sin errores; `npm run build` produce bundle sin errores de tipos.

**DoD:** DP-1 parcialmente resuelto (versión confirmada); DP-13 marcado como resuelto si JB confirma Tailwind.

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

**Criterios de aceptación:**
- `.env.example` lista todas las `VITE_*` variables sin valores reales.
- `README.md` describe cómo generar `.env.local` desde los outputs SAM con `scripts/load-env.sh`.
- Ninguna variable real committed en el repositorio.

**DoD:** un miembro nuevo puede configurar el entorno local leyendo solo el README.

---

### T0.3 — Validar compatibilidad de Node.js 26.x
| Campo | Valor |
|-------|-------|
| Requisito | DP-1 |
| Responsable | SC |
| Apoyo | LC |
| Estimación | 2 h |
| Prioridad | P0 — bloqueante |
| Dependencias | T0.1 |
| Archivos | `backend/template.yaml`, `backend/package.json` |

**Descripción:** Verificar que `nodejs26.x` está disponible en AWS Lambda (us-east-2), que las herramientas de build (esbuild, ts-jest) son compatibles y que las dependencias del backend no tienen incompatibilidades. Actualizar `template.yaml` con `Runtime: nodejs26.x`. Actualizar `@types/node` a la versión correspondiente.

**Criterios de aceptación:**
- `sam validate` pasa con `nodejs26.x`.
- `sam local invoke` ejecuta una función de prueba sin errores.
- DP-1 marcado como resuelto en `specs/audit.md`.

**DoD:** `sam validate` verde; decisión DP-1 documentada como resuelta.

---

### T0.4 — Actualizar `samconfig.toml`
| Campo | Valor |
|-------|-------|
| Requisito | NF9 |
| Responsable | SC |
| Estimación | 1 h |
| Prioridad | P0 |
| Dependencias | T0.3 |
| Archivos | `backend/samconfig.toml` |

**Criterios de aceptación:**
- `stack_name = "aru-prod"`, `region = "us-east-2"`.
- `parameter_overrides` incluye `Environment`, `BatchExpiryHours`, `AudioPresignedTtl`, `FrontendOrigin`.
- `sam validate --lint` retorna 0 errores.

---

## Fase 1 — Infraestructura AWS base (SC)

### T1.1a — Cognito User Pool, dominio Hosted UI y grupos
| Campo | Valor |
|-------|-------|
| Requisito | F1.1, F1.7 |
| Responsable | SC |
| Estimación | 4 h |
| Prioridad | P0 — bloqueante para auth |
| Dependencias | T0.4 |
| Archivos | `backend/template.yaml` |

**Descripción:** Definir en SAM: `AruUserPool`, `AruUserPoolDomain`, `AruUserPoolClient` (sin secret, flujo code, callbacks para dev y prod), `AdminsGroup`, `ReviewersGroup`, `CollaboratorsGroup`. El dominio Hosted UI es necesario para que `CognitoHostedUIDomain` sea un output válido del stack.

**Criterios de aceptación:**
- `sam validate` pasa.
- Outputs `UserPoolId`, `UserPoolClientId`, `CognitoHostedUIDomain` presentes.
- El Hosted UI acepta la URL de callback del frontend (dev y prod).

**DoD:** despliegue exitoso; login con Google redirige correctamente al Hosted UI.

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

**Descripción:** El secreto de Google OAuth no puede inyectarse en SAM como SSM SecureString en la propiedad `ProviderDetails`. El script lee `/aru/google/client_secret` de SSM y llama a `aws cognito-idp update-identity-provider` para configurar el IdP. El secret debe estar en SSM antes de ejecutar el script. El script acepta `stack-name` y `region` como parámetros.

**Criterios de aceptación:**
- El script crea o actualiza el Identity Provider de Google en el User Pool.
- El login con Google real funciona (token incluye `cognito:groups`).
- Ningún secreto aparece en el repositorio ni en los logs de CloudFormation.

**DoD:** login con Google real funciona en entorno dev.

---

### T1.2 — 7 tablas DynamoDB con índices completos
| Campo | Valor |
|-------|-------|
| Requisito | F2–F11, design.md §3 |
| Responsable | SC |
| Apoyo | LC (revisión de índices) |
| Estimación | 4 h |
| Prioridad | P0 — bloqueante para todo el backend |
| Dependencias | T0.4 |
| Archivos | `backend/template.yaml` |

**Descripción:** Definir en SAM las 7 tablas con sus GSI exactos según `design.md` §3. `IdempotencyTable` debe tener TTL habilitado en el atributo `expires_at` (tipo N, epoch seconds). `RespuestasTable` GSI `estado_revision-timestamp-index` con proyección `ALL`; `palabra_id-timestamp-index` con proyección `INCLUDE`.

**Criterios de aceptación:**
- `sam validate` pasa.
- Cada tabla tiene exactamente los GSI de `design.md` §3, con PK, SK y proyección correctos.
- TTL habilitado en `IdempotencyTable` sobre `expires_at`.
- Todas las tablas en modo `PAY_PER_REQUEST`.

**DoD:** tablas desplegadas; LC verifica patrones de acceso.

---

### T1.3 — Bucket S3 con CORS para presigned POST
| Campo | Valor |
|-------|-------|
| Requisito | F4.2, NF5 |
| Responsable | SC |
| Apoyo | LC |
| Estimación | 2 h |
| Prioridad | P0 |
| Dependencias | T0.4 |
| Archivos | `backend/template.yaml` |

**Descripción:** `AudioBucket` con Block Public Access total, SSE-S3, sin versionado. CORS con `AllowedMethods: [POST, GET]`, `AllowedOrigins` parametrizable por entorno. Nombre del bucket incluye `AccountId` para garantizar unicidad global: `aru-audio-${AWS::AccountId}-${Environment}`.

**Criterios de aceptación:**
- Block Public Access: todos los ajustes activados.
- CORS permite POST y GET desde el origen del frontend.
- Nombre incluye Account ID.
- Intentar subir sin presigned URL → 403.

**DoD:** una presigned POST generada por la Lambda funciona desde el navegador sin errores CORS.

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

**Criterios de aceptación:**
- Sin token → 401. Con token válido → llega a la Lambda.
- Preflight OPTIONS → 200 con headers CORS correctos.
- Header `Idempotency-Key` está en `AllowHeaders`.

---

### T1.5 — Roles IAM de mínimo privilegio
| Campo | Valor |
|-------|-------|
| Requisito | NF5 |
| Responsable | SC |
| Apoyo | LC (revisión de permisos DynamoDB) |
| Estimación | 4 h |
| Prioridad | P0 |
| Dependencias | T1.2, T1.3 |
| Archivos | `backend/template.yaml` |

**Descripción:** Definir políticas IAM individuales para cada una de las 10 Lambdas según `design.md` §8.3. `MeFunction` necesita `cognito-idp:AdminAddUserToGroup`. `ResponsesFunction` necesita `s3:GetObject` en `audios/*` para `HeadObject`. `UploadUrlFunction` necesita `s3:PutObject` en `audios/*` para firmar la presigned POST. Ningún rol tiene `dynamodb:*` ni `s3:*` globales.

**Criterios de aceptación:**
- `sam validate` pasa.
- Ningún rol tiene wildcards de acción o recurso.
- Revisión cruzada: LC revisa los permisos de las Lambdas que él implementará.

**DoD:** revisión cruzada documentada en `specs/audit.md`.

---

### T1.6 — SQS para exportación asíncrona
| Campo | Valor |
|-------|-------|
| Requisito | F7 (exportación grande), design.md §4.7 |
| Responsable | SC |
| Apoyo | LC |
| Estimación | 2 h |
| Prioridad | P0 |
| Dependencias | T0.4 |
| Archivos | `backend/template.yaml` |

**Descripción:** `ExportQueue` con `VisibilityTimeout: 360 s` (> timeout de ExportFunction de 300 s), retención 24 h. `ExportDLQ` con `maxReceiveCount: 3`. Output `ExportQueueUrl`.

**Criterios de aceptación:**
- `sam validate` pasa.
- `ExportFunction` está configurada con el evento SQS correspondiente.

---

### T1.7 — AWS Budgets, CloudWatch Alarms y EventBridge
| Campo | Valor |
|-------|-------|
| Requisito | NF6, F2.5 |
| Responsable | SC |
| Estimación | 2 h |
| Prioridad | P0 |
| Dependencias | T0.4 |
| Archivos | `backend/template.yaml` o script de setup |

**Criterios de aceptación:**
- Budgets: alertas a USD 15 y USD 19 al email del equipo.
- CloudWatch: una alarm por función Lambda (tasa de errores > 5% en 5 min). Alarm separada para `ExportFunction` (duración > 240 s). `API-5XXError` como métrica independiente.
- Retención de logs: 7 días en todos los log groups.
- `BatchCleanupRule` EventBridge `rate(1 hour)` → `BatchCleanupFunction`.

---

### T1.8 — Script `load-env.sh` y script `configure-google-idp.sh`
| Campo | Valor |
|-------|-------|
| Requisito | DP-12 |
| Responsable | SC |
| Apoyo | JB |
| Estimación | 1 h |
| Prioridad | P0 |
| Dependencias | T1.1a, T1.4 |
| Archivos | `scripts/load-env.sh`, `scripts/configure-google-idp.sh`, `README.md` |

**Criterios de aceptación:**
- `load-env.sh <stack-name>` genera `frontend/.env.local` con los 4 outputs requeridos.
- Ambos scripts documentados en `README.md`.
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
| Dependencias | T0.3 |
| Archivos | `backend/src/`, `backend/jest.config.ts`, `backend/src/tsconfig.json` |

**Descripción:** Crear la estructura de carpetas del backend y los archivos `lib/`: `types.ts` (interfaces de las 7 tablas), `dynamo.ts` (Document Client), `s3.ts` (presigned POST + GET + HeadObject), `auth.ts` (`requireGroup`, `requireActiveAccount`), `validation.ts` (wrapper zod), `idempotency.ts` (PutItem condicional atómico), `verification.ts` (`evaluarVerificacion`), `errors.ts` (clases de error y `toHttpResponse`). Configurar `jest.config.ts` y `tsconfig.json`.

**Criterios de aceptación:**
- `tsc --noEmit` pasa sin errores.
- Tests unitarios de `auth.ts` y `errors.ts` pasan.
- `lib/types.ts` define interfaces para las 7 tablas con todos los campos de `design.md` §3.
- `idempotency.ts` implementa el `PutItem` condicional con `attribute_not_exists(idempotency_key)` y verifica `request_hash`.
- `s3.ts` incluye `HeadObject` helper.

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

**Descripción:** `GET /me` crea el usuario si no existe (busca por GSI `cognito_sub-index`), genera UUID, llama a `AdminAddUserToGroup("Collaborators")`, fuerza la renovación del token (instrucción al frontend via la respuesta). La respuesta incluye `estado_cuenta`. `POST /consent` es idempotente por versión. `GET /me` nunca retorna `email`, `nombre`, `cognito_sub`.

**Criterios de aceptación:**
- Primer login: usuario creado con `estado_verificacion: "nuevo"`, `estado_cuenta: "activo"`, `active_batch_id: null`.
- Dos llamadas a `POST /consent` con misma versión → 200 la segunda (no duplica).
- `GET /me` nunca expone datos personales.

**Pruebas:** test con DynamoDB local: nuevo usuario → `GET /me` → `POST /consent` → `GET /me` retorna `consentimiento_aceptado: true`.

**DoD:** tests de integración pasan; función en `template.yaml` con permisos IAM correctos.

---

### T2.3 — Lambda `upload-url` (POST /audio-upload-url)
| Campo | Valor |
|-------|-------|
| Requisito | F4.2, NF2, design.md §4.3 |
| Responsable | LC |
| Apoyo | SC (bucket S3) |
| Estimación | 3 h |
| Prioridad | P0 |
| Dependencias | T2.1, T1.3 |
| Archivos | `backend/src/functions/upload-url/` |

**Descripción:** Validar todos los parámetros: `respuesta_id` (UUID v4), `lote_id` pertenece al usuario y está activo, `palabra_id` está en la posición `indice_actual` del lote, `content_type` válido, `estado_cuenta = "activo"`. El `speaker_uuid` se extrae del token, nunca del body. Generar presigned POST con `content-length-range: [1, 10485760]` y `Content-Type` fijo. La extensión de la clave S3 se calcula del `content_type`.

**Criterios de aceptación:**
- `content_type` inválido → 400.
- Un usuario no puede generar una URL para un `respuesta_id` de otro usuario.
- TTL = 900 s.
- Las condiciones de la presigned POST incluyen `content-length-range` máx 10 MB.

**Pruebas:** test que verifica las condiciones de la presigned POST; test de rechazo por `content_type` inválido; test de acceso no autorizado.

**DoD:** tests pasan; función en `template.yaml`.

---

### T2.4 — Lambda `lexicon` (GET, POST individual, POST import, PUT estado)
| Campo | Valor |
|-------|-------|
| Requisito | F5.1–F5.4, design.md §4.4 |
| Responsable | LC |
| Estimación | 5 h |
| Prioridad | P0 |
| Dependencias | T2.1, T1.2 |
| Archivos | `backend/src/functions/lexicon/` |

**Descripción:** `GET /admin/lexicon` con paginación por GSI. `POST /admin/lexicon` individual. `POST /admin/lexicon/import`: parsear CSV o Excel, validar cada fila independientemente, importar en bloques de 25 con `BatchWriteItem`, reintentar `UnprocessedItems` máximo 3 veces. `PUT /admin/lexicon/{palabra_id}` para cambiar estado (ej. `"rechazada"`).

**Criterios de aceptación:**
- Una fila CSV inválida no bloquea las demás.
- El resumen incluye fila, campo y motivo de cada rechazo.
- `BatchWriteItem` maneja `UnprocessedItems` con reintentos.
- `GET` retorna solo elementos del estado solicitado.

**Pruebas:** CSV con 3 válidas + 1 tipo inválido + 1 texto vacío → 3 importadas, 2 errores con detalle.

**DoD:** tests pasan; función en `template.yaml` con timeout = 30 s.

---

### T2.5 — Lambda `users` (GET /admin/users, PUT /admin/users/:id)
| Campo | Valor |
|-------|-------|
| Requisito | F1.7, F10.3–F10.5 |
| Responsable | LC |
| Estimación | 3 h |
| Prioridad | P0 |
| Dependencias | T2.1, T1.2 |
| Archivos | `backend/src/functions/users/` |

**Descripción:** `GET /admin/users` usa GSI `estado_verificacion-index` si se filtra, Scan con paginación si no. Respuesta **nunca** incluye `email`, `nombre`, `cognito_sub`. `PUT` acepta `{ "estado_verificacion": "nuevo" | "verificado" }` o `{ "estado_cuenta": "activo" | "suspendido" }` — independientes. Suspender conserva `estado_verificacion`. Revertir verificación resetea `primeras_revisiones_completadas` y `primeras_aprobadas` a 0.

**Criterios de aceptación:**
- Reviewer → 403 en ambas rutas.
- Respuesta de `GET` no contiene datos personales.
- `PUT` con `estado_cuenta: "suspendido"` desactiva el colaborador.
- Revertir verificación resetea los contadores de las primeras 20.

**Pruebas:** test 403 para Reviewer; test de ausencia de datos personales.

**DoD:** tests pasan.

---

## Fase 3 — Flujo del colaborador (LC + JB)

### T3.1 — Lambda `batches` (POST /batches, GET /batches/current)
| Campo | Valor |
|-------|-------|
| Requisito | F2.1–F2.8 |
| Responsable | LC |
| Apoyo | SC (límites DynamoDB) |
| Estimación | 10 h |
| Prioridad | P0 — ruta crítica |
| Dependencias | T2.1, T1.2 |
| Archivos | `backend/src/functions/batches/` |

**Descripción:** Implementar la estrategia de creación de lotes con bloqueo atómico por usuario (`active_batch_id`) y dos fases según `design.md` §4.2. Para lotes ≤ 49: una `TransactWriteItems` (máx 100 acciones: 1 Lotes + 1 Usuarios + N Asignaciones + N Lexico = 2+2N ≤ 100 para N≤49). Para lotes > 49: estado `"provisionando"` → bloques de 49 → `"activo"`. Lotes parciales cuando hay menos elementos que los solicitados. Selección MVP: menor cobertura (`aprobadas_texto + aprobadas_audio`) con desempate aleatorio.

**Criterios de aceptación:**
- Dos peticiones simultáneas del mismo usuario → solo un lote creado (bloqueo por `active_batch_id`).
- Banco con 15 elementos, lote solicitado de 20 → lote parcial con `total: 15`, `partial: true`.
- Banco con 0 elementos → 400 `sin_elementos_disponibles`.
- Lote de 500 funciona sin superar límites de DynamoDB.
- Si fase 2 de lote > 49 falla a mitad → estado `"fallido"`, `active_batch_id` limpiado.

**Pruebas:** test de concurrencia (dos peticiones paralelas del mismo usuario); test de lote parcial; test de lote > 49 con fallo simulado.

**DoD:** todos los criterios verificados con tests.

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

**Descripción:** Consulta GSI `estado-ultima_actividad-index` con `estado IN ["activo", "provisionando", "fallido"]`. Filtra por `ultima_actividad < (ahora - 72h)` para activos/provisionando. Para fallidos, cleanup sin restricción de tiempo. Por cada lote: actualizar estado, liberar solo las asignaciones en estado `"asignada"` (condición en `UpdateItem`), decrementar `reservas_activas` con condición `>= 1`, limpiar `active_batch_id` en Usuarios con condición `active_batch_id = lote_id`. Procesar en bloques de 25.

**Criterios de aceptación:**
- Lote activo con 73 h de inactividad → estado `"vencido"`.
- Solo las asignaciones en estado `"asignada"` se liberan (no las ya respondidas/saltadas).
- `reservas_activas` no llega a valores negativos.
- Ejecutar la Lambda dos veces sobre el mismo lote → segunda vez no produce cambios incorrectos (idempotente).
- Lotes `"fallido"` → `"fallido_compensado"`.

**Pruebas:** test con lote de 72:30 h (no limpia) y lote de 73 h (limpia); test de idempotencia.

**DoD:** tests pasan; invocable manualmente con `sam local invoke`.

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

**Descripción:** Implementar el flujo completo de guardado según `design.md` §4.3. Pasos críticos: idempotencia atómica (PutItem condicional en Idempotency + verificación de `request_hash`), `HeadObject` para validar audio (DP-7 resuelto), desnormalización de campos, liberación de reserva individual en la misma transacción (Asignaciones + Lexico_Base), aprobación automática para verificados (DP-8 pendiente de confirmación, pero el código debe estar estructurado para activarlo con una variable de entorno).

**Criterios de aceptación:**
- Dos peticiones simultáneas con mismo `Idempotency-Key` → solo una crea la respuesta.
- Misma clave con body diferente → 409.
- `HeadObject` falla (audio no existe) → 400.
- Audio con clave que no comienza por `audios/{speaker_uuid}/` → 400.
- Colaborador suspendido → 403.
- `saltada = true` con `audio_key` presente → 400.
- La reserva del elemento se libera en la misma operación que guarda la tarjeta.
- Al completar el lote, `active_batch_id` se limpia en Usuarios.

**Pruebas:** test de idempotencia simultánea; test de `HeadObject` fallido; test de completación de lote.

**DoD:** todos los criterios verificados con tests.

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

**Descripción:** Configurar `@aws-amplify/auth` v6 con las variables de entorno del stack SAM. Implementar `LoginPage` (pantalla 01), `ConsentPage` (pantalla 02), `PrivacyPage` (pantalla 06). Implementar `ProtectedRoute`. Implementar `api.ts` con token JWT y retry ante 5xx. Implementar `useAuth.ts`. Al volver del login, forzar renovación del token para incluir el grupo (`bypassCache: true`).

**Criterios de aceptación:**
- Flujo login → consentimiento → selección de lote funciona end-to-end desde el navegador.
- Sin consentimiento, `/batch` redirige a `/consent`.
- Collaborator en `/admin/*` → 403 en pantalla.
- `signOut()` invalida la sesión local y redirige al Hosted UI.

**Pruebas:** test unitario de `ProtectedRoute` con grupo incorrecto; test de `api.ts` con retry simulado.

**DoD:** flujo probado en Chrome para Android y Safari para iOS.

---

### T3.5 — Frontend: pantallas 03–05 y lógica de lote
| Campo | Valor |
|-------|-------|
| Requisito | F2.1–F2.3, F3.1–F3.7, F4.1–F4.7 |
| Responsable | JB |
| Apoyo | LC (contratos de lotes y respuestas) |
| Estimación | 10 h |
| Prioridad | P0 — ruta crítica |
| Dependencias | T3.4, T3.1, T3.3 |
| Archivos | `frontend/src/features/batch/`, `frontend/src/features/card/`, `frontend/src/services/idempotency.ts`, `frontend/src/utils/aymara.ts` |

**Descripción:** `BatchSelectPage` (03) con lotes parciales (mostrar advertencia si `partial: true`). `CardPage` (04) con `CharacterPicker`, `VariantsSection`, `CommentField`, botón Saltar. `BatchEndPage` (05). `idempotency.ts` usando `localStorage` para claves, `respuesta_id` y borradores de texto.

**Criterios de aceptación:**
- Si hay lote parcial, el frontend informa cuántos elementos se asignaron.
- «Guardar y siguiente» deshabilitado sin traducción o audio.
- Si `POST /responses` falla, se reutiliza el mismo `Idempotency-Key` y el `respuesta_id`.
- Al cerrar el navegador en la tarjeta 7 de 20 y volver, se muestra la tarjeta 7 con el borrador guardado.
- `CharacterPicker` inserta en la posición del cursor.
- `sessionStorage` → `localStorage` para persistencia de claves.

**DoD:** prueba manual end-to-end en móvil (Android Chrome + iOS Safari).

---

### T3.6 — Frontend: `AudioRecorder` y subida a S3 con presigned POST
| Campo | Valor |
|-------|-------|
| Requisito | F3.3, F4.2, NF2 |
| Responsable | JB |
| Apoyo | LC (contrato de POST /audio-upload-url) |
| Estimación | 7 h |
| Prioridad | P0 — ruta crítica |
| Dependencias | T3.4, T2.3 |
| Archivos | `frontend/src/features/recorder/`, `frontend/src/services/s3.ts` |

**Descripción:** `AudioRecorder` detecta codec disponible. Estados: `idle → recording → stopped → playing`. Alerta a 25 s, detención automática a 30 s. Mide duración por diferencia de tiempo. Emite `onRecordingReady({ blob, durationSeg, contentType })`. `s3.ts` construye `FormData` con los `fields` de la presigned POST y sube directamente a S3.

**Criterios de aceptación:**
- En Chrome: audio WebM/Opus. En Safari: audio MP4/AAC.
- Archivo > 10 MB: S3 retorna 400; el frontend muestra error claro.
- Si la subida falla, el Blob se conserva en memoria para reintentar.
- El audio no se envía hasta que el colaborador pulsa «Guardar y siguiente».

**Pruebas:** test que verifica el `FormData` con los `fields` correctos; test de los estados de la máquina de estados.

**DoD:** grabación probada en dispositivo real Android e iOS.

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

**Criterios de aceptación:**
- Botones ≥ 48 px de alto en móvil.
- Pantallas correctas a 360 px de ancho.
- Controles de audio con `aria-label` descriptivos.
- Contraste nivel AA verificado con axe o Chrome DevTools.

**DoD:** reporte de axe sin errores críticos; prueba visual documentada.

---

## Fase 4 — Auditoría y revisiones (LC + JB)

### T4.1 — Lambda `reviews` (GET /review/next, POST /reviews/{id}/reserve, POST /reviews, GET /reviews)
| Campo | Valor |
|-------|-------|
| Requisito | F6.1–F6.9, F8, F10.1–F10.4 |
| Responsable | LC |
| Estimación | 10 h |
| Prioridad | P0 |
| Dependencias | T2.1, T3.3 |
| Archivos | `backend/src/functions/reviews/`, `backend/src/lib/verification.ts` |

**Descripción:** `GET /review/next` con `UpdateItem` condicional que incluye `estado_revision = "pendiente"` en la condición (evita reservar una muestra ya revisada). Reintentos hasta 3 veces. `POST /reviews/{id}/reserve` para re-revisión. `POST /reviews` con actualización de contadores según transición de estado (sección 4.5 del diseño). `evaluarVerificacion` usando `primeras_revisiones_completadas` y `primeras_aprobadas`. `GET /reviews` con paginación y filtros.

**Criterios de aceptación:**
- Dos revisores en paralelo reciben muestras diferentes.
- `POST /reviews` rechazado sin motivo ni comentario → 400.
- Transición aprobada → rechazada decrementa los contadores de aprobadas.
- Transición rechazada → aprobada incrementa los contadores.
- Después de 20 revisiones con ≥ 18 aprobadas: `estado_verificacion = "verificado"`.
- Revisor B no puede aprobar/rechazar una muestra reservada por revisor A.
- `POST /reviews/{id}/reserve` funciona para muestras ya aprobadas o rechazadas.

**Pruebas:** test de concurrencia de revisores; test de cada transición de contadores; test de evaluación de verificación.

**DoD:** todos los criterios verificados con tests.

---

### T4.2 — Frontend: pantalla de auditoría (pantalla 08)
| Campo | Valor |
|-------|-------|
| Requisito | F6.1–F6.9 |
| Responsable | JB |
| Apoyo | LC (contratos reviews) |
| Estimación | 6 h |
| Prioridad | P0 |
| Dependencias | T3.4, T4.1 |
| Archivos | `frontend/src/features/admin/audit/` |

**Criterios de aceptación:**
- Botón Rechazar deshabilitado sin motivo y comentario.
- Espacio reproduce el audio.
- Speaker_UUID visible, pero no nombre ni email.
- «Sin muestras pendientes» cuando recibe 204.
- Botones ≥ 48 px en móvil.

**DoD:** probado en Chrome escritorio y Android.

---

### T4.3 — Frontend: pantalla de historial de revisiones (pantalla 12)
| Campo | Valor |
|-------|-------|
| Requisito | F8.1–F8.4 |
| Responsable | JB |
| Apoyo | LC (contrato GET /reviews) |
| Estimación | 5 h |
| Prioridad | P1 |
| Dependencias | T3.4, T4.1 |
| Archivos | `frontend/src/features/admin/history/` |

**Criterios de aceptación:**
- Filtrar por revisor y decisión retorna filas correctas.
- Línea de tiempo muestra decisiones en orden cronológico.
- Exportar CSV del historial filtrado funciona.

**DoD:** prueba manual con datos reales.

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

**Criterios de aceptación:**
- Resumen de importación muestra motivo por fila rechazada.
- Tabla diferencia visualmente estados pendiente, asignada, completada, rechazada.
- Paginación con `next_token` funciona.

---

### T5.2 — Frontend: gestión de colaboradores (pantalla 10)
| Campo | Valor |
|-------|-------|
| Requisito | F10.3–F10.5 |
| Responsable | JB |
| Apoyo | LC |
| Estimación | 3 h |
| Prioridad | P0 |
| Dependencias | T3.4, T2.5 |
| Archivos | `frontend/src/features/admin/users/` |

**Criterios de aceptación:**
- Ninguna fila muestra nombre, email o cognito_sub.
- Dos acciones separadas: cambiar verificación / cambiar estado de cuenta.
- Suspender no modifica estado de verificación (visible en la UI).

---

## Fase 6 — Dashboard y exportación (LC + JB)

### T6.1 — Lambda `metrics` (GET /admin/metrics)
| Campo | Valor |
|-------|-------|
| Requisito | F11.1–F11.3 |
| Responsable | LC |
| Estimación | 4 h |
| Prioridad | P1 |
| Dependencias | T2.1, T3.3 |
| Archivos | `backend/src/functions/metrics/` |

**Descripción:** `Query` en GSI `estado_revision-timestamp-index` de Respuestas. Paginar todos los resultados para agregar. Los desgloses por variante, categoría y tipo no requieren join (campos desnormalizados). Colaboradores activos hoy: extraer `speaker_uuid` distintos con `timestamp >= inicio_de_hoy`. No hace Scan en ninguna tabla.

**Criterios de aceptación:**
- Totales coinciden con un conteo directo en DynamoDB.
- La función no hace Scan completo de ninguna tabla.

**Pruebas:** test con datos conocidos en DynamoDB local.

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

**Descripción:** `POST /admin/export` crea job, escribe estado en S3, envía a SQS → retorna 202. `GET /admin/export/{job_id}` lee el archivo de estado de S3. El evento SQS dispara el procesamiento: paginar `Respuestas` por GSI, escribir a S3 con multipart upload, actualizar estado, retornar presigned GET URL de 1 hora al completar. Nunca carga todo el dataset en memoria. TTL 300 s.

**Criterios de aceptación:**
- Archivo exportado no contiene `email`, `nombre`, `cognito_sub`.
- `solo_aprobadas = true` retorna solo registros aprobados.
- En tres filas aleatorias, texto_es, traduccion_aymara y audio_key coinciden con DynamoDB.
- Para 100.000 registros, la Lambda no falla por timeout ni por memoria.
- Si el procesamiento falla, el mensaje va a la DLQ.

**Pruebas:** test de ausencia de datos personales; test de consistencia de datos.

---

### T6.3 — Frontend: dashboard (07) y exportación asíncrona (11)
| Campo | Valor |
|-------|-------|
| Requisito | F11, F7 |
| Responsable | JB |
| Apoyo | LC |
| Estimación | 6 h |
| Prioridad | P1 |
| Dependencias | T3.4, T6.1, T6.2 |
| Archivos | `frontend/src/features/admin/dashboard/`, `frontend/src/features/admin/export/` |

**Descripción:** `DashboardPage`: progreso global, métricas, desgloses. `ExportPage`: selector CSV/JSONL, checkbox «Solo aprobadas», botón Exportar que llama a `POST /admin/export` y recibe `job_id`. `useExportJob` hace polling a `GET /admin/export/{job_id}` cada 5 s hasta completar.

**Criterios de aceptación:**
- El spinner muestra el progreso mientras se genera el archivo.
- El botón Descargar aparece cuando `estado = "completado"`.
- Si `estado = "error"`, muestra un mensaje descriptivo.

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

**Criterios de aceptación:**
- Ningún rol IAM tiene wildcards.
- `git log --all -S "AKIA"` → 0 resultados.
- Bucket S3: `aws s3api get-public-access-block` confirma todos los ajustes activados.
- Una exportación de muestra no contiene campos personales.
- Checklist de seguridad firmado en `specs/audit.md`.

---

### T7.2 — Pipeline CI/CD
| Campo | Valor |
|-------|-------|
| Requisito | NF9 |
| Responsable | SC |
| Estimación | 3 h |
| Prioridad | P1 |
| Dependencias | T0.3 |
| Archivos | `.github/workflows/` o equivalente |

**Descripción:** Pipeline que ejecuta automáticamente `sam validate`, `npm test` (backend), `tsc --noEmit` (frontend), `npm run build` (frontend) en cada push a `main`. El despliegue sigue siendo manual.

**Criterios de aceptación:**
- Pipeline pasa en verde sobre el estado actual.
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
| Dependencias | todas las tareas de Fases 0–6 |
| Archivos | `README.md` |

**Smoke test:**
1. Un colaborador completa un lote de 5 tarjetas desde un celular real.
2. Un revisor aprueba y rechaza muestras.
3. Un administrador importa 3 frases, consulta el dashboard, lanza una exportación y descarga el archivo.
4. Verificar que el archivo exportado no contiene datos personales.
5. Verificar que el gasto en Budgets está por debajo de USD 15.

**DoD:** smoke test documentado con capturas en `README.md`; stack desplegado en us-east-2.

---

### T7.4 — Documentación final
| Campo | Valor |
|-------|-------|
| Responsable | SC |
| Apoyo | LC, JB |
| Estimación | 2 h |
| Prioridad | P0 |
| Dependencias | T7.3 |

**Criterios de aceptación:**
- `README.md` incluye: configuración local, primer despliegue, scripts post-deploy, smoke test, cómo interpretar alarmas de CloudWatch.
- Un miembro nuevo puede clonar el repo y llegar a un frontend funcional siguiendo solo el README.

---

## Resumen de esfuerzo

### Sebastián Chacón (SC)

| Tarea | Horas |
|-------|-------|
| T0.1 Versiones y estructura | 3 |
| T0.2 `.env.example` y README | 1 |
| T0.3 Validar Node.js 26.x | 2 |
| T0.4 `samconfig.toml` | 1 |
| T1.1a Cognito + Hosted UI | 4 |
| T1.1b Script Google IdP | 2 |
| T1.2 7 tablas DynamoDB | 4 |
| T1.3 Bucket S3 | 2 |
| T1.4 HTTP API Gateway | 2 |
| T1.5 Roles IAM | 4 |
| T1.6 SQS exportación | 2 |
| T1.7 Budgets + Alarms + EventBridge | 2 |
| T1.8 Scripts load-env | 1 |
| T7.1 Revisión de seguridad | 4 |
| T7.2 Pipeline CI/CD | 3 |
| T7.3 Despliegue + smoke test | 3 |
| T7.4 README final | 2 |
| **Total SC** | **42** |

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
| T4.3 Pantalla historial (12) | 5 |
| T5.1 Banco de frases (09) | 5 |
| T5.2 Gestión colaboradores (10) | 3 |
| T6.3 Dashboard (07) + exportación async (11) | 6 |
| **Total JB** | **51** |

**Total del proyecto: ~158 horas efectivas.**

---

## Dependencias críticas entre integrantes

| Punto de integración | Proveedor | Consumidor | Fase |
|----------------------|-----------|------------|------|
| Outputs SAM: `UserPoolId`, `ApiBaseUrl` | SC | JB | 1 |
| Variables de entorno frontend | SC | JB | 1 |
| Contrato `POST /audio-upload-url` (presigned POST + validaciones) | LC | JB | 2 |
| Contratos `POST /batches`, `GET /batches/current` (incluye `partial`) | LC | JB | 3 |
| Contrato `POST /responses` (incluye `respuesta_id` del cliente) | LC | JB | 3 |
| Contratos reviews (incluyendo re-revisión y `/reserve`) | LC | JB | 4 |
| Contrato `POST /admin/export` y `GET /admin/export/{job_id}` | LC | JB | 6 |
| Revisión IAM de las Lambdas | SC | LC | 1 |
| Nombre del bucket S3 (variable de entorno) | SC | LC | 1 |

**Regla de integración:** cuando LC cambia el contrato de respuesta de una Lambda, notifica a JB **antes de hacer merge** a `main`. Cambios de outputs SAM que afectan variables de entorno del frontend los comunica SC.

---

## Matriz de trazabilidad de requisitos → tareas

| Requisito | Tarea(s) |
|-----------|----------|
| F1.1–F1.8 | T1.1a, T1.1b, T2.2, T3.4 |
| F2.1–F2.8 (incluyendo lote parcial y bloqueo atómico) | T3.1, T3.2 |
| F3.1–F3.7 | T3.5, T3.6 |
| F4.0–F4.7 (incluyendo `respuesta_id` del cliente y localStorage) | T3.3, T3.5, T3.6 |
| F5.1–F5.4 | T2.4, T5.1 |
| F6.1–F6.9 (incluyendo re-revisión) | T4.1, T4.2 |
| F7.1–F7.5 (exportación asíncrona) | T6.2, T6.3 |
| F8.1–F8.4 | T4.1, T4.3 |
| F9 (P1, selección ponderada) | T3.1 (selección base P0); F9 completo es tarea futura P1 |
| F10.1–F10.5 (incluyendo estado_cuenta separado) | T4.1, T2.5, T5.2 |
| F11.1–F11.3 | T6.1, T6.3 |
| NF1 Mobile-first | T3.7, T4.2 |
| NF2 Audio + presigned POST + 10 MB | T2.3, T3.6 |
| NF3 Conectividad/retry | T3.4 (`api.ts`), T3.5, T3.6 |
| NF4 Rendimiento | T7.3 (smoke test) |
| NF5 Seguridad (incluyendo URLs TTL) | T1.3–T1.5, T7.1 |
| NF6 Costos/alertas | T1.7, T7.3 |
| NF7 UTF-8 NFC | T3.5 (`aymara.ts`) |
| NF8 Accesibilidad | T3.7 |
| NF9 Infraestructura SAM + CI/CD | T0.3–T0.4, T1.1–T1.8, T7.2–T7.3 |
| PV1–PV7 Privacidad | T2.2, T3.4, T6.2, T7.1 |
| DP-1 Node.js 26.x | T0.3 |
| DP-7 HeadObject | T3.3 (resuelto documentalmente, implementado aquí) |
