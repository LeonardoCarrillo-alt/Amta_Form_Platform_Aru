# Aru — Tareas

**Versión:** 1.0  
**Equipo:**
- **SC** — Sebastián Chacón: arquitectura AWS, infraestructura, IAM, Cognito, S3, despliegue, monitoreo y costos.
- **LC** — Leonardo Carrillo: backend, Lambda, API, DynamoDB, lógica de negocio, asignación de lotes, persistencia y exportación.
- **JB** — Joaquin Bermejo: frontend, UX, componentes, grabación de audio, panel administrativo e integración visual.

**Formato de cada tarea:**
- `ID` — descripción
- Responsable principal + colaboradores
- Dependencias
- Estimación de esfuerzo (horas)
- Criterio de finalización (DoD)

---

## Entrega 1 — Infraestructura base y tarjeta mínima

**Objetivo:** repositorio configurado, infraestructura base desplegada, flujo mínimo de traducción funcionando end-to-end en local y en AWS (autenticación excluida en esta entrega).

**Fecha límite:** semana 1

---

### INFRA

#### T1.1 — Resolver contradicción de runtime y unificar configuración base del repositorio
**Responsable:** SC  
**Colaboradores:** LC, JB  
**Dependencias:** ninguna  
**Esfuerzo:** 2 h  
**DoD:**
- `template.yaml` usa Node.js 22.x de forma explícita.
- `.env.example` documenta todas las variables de entorno necesarias para frontend y backend.
- `README.md` actualizado con instrucciones de configuración local.
- El equipo confirmó el runtime en una reunión o mensaje escrito.

#### T1.2 — Crear User Pool de Cognito con Google OAuth y los tres grupos
**Responsable:** SC  
**Colaboradores:** —  
**Dependencias:** T1.1  
**Esfuerzo:** 4 h  
**DoD:**
- `template.yaml` define `AruUserPool`, `AruUserPoolClient`, `AdminsGroup`, `ReviewersGroup`, `CollaboratorsGroup`.
- Google está configurado como IdP externo (client_id y secret en Parameter Store, no en el repo).
- `sam deploy` crea los recursos sin errores en us-east-2.
- Se puede iniciar sesión con una cuenta de Google real y el token JWT incluye el claim `cognito:groups`.

#### T1.3 — Crear tablas DynamoDB y bucket S3 en SAM
**Responsable:** SC  
**Colaboradores:** LC (revisión del modelo)  
**Dependencias:** T1.1  
**Esfuerzo:** 3 h  
**DoD:**
- `template.yaml` define las cinco tablas (`Lexico_Base`, `Usuarios`, `Lotes`, `Respuestas`, `Revisiones`) con sus GSI según el modelo de datos de `design.md`.
- `template.yaml` define `AudioBucket` con `BlockPublicAccess`, SSE-S3 y CORS configurado para el origen del frontend.
- Todas las tablas en modo PAY_PER_REQUEST.
- `sam deploy` crea todos los recursos sin errores.

#### T1.4 — Configurar HTTP API Gateway con autorizador JWT de Cognito y CORS
**Responsable:** SC  
**Colaboradores:** LC  
**Dependencias:** T1.2  
**Esfuerzo:** 2 h  
**DoD:**
- `AruHttpApi` en `template.yaml` con autorizador JWT apuntando al User Pool de T1.2.
- CORS configurado: `AllowOrigins` con la URL del frontend, `AllowHeaders: Authorization, Content-Type`, `AllowMethods: GET, POST, PUT, DELETE`.
- Una petición sin token recibe 401. Una petición con token válido llega a la Lambda.

#### T1.5 — Configurar roles IAM mínimos por función Lambda
**Responsable:** SC  
**Colaboradores:** LC  
**Dependencias:** T1.3, T1.4  
**Esfuerzo:** 3 h  
**DoD:**
- Cada Lambda definida en esta entrega tiene su propio rol con permisos explícitos (no `*`).
- Los permisos siguen la tabla de IAM en `design.md` sección 8.3.
- Ningún rol tiene `dynamodb:*` ni `s3:*`.
- Revisión cruzada completada (LC revisa los permisos de LC, SC revisa los de SC).

#### T1.6 — Configurar AWS Budgets y CloudWatch Alarms
**Responsable:** SC  
**Colaboradores:** —  
**Dependencias:** T1.1  
**Esfuerzo:** 1 h  
**DoD:**
- Alerta en AWS Budgets a USD 15 (temprana) y USD 19 (crítica) enviada al email del equipo.
- CloudWatch Alarm si tasa de errores 5xx de cualquier Lambda supera 5 % en 5 minutos.
- Retención de logs de Lambda configurada en 7 días.

---

### BACKEND

#### T1.7 — Crear estructura de carpetas del backend y `lib/` compartido
**Responsable:** LC  
**Colaboradores:** —  
**Dependencias:** T1.1  
**Esfuerzo:** 2 h  
**DoD:**
- Carpetas `src/functions/` y `src/lib/` creadas con la estructura de `design.md` sección 7.1.
- `lib/dynamo.ts`: cliente DynamoDB Document Client configurado con la región y nombres de tabla desde variables de entorno.
- `lib/errors.ts`: clases `ApiError`, `ValidationError`, `NotFoundError` con handler que convierte a respuesta HTTP estándar.
- `lib/auth.ts`: función `requireGroup(event, groups[])` que extrae `cognito:groups` del token y retorna 403 si no coincide.
- `lib/validation.ts`: wrapper de zod con mensajes de error estándar.
- Tests unitarios para `auth.ts` y `errors.ts`.

#### T1.8 — Lambda `me` (GET /me, POST /consent, PUT /me/profile)
**Responsable:** LC  
**Colaboradores:** —  
**Dependencias:** T1.3, T1.7  
**Esfuerzo:** 4 h  
**DoD:**
- `GET /me`: busca el usuario por `cognito_sub` usando el GSI de Usuarios. Si no existe, crea el registro con UUID nuevo, grupo desde `cognito:groups`, `estado_verificacion: "nuevo"`. Retorna el objeto de `/me` del contrato.
- `POST /consent`: guarda `consentimiento_version` y `consentimiento_fecha` en Usuarios. Idempotente para la misma versión.
- `PUT /me/profile`: actualiza `variante_dialectal` y `forma_aprendizaje`.
- Validación con zod. Tests de integración con DynamoDB local (sam local).

#### T1.9 — Lambda `batches` (POST /batches, GET /batches/current)
**Responsable:** LC  
**Colaboradores:** —  
**Dependencias:** T1.3, T1.7  
**Esfuerzo:** 6 h  
**DoD:**
- `POST /batches`: selecciona N elementos de `Lexico_Base` que el usuario no ha respondido, usa escritura condicional (`ConditionExpression`) para incrementar `reservas_activas` atómicamente. Retorna 409 si ya hay lote activo. Retorna 400 si no hay suficientes elementos disponibles.
- `GET /batches/current`: retorna el lote activo con la tarjeta en `indice_actual`. Retorna 404 si no hay lote.
- Tests: caso de concurrencia simulada (dos peticiones simultáneas al último cupo → solo una crea el lote).

#### T1.10 — Lambda `upload-url` (POST /audio-upload-url)
**Responsable:** LC  
**Colaboradores:** SC (permisos S3)  
**Dependencias:** T1.3, T1.5, T1.7  
**Esfuerzo:** 2 h  
**DoD:**
- Genera presigned PUT URL con TTL = 900 s.
- El `audio_key` sigue el patrón `audios/{speaker_uuid}/{respuesta_id}.{ext}`.
- Solo acepta `content_type` en la lista: `audio/webm`, `audio/mp4`.
- Tests: URL generada contiene el `audio_key` esperado y el TTL correcto.

#### T1.11 — Lambda `responses` (POST /responses)
**Responsable:** LC  
**Colaboradores:** —  
**Dependencias:** T1.3, T1.7  
**Esfuerzo:** 5 h  
**DoD:**
- Verifica idempotencia: busca en Respuestas por `Idempotency-Key`; si existe, retorna 409 con la respuesta original.
- Valida: si `saltada = false`, `traduccion_aymara` y `audio_key` son obligatorios.
- Guarda la Respuesta en DynamoDB con `estado_revision: "pendiente"`.
- Incrementa `indice_actual` en el Lote.
- Actualiza `veces_texto` / `veces_audio` en `Lexico_Base` (escritura condicional).
- Actualiza `ultima_actividad` en el Lote.
- Tests: idempotencia, validación, actualización de contadores.

---

### FRONTEND

#### T1.12 — Crear estructura de carpetas del frontend y tokens de diseño
**Responsable:** JB  
**Colaboradores:** —  
**Dependencias:** T1.1  
**Esfuerzo:** 2 h  
**DoD:**
- Estructura de carpetas según `design.md` sección 6.1.
- `styles/tokens.css` con variables CSS de la paleta definida en el PRD.
- Tipografía Inter cargada (Google Fonts o autohosteada).
- Componentes base vacíos: `Button`, `Input`, `Spinner`, `AppShell`.

#### T1.13 — Integrar Amplify Auth y flujo de login con Google
**Responsable:** JB  
**Colaboradores:** SC (outputs de Cognito)  
**Dependencias:** T1.2, T1.12  
**Esfuerzo:** 4 h  
**DoD:**
- `@aws-amplify/auth` v6 configurado con `UserPoolId` y `UserPoolClientId` desde variables de entorno.
- `LoginPage` (pantalla 01) con botón «Iniciar sesión con Google» que redirige al Hosted UI.
- `useAuth.ts` expone `user`, `grupo`, `isLoading`, `signOut`.
- `ProtectedRoute` redirige a `/login` si no hay sesión activa.
- En un navegador real, el flujo completo de login funciona.

#### T1.14 — Pantalla de consentimiento (pantallas 02/06)
**Responsable:** JB  
**Colaboradores:** —  
**Dependencias:** T1.8, T1.13  
**Esfuerzo:** 3 h  
**DoD:**
- `ConsentPage` muestra el texto del consentimiento y un checkbox «He leído y acepto».
- El botón «Continuar» está deshabilitado hasta aceptar el checkbox.
- Al aceptar llama a `POST /consent` y redirige a `/batch`.
- Si el consentimiento ya existe en `/me`, omite la pantalla.
- Pantalla de privacidad (pantalla 06) con el procedimiento de retiro de aportes.

#### T1.15 — `api.ts`: cliente HTTP con retry y manejo de errores
**Responsable:** JB  
**Colaboradores:** LC (contratos de API)  
**Dependencias:** T1.13  
**Esfuerzo:** 3 h  
**DoD:**
- `baseURL` desde `VITE_API_BASE_URL`.
- Adjunta token JWT en cada petición.
- Retry automático ante 5xx: máximo 3 intentos, backoff exponencial (1 s, 2 s, 4 s).
- Lanza `ApiError { status, message }` para errores del servidor.
- Tests unitarios con fetch mockeado.

#### T1.16 — Pantalla de selección de lote (pantalla 03) y tarjeta de traducción (pantalla 04)
**Responsable:** JB  
**Colaboradores:** LC (GET /batches/current, POST /batches)  
**Dependencias:** T1.9, T1.11, T1.13, T1.15  
**Esfuerzo:** 8 h  
**DoD:**
- `BatchSelectPage`: muestra opciones 10/20/50/100/500. Si hay lote activo, ofrece «Continuar» o «Nuevo lote».
- `CardPage`: muestra progreso, categoría, tipo, texto en español.
- `CharacterPicker`: inserta ä, ï, ü, apóstrofo en la posición del cursor del textarea.
- `VariantsSection`: sección plegable para agregar variantes (texto + región + audio opcionales).
- `CommentField`: campo de comentario opcional.
- Botón «No conozco esta frase / Saltar» registra el salto.
- Validación: «Guardar y siguiente» deshabilitado si falta traducción o audio.
- El estado del formulario persiste en memoria entre reintentos de red.

#### T1.17 — `AudioRecorder` y subida a S3
**Responsable:** JB  
**Colaboradores:** LC (POST /audio-upload-url)  
**Dependencias:** T1.10, T1.15  
**Esfuerzo:** 6 h  
**DoD:**
- Estados: `idle → recording → stopped → playing`.
- Acepta `audio/webm` (Chrome/Android) y `audio/mp4` (Safari/iOS) según el codec disponible.
- Alerta visual a los 25 s y detención automática a los 30 s.
- Botón de escuchar reproduce el audio antes de enviar.
- Al pulsar «Guardar y siguiente»: llama a `POST /audio-upload-url`, sube el Blob directamente a S3, obtiene el `audio_key`.
- Si la subida falla, conserva el Blob y muestra «Reintentar».
- `idempotency.ts`: genera y persiste en `sessionStorage` una clave por `(lote_id, indice)` para evitar duplicados.

---

## Entrega 2 — Autenticación completa, reanudación y tarjeta completa

**Objetivo:** flujo del colaborador completo end-to-end: login, consentimiento, lote, tarjeta con audio y variantes, guardado incremental con reanudación exacta.

**Fecha límite:** semana 2

---

### INFRA

#### T2.1 — Desplegar el stack completo de Entrega 1 en AWS y configurar Amplify Hosting
**Responsable:** SC  
**Colaboradores:** JB (variables de entorno del frontend)  
**Dependencias:** T1.2, T1.3, T1.4, T1.5, T1.6  
**Esfuerzo:** 3 h  
**DoD:**
- `sam deploy` exitoso en us-east-2 con el stack `aru-prod`.
- Amplify Hosting sirve la SPA desde la URL pública con HTTPS.
- El frontend lee `ApiBaseUrl`, `UserPoolId`, `UserPoolClientId` desde variables de entorno de Amplify (no hardcodeados).
- El flujo login → consentimiento → selección de lote → tarjeta funciona en la URL pública desde un celular Android y un iPhone.

#### T2.2 — Script de utilidad: cargar outputs SAM a `.env.local`
**Responsable:** SC  
**Colaboradores:** JB  
**Dependencias:** T2.1  
**Esfuerzo:** 1 h  
**DoD:**
- Script en `scripts/load-env.sh` que ejecuta `aws cloudformation describe-stacks` y escribe `.env.local` con los outputs del stack.
- Documentado en `README.md`.

---

### BACKEND

#### T2.3 — Lambda `batch-cleanup` (liberar reservas vencidas)
**Responsable:** LC  
**Colaboradores:** SC (CloudWatch Events rule)  
**Dependencias:** T1.3, T1.7  
**Esfuerzo:** 3 h  
**DoD:**
- La Lambda busca Lotes con `estado = "activo"` y `ultima_actividad < (ahora - 72h)`.
- Por cada lote vencido: cambia estado a `"vencido"` y decrementa `reservas_activas` en cada `palabra_id` del lote.
- `template.yaml` define `BatchCleanupRule` con cron `rate(1 hour)` apuntando a esta Lambda.
- Test: lote con `ultima_actividad` de hace 73 horas queda como `"vencido"` y los contadores decrementan.

#### T2.4 — Verificar reanudación exacta de lote en `/me` y `GET /batches/current`
**Responsable:** LC  
**Colaboradores:** —  
**Dependencias:** T1.8, T1.9, T1.11  
**Esfuerzo:** 2 h  
**DoD:**
- `GET /me` incluye `lote_activo.indice_actual` correcto.
- `GET /batches/current` retorna la tarjeta en el `indice_actual` del lote.
- Test de integración: guardar 5 tarjetas, llamar a `GET /batches/current`, verificar que retorna la tarjeta 6.

---

### FRONTEND

#### T2.5 — Pantalla de fin de lote (pantalla 05)
**Responsable:** JB  
**Colaboradores:** —  
**Dependencias:** T1.16  
**Esfuerzo:** 2 h  
**DoD:**
- `BatchEndPage` muestra total de tarjetas aportadas en el lote.
- Botones: «Pedir otro lote» (llama `POST /batches`) y «Salir» (cierra sesión o va al inicio).
- Animación o mensaje de agradecimiento acorde a la identidad visual.

#### T2.6 — Reanudación de lote al volver a entrar
**Responsable:** JB  
**Colaboradores:** LC (T2.4)  
**Dependencias:** T1.13, T1.15, T2.4  
**Esfuerzo:** 2 h  
**DoD:**
- Al cargar la app, `GET /me` detecta lote activo y `BatchSelectPage` ofrece «Continuar en la tarjeta X».
- Al elegir continuar, `CardPage` muestra la tarjeta correcta.
- Test manual: cerrar el navegador en la tarjeta 5 de 20, volver a entrar, verificar que muestra la tarjeta 5.

#### T2.7 — UI mobile-first: revisión de accesibilidad y tamaños táctiles
**Responsable:** JB  
**Colaboradores:** —  
**Dependencias:** T1.16, T1.17  
**Esfuerzo:** 3 h  
**DoD:**
- Todos los botones tienen mínimo 48 px de alto en móvil.
- La pantalla de tarjeta funciona correctamente en 360 px de ancho.
- Contraste de texto AA verificado con una herramienta (ej. Chrome DevTools o axe).
- Etiquetas ARIA en los controles de audio (`aria-label` en grabar, detener, reproducir).
- Probado en Chrome para Android y Safari para iOS (dispositivo real o BrowserStack).

---

## Entrega 3 — Banco de frases, dashboard, exportación y asignación ponderada

**Objetivo:** panel de administración operativo: cargar el banco, monitorear avance, exportar dataset. Asignación ponderada activa.

**Fecha límite:** semana 3

---

### INFRA

#### T3.1 — Ajustar permisos IAM para las nuevas Lambdas de administración
**Responsable:** SC  
**Colaboradores:** LC  
**Dependencias:** T1.5  
**Esfuerzo:** 2 h  
**DoD:**
- `LexiconFunction` tiene `dynamodb:PutItem`, `dynamodb:BatchWriteItem` en `LexicoBaseTable`.
- `MetricsFunction` tiene `dynamodb:Query`, `dynamodb:Scan` (solo lectura) en las tablas necesarias.
- `ExportFunction` tiene `dynamodb:Scan` en Respuestas, `s3:PutObject` en prefijo `exports/*`.
- Revisión cruzada completada.

---

### BACKEND

#### T3.2 — Lambda `lexicon` (POST /admin/lexicon, POST /admin/lexicon/import)
**Responsable:** LC  
**Colaboradores:** —  
**Dependencias:** T1.3, T1.7, T3.1  
**Esfuerzo:** 5 h  
**DoD:**
- `POST /admin/lexicon`: crea un elemento individual; retorna 400 si faltan campos obligatorios.
- `POST /admin/lexicon/import`: parsea CSV o Excel (con `papaparse` o `xlsx`), valida cada fila (campos obligatorios, tipo válido). Importa las válidas con `BatchWriteItem`. Retorna resumen `{ importadas, rechazadas, errores: [{fila, motivo}] }`.
- Una fila inválida no bloquea las demás.
- Tests: archivo con 2 filas válidas y 1 inválida → 2 importadas, 1 error con motivo correcto.

#### T3.3 — Lambda `metrics` (GET /admin/metrics)
**Responsable:** LC  
**Colaboradores:** —  
**Dependencias:** T1.3, T1.7, T3.1  
**Esfuerzo:** 4 h  
**DoD:**
- Retorna los campos del contrato de `design.md` sección 4.4.
- Los totales de `aprobadas` y `pendientes_revision` se obtienen consultando el GSI `estado_revision-index` de Respuestas.
- `horas_audio` se calcula a partir de metadatos guardados o se omite si no hay fuente confiable *(decisión técnica pendiente: confirmar si se guarda la duración al subir el audio)*.
- Test: poblar DynamoDB con datos de prueba y verificar que los totales coinciden.

#### T3.4 — Lambda `export` (POST /admin/export)
**Responsable:** LC  
**Colaboradores:** SC (permisos S3)  
**Dependencias:** T1.3, T1.7, T3.1  
**Esfuerzo:** 5 h  
**DoD:**
- Acepta `{ "formato": "csv" | "jsonl", "solo_aprobadas": boolean }`.
- Consulta Respuestas (filtrando por `estado_revision = "aprobada"` si `solo_aprobadas = true`).
- Genera el archivo con campos: id, texto_es, traduccion_aymara, variantes, audio_key, region, speaker_uuid, fecha.
- El archivo **no contiene** `email`, `nombre`, `cognito_sub` (filtrado explícito).
- Sube el archivo a S3 en `exports/` y retorna una presigned GET URL con TTL de 1 hora.
- Test: exportar 10 muestras aprobadas y verificar que ninguna contiene datos personales.

#### T3.5 — Implementar asignación ponderada en `POST /batches` (F9)
**Responsable:** LC  
**Colaboradores:** —  
**Dependencias:** T1.9  
**Esfuerzo:** 4 h  
**DoD:**
- El algoritmo de selección usa `peso = 1 / (1 + veces_recolectada)^α` con α desde variable de entorno (default 1).
- Los elementos que alcanzaron `N_máx` (default 5) no se asignan.
- Las `reservas_activas` de un elemento no pueden superar `N_máx - veces_recolectada`.
- Test de simulación: 1.000 lotes generados sobre un banco de 100 elementos → ninguno supera N_máx y la distribución es más uniforme que selección aleatoria (coeficiente de variación menor).

---

### FRONTEND

#### T3.6 — Panel de administración: estructura y navegación
**Responsable:** JB  
**Colaboradores:** —  
**Dependencias:** T1.13, T1.15  
**Esfuerzo:** 3 h  
**DoD:**
- `AppShell` muestra barra lateral con las rutas del panel solo si el grupo es `Admins` o `Reviewers`.
- Rutas `/admin/*` protegidas: redirigen a `/login` si no hay sesión, retornan 403 si el grupo no tiene acceso.
- Navegación funciona en móvil (menú colapsable) y escritorio.

#### T3.7 — Pantalla de banco de frases (pantalla 09)
**Responsable:** JB  
**Colaboradores:** LC (T3.2)  
**Dependencias:** T3.2, T3.6  
**Esfuerzo:** 5 h  
**DoD:**
- Formulario de carga individual: campos texto_es, tipo, categoría; botón «Agregar».
- Formulario de importación masiva: input de archivo CSV/Excel, botón «Importar», muestra resumen de resultado (importadas, rechazadas, lista de errores por fila).
- Tabla del banco: columnas texto_es, tipo, categoría, estado, textos recibidos, audios recibidos. Paginación.
- Estados visuales diferenciados: pendiente, asignada, completada, rechazada.

#### T3.8 — Pantalla de dashboard (pantalla 07)
**Responsable:** JB  
**Colaboradores:** LC (T3.3)  
**Dependencias:** T3.3, T3.6  
**Esfuerzo:** 4 h  
**DoD:**
- Barra de progreso global hacia 100.000 muestras.
- Tarjetas de métricas: colaboradores activos, horas de audio, aprobadas, pendientes de revisión.
- Desglose por variante dialectal (tabla o gráfico de barras simple).
- Desglose por categoría y por tipo.
- Los datos se cargan al entrar a la pantalla; botón «Actualizar» para recargar.

#### T3.9 — Pantalla de exportación (pantalla 11)
**Responsable:** JB  
**Colaboradores:** LC (T3.4)  
**Dependencias:** T3.4, T3.6  
**Esfuerzo:** 2 h  
**DoD:**
- Selector de formato: CSV o JSONL.
- Checkbox «Solo muestras aprobadas» (marcado por defecto).
- Botón «Exportar»; mientras genera muestra spinner.
- Al recibir la URL de descarga, muestra botón «Descargar» que abre la presigned URL.
- Muestra el total de registros incluidos en la exportación.

---

## Entrega 4 — Auditoría, historial, colaborador verificado y cierre

**Objetivo:** flujo de auditoría completo, historial de revisiones, estado de colaborador verificado, QA final y despliegue de producción.

**Fecha límite:** semana 4 (propuesta: jueves 7 de enero de 2027, por confirmar)

---

### INFRA

#### T4.1 — Revisión final de seguridad: permisos IAM, bucket S3 y outputs SAM
**Responsable:** SC  
**Colaboradores:** LC, JB  
**Dependencias:** todas las tareas de infraestructura anteriores  
**Esfuerzo:** 3 h  
**DoD:**
- Revisión manual de todos los roles IAM: ninguno tiene permisos más amplios que los necesarios.
- Bucket S3 con acceso público bloqueado verificado (`aws s3api get-bucket-acl`).
- Ninguna variable secreta en el repositorio (`git log --all -S "aws_secret"`).
- Outputs SAM no exponen datos sensibles.
- Documento de revisión de seguridad firmado por SC.

#### T4.2 — Configurar CloudWatch Logs y Alarms para las nuevas Lambdas
**Responsable:** SC  
**Colaboradores:** —  
**Dependencias:** T1.6, todas las Lambdas de Entrega 3 y 4  
**Esfuerzo:** 1 h  
**DoD:**
- Retención de logs en 7 días para todas las Lambdas.
- Alarm de tasa de errores 5xx cubre también las Lambdas nuevas.

#### T4.3 — Despliegue final y smoke test en producción
**Responsable:** SC  
**Colaboradores:** LC, JB  
**Dependencias:** todas las tareas anteriores  
**Esfuerzo:** 2 h  
**DoD:**
- `sam deploy` exitoso con el stack completo.
- Smoke test manual: un colaborador completa un lote de 5 tarjetas desde un celular real.
- Un administrador importa 3 frases, revisa 2 muestras y exporta el dataset.
- El gasto en AWS Budgets no supera USD 15.

---

### BACKEND

#### T4.4 — Lambda `reviews` (GET /review/next, POST /reviews, GET /reviews)
**Responsable:** LC  
**Colaboradores:** —  
**Dependencias:** T1.3, T1.7  
**Esfuerzo:** 6 h  
**DoD:**
- `GET /review/next`: consulta Respuestas con `estado_revision = "pendiente"`. Prioriza colaboradores con `estado_verificacion = "nuevo"`. Incluye presigned GET URL del audio (TTL 15 min). Retorna 204 si no hay pendientes.
- `POST /reviews`: valida que si `decision = "rechazada"`, `motivo` y `comentario` estén presentes. Inserta en Revisiones. Actualiza `estado_revision` en Respuesta. Si rechazada: decrementa contadores en `Lexico_Base` y el elemento vuelve a cola. Llama a `evaluarVerificacion` si corresponde.
- `GET /reviews`: paginación con GSIs. Acepta filtros: `revisor_id`, `decision`, `motivo`, `fecha_desde`, `fecha_hasta`. Búsqueda por texto en `texto_es` (scan con FilterExpression o GSI adicional).
- Tests: rechazo sin comentario → 400. Rechazo válido → decrementa contador. Aprobación de muestra de colaborador nuevo → evalúa verificación.

#### T4.5 — Lógica de colaborador verificado (F10)
**Responsable:** LC  
**Colaboradores:** —  
**Dependencias:** T4.4  
**Esfuerzo:** 3 h  
**DoD:**
- Función `evaluarVerificacion(speaker_uuid)` en `lib/`: cuenta las primeras 20 revisiones del colaborador. Si ≥ 90 % son aprobadas y el colaborador está en `"nuevo"`, actualiza `estado_verificacion` a `"verificado"` en Usuarios.
- Para colaboradores verificados, `POST /responses` marca una de cada 10 tarjetas como `requiere_revision = true` (las demás se aprueban automáticamente). *(Decisión pendiente: confirmar el mecanismo de aprobación automática.)*
- `GET /review/next` respeta la prioridad: primero colaboradores en muestreo.
- Test: 20 respuestas con 18 aprobadas (90 %) → colaborador pasa a verificado.

#### T4.6 — Endpoint de gestión de colaboradores (GET /admin/users, PUT /admin/users/:id)
**Responsable:** LC  
**Colaboradores:** —  
**Dependencias:** T1.3, T1.7  
**Esfuerzo:** 3 h  
**DoD:**
- `GET /admin/users`: lista colaboradores con campos: `user_id` (uuid), `grupo`, `estado_verificacion`, `total_aportes`, `total_aprobados`, `variante_dialectal`. **No incluye** `email`, `nombre`, `cognito_sub`.
- `PUT /admin/users/:id`: permite a un Administrador cambiar `estado_verificacion` (revertir verificado → nuevo) o `estado` (activar/desactivar).
- Tests: un revisor no puede llamar a estos endpoints (403).

---

### FRONTEND

#### T4.7 — Pantalla de auditoría (pantalla 08)
**Responsable:** JB  
**Colaboradores:** LC (T4.4)  
**Dependencias:** T4.4, T3.6  
**Esfuerzo:** 6 h  
**DoD:**
- Muestra la muestra completa: frase en español, traducción, variantes, comentario del colaborador, reproductor de audio, Speaker_UUID.
- Reproductor de audio carga el audio desde la presigned URL recibida en la respuesta.
- Botones «Aprobar» (A) y «Rechazar» (R) con atajos de teclado. Espacio reproduce el audio.
- Al rechazar: muestra selector de motivo (lista de opciones del PRD) + campo de comentario obligatorio.
- Al aprobar: campo de comentario opcional.
- «Sin muestras pendientes» cuando `GET /review/next` retorna 204.
- Funciona en móvil: botones de 48 px mínimo.

#### T4.8 — Pantalla de historial de revisiones (pantalla 12)
**Responsable:** JB  
**Colaboradores:** LC (T4.4)  
**Dependencias:** T4.4, T3.6  
**Esfuerzo:** 5 h  
**DoD:**
- Tabla paginada de revisiones con columnas: frase, traducción, decisión, motivo, comentario, revisor (UUID), fecha.
- Filtros: revisor, decisión, motivo, categoría, rango de fechas. Búsqueda por frase.
- Panel de detalle: línea de tiempo de decisiones de una muestra en orden cronológico.
- Resumen por revisor: aprobadas, rechazadas, tasa de aprobación.
- Botón «Exportar historial a CSV» que descarga el CSV del historial filtrado.

#### T4.9 — Pantalla de gestión de colaboradores (pantalla 10)
**Responsable:** JB  
**Colaboradores:** LC (T4.6)  
**Dependencias:** T4.6, T3.6  
**Esfuerzo:** 3 h  
**DoD:**
- Tabla de colaboradores: UUID, estado de verificación, aportes totales, aprobados, variante dialectal.
- Acción: revertir estado verificado.
- Acción: desactivar / activar colaborador.
- No muestra nombres ni correos.

---

## Verificación de cobertura de requisitos

La siguiente tabla confirma que cada requisito del PRD tiene diseño y tarea asignada.

| Requisito | Diseño | Tareas |
|-----------|--------|--------|
| F1.1–F1.8 Autenticación y grupos | §2.1, §4.1 | T1.2, T1.8, T1.13, T1.14 |
| F2.1–F2.5 Selección de lote | §4.1, §5.2 | T1.9, T2.3 |
| F3.1–F3.7 Tarjeta de traducción | §6.3 | T1.16, T1.17 |
| F4.1–F4.6 Guardado y reanudación | §5.2, §4.1 | T1.11, T2.4, T2.6, T2.5 |
| F5.1–F5.4 Banco de frases | §4.2, §3.1 | T3.2, T3.7 |
| F6.1–F6.6 Auditoría | §4.3, §5.3 | T4.4, T4.7 |
| F7.1–F7.5 Exportación | §4.4 | T3.4, T3.9 |
| F8.1–F8.4 Historial de revisiones | §4.3 | T4.4, T4.8 |
| F9.1–F9.4 Asignación ponderada | §5.2 | T3.5 |
| F10.1–F10.3 Colaborador verificado | §5.3 | T4.5, T4.9 |
| F11.1–F11.3 Dashboard | §4.4 | T3.3, T3.8 |
| NF1 Mobile-first | §6.3 | T2.7, T4.7 |
| NF2 Audio (formatos, duración) | §6.3 AudioRecorder | T1.17 |
| NF3 Conectividad / retry | §6.1 api.ts | T1.15, T1.17 |
| NF4 Rendimiento | §2.6 | T2.1, T4.3 |
| NF5 Seguridad | §9 | T1.4, T1.5, T4.1 |
| NF6 Costos / alertas | §10 | T1.6, T4.2 |
| NF7 UTF-8 NFC | §6.1 utils | T1.16 |
| NF8 Accesibilidad | §6.3 | T2.7 |
| PV1–PV7 Privacidad | §9 | T1.8, T1.14, T3.4 |

---

## Resumen de esfuerzo por integrante

### Sebastián Chacón (infraestructura)

| Tarea | Horas |
|-------|-------|
| T1.1 Unificar runtime y configuración | 2 |
| T1.2 Cognito + Google OAuth | 4 |
| T1.3 DynamoDB + S3 en SAM | 3 |
| T1.4 HTTP API + autorizador JWT + CORS | 2 |
| T1.5 Roles IAM | 3 |
| T1.6 Budgets + CloudWatch | 1 |
| T2.1 Despliegue + Amplify Hosting | 3 |
| T2.2 Script load-env | 1 |
| T3.1 IAM para Lambdas de admin | 2 |
| T4.1 Revisión de seguridad | 3 |
| T4.2 CloudWatch Lambdas nuevas | 1 |
| T4.3 Despliegue final + smoke test | 2 |
| **Total** | **27** |

### Leonardo Carrillo (backend)

| Tarea | Horas |
|-------|-------|
| T1.7 Estructura backend + lib/ | 2 |
| T1.8 Lambda me | 4 |
| T1.9 Lambda batches | 6 |
| T1.10 Lambda upload-url | 2 |
| T1.11 Lambda responses | 5 |
| T2.3 Lambda batch-cleanup | 3 |
| T2.4 Reanudación exacta | 2 |
| T3.2 Lambda lexicon + import | 5 |
| T3.3 Lambda metrics | 4 |
| T3.4 Lambda export | 5 |
| T3.5 Asignación ponderada | 4 |
| T4.4 Lambda reviews | 6 |
| T4.5 Colaborador verificado | 3 |
| T4.6 Gestión de colaboradores | 3 |
| **Total** | **54** |

### Joaquin Bermejo (frontend)

| Tarea | Horas |
|-------|-------|
| T1.12 Estructura + tokens de diseño | 2 |
| T1.13 Amplify Auth + login | 4 |
| T1.14 Pantalla de consentimiento | 3 |
| T1.15 api.ts + retry | 3 |
| T1.16 Selección de lote + tarjeta | 8 |
| T1.17 AudioRecorder + subida S3 | 6 |
| T2.5 Pantalla fin de lote | 2 |
| T2.6 Reanudación en frontend | 2 |
| T2.7 Mobile-first + accesibilidad | 3 |
| T3.6 Estructura panel admin | 3 |
| T3.7 Banco de frases | 5 |
| T3.8 Dashboard | 4 |
| T3.9 Exportación | 2 |
| T4.7 Auditoría | 6 |
| T4.8 Historial de revisiones | 5 |
| T4.9 Gestión de colaboradores | 3 |
| **Total** | **61** |

---

## Dependencias críticas entre integrantes

| Punto de integración | Proveedor | Consumidor | Entrega |
|----------------------|-----------|------------|---------|
| Outputs SAM (UserPoolId, ApiBaseUrl) | SC | JB | 1 |
| Presigned URL de S3 (upload-url) | LC (Lambda) + SC (IAM) | JB | 1 |
| Contratos JSON de todas las rutas | LC | JB | 1–4 |
| Variable de entorno VITE_API_BASE_URL | SC | JB | 1 |
| Lambda reviews completa | LC | JB (pantalla 08, 12) | 4 |
| Lambda metrics completa | LC | JB (pantalla 07) | 3 |
| Lambda lexicon completa | LC | JB (pantalla 09) | 3 |

**Regla de integración:** cuando una Lambda cambia su contrato de respuesta, LC notifica a JB antes de hacer merge. Los cambios de outputs SAM que afectan variables de entorno del frontend los comunica SC.
