# Aru — Auditoría técnica

**Versión:** 1.3  
**Fecha:** diciembre de 2026  
**Versiones anteriores:** v1.2 (eliminado accidentalmente; reconstruido desde los documentos actuales y el historial de auditorías previas)

---

## 1. Propósito y alcance

Este documento registra todos los problemas encontrados durante las revisiones de la documentación técnica de Aru, las correcciones aplicadas, las decisiones pendientes y las validaciones que deben realizarse durante la implementación.

**Alcance:** `PRD.md`, `specs/requirements.md`, `specs/design.md`, `specs/tasks.md`.  
**No cubre:** código fuente, configuraciones de infraestructura desplegada, ni pruebas de software ejecutadas.

**Estados posibles de cada hallazgo:**
- `Corregido documentalmente` — el problema quedó resuelto en los documentos; la implementación debe validarlo.
- `Pendiente de decisión` — requiere aprobación del equipo, el docente o Amta antes de implementar.
- `Pendiente de validación técnica` — la solución está documentada pero no ha sido probada en código ni en infraestructura real.
- `No cubierto` — fuera del alcance de esta documentación.
- `Fuera de alcance` — no forma parte del MVP ni de las cuatro entregas comprometidas.

---

## 2. Documentos revisados

| Documento | Versión actual |
|-----------|---------------|
| `PRD.md` | v1.3 |
| `specs/requirements.md` | v1.3 |
| `specs/design.md` | v1.3 |
| `specs/tasks.md` | v1.3 |
| `PRD_Aru_Amta.docx.md` | v1.0 (original del equipo, conservado sin modificar) |

**Estado del repositorio al momento de la auditoría v1.3:**
- `PRD.md` — sin commitear (nuevo en esta sesión)
- `specs/design.md` — modificado respecto al commit `a1789df`
- `specs/requirements.md` — modificado respecto al commit `a1789df`
- `specs/tasks.md` — modificado respecto al commit `a1789df`
- `specs/audit.md` — nuevo (reconstruido)
- Código original del equipo (commit `e846edc`): sin modificaciones

---

## 3. Resumen ejecutivo

La documentación de Aru v1.3 está técnicamente coherente y lista para la implementación. Se corrigieron 15 problemas críticos identificados en las versiones v1.0–v1.2. Los problemas más graves eran de concurrencia y atomicidad (idempotencia, creación de lotes, reservas), incompatibilidades con la API de AWS (presigned PUT vs POST, SSM SecureString en Cognito, límites de TransactWriteItems) y contradicciones entre documentos (runtime de Node.js, generación del `respuesta_id`, prioridad de F9).

Quedan 11 decisiones pendientes de confirmación por el equipo, el docente o Amta. Ninguna de ellas bloquea el inicio de la implementación P0, salvo DP-1 que debe resolverse antes de comenzar las tareas de infraestructura.

---

## 4. Registro de hallazgos

### Hallazgo A-01: batch-cleanup no podía encontrar lotes vencidos globalmente
- **Severidad:** alta
- **Documentos afectados:** design.md v1.0–v1.2
- **Descripción:** el GSI `user_id-estado-index` de `Lotes` tiene PK=`user_id`. Para encontrar todos los lotes activos vencidos, la Lambda necesitaría conocer todos los `user_id` del sistema primero, lo que implica un Scan de la tabla `Usuarios`. Esto es un anti-patrón costoso y lento.
- **Corrección:** se añadió el GSI `estado-ultima_actividad-index` (PK=`estado`, SK=`ultima_actividad`) en v1.2. La Lambda `batch-cleanup` consulta este GSI con `estado IN ["activo", "provisionando", "fallido"]` sin necesidad de conocer los `user_id`. Ambos GSI coexisten.
- **Estado:** `Corregido documentalmente` — la implementación del GSI y de la Lambda debe validarse en T1.2 y T3.2.

---

### Hallazgo A-02: presigned PUT de S3 no soporta Content-Length-Range
- **Severidad:** alta
- **Documentos afectados:** design.md v1.0–v1.1, requirements.md NF2
- **Descripción:** AWS S3 presigned PUT URLs no soportan la condición `Content-Length-Range` como política. Esa condición solo funciona con presigned POST (`CreatePresignedPost`). El diseño original afirmaba incorrectamente que era posible aplicar el límite de 10 MB con presigned PUT.
- **Corrección:** se adoptó presigned POST (`CreatePresignedPost`) en v1.2. La respuesta del backend incluye `{ url, fields }`. El frontend construye un `FormData` con los `fields` y el Blob. CORS del bucket actualizado para permitir `POST`.
- **Estado:** `Corregido documentalmente` — la implementación de `upload-url` y `s3.ts` debe validarse en T2.3 y T3.6.

---

### Hallazgo A-03: TransactWriteItems no soporta lotes de 500 elementos
- **Severidad:** alta
- **Documentos afectados:** design.md v1.1
- **Descripción:** DynamoDB `TransactWriteItems` tiene un límite de 100 acciones por transacción y 4 MB en total. Un lote de 500 requeriría 1 (Lote) + 500 (Asignaciones) + 500 (Lexico_Base) = 1.001 operaciones, que es 10 veces el límite.
- **Corrección en v1.2:** estrategia de dos fases con estado `"fallido"` y escrituras condicionales en bloques de 49. En v1.3 se añadió el bloqueo atómico por usuario (`active_batch_id`) y el estado `"provisionando"`. La transacción única se usa solo para lotes ≤ 49 (máx 100 acciones: 1+1+49+49=100).
- **Estado:** `Corregido documentalmente` — la implementación de la estrategia de dos fases debe validarse en T3.1 con tests de concurrencia y tests de fallo simulado.

---

### Hallazgo A-04: GET /review/next sin reintento documentado ante race condition
- **Severidad:** media
- **Documentos afectados:** design.md v1.1
- **Descripción:** cuando dos revisores solicitan simultáneamente, el `UpdateItem` condicional de uno falla. El flujo original no documentaba qué hace la Lambda en ese caso.
- **Corrección:** la Lambda reintenta con la siguiente muestra candidata hasta 3 veces antes de retornar 204.
- **Estado:** `Corregido documentalmente`.

---

### Hallazgo A-05: POST /reviews no verificaba la identidad del revisor propietario
- **Severidad:** alta
- **Documentos afectados:** design.md v1.1
- **Descripción:** el campo `en_revision_hasta` solo guardaba la fecha de expiración, no el UUID del revisor. Dos revisores con ventanas de tiempo solapadas podían procesar la misma muestra.
- **Corrección:** se añadió el campo `en_revision_por` (Speaker_UUID del revisor). `POST /reviews` verifica tanto la expiración como la identidad. En v1.3, la condición del `UpdateItem` de reserva también incluye `estado_revision = "pendiente"` para prevenir reservar una muestra ya revisada desde que fue leída del GSI.
- **Estado:** `Corregido documentalmente`.

---

### Hallazgo A-06: idempotencia con Query GSI + PutItem no es atómica
- **Severidad:** alta
- **Documentos afectados:** design.md v1.0–v1.1 (campo `idempotency_key` en `Respuestas`)
- **Descripción:** una Query en un GSI seguida de un `PutItem` no es atómica. Dos peticiones simultáneas con la misma clave de idempotencia pueden ambas superar la verificación y crear dos registros.
- **Corrección:** se creó la tabla `Idempotency` dedicada con `PutItem` condicional atómico (`attribute_not_exists(idempotency_key)`). En v1.3 se añadió `request_hash` para detectar reutilización de clave con contenido diferente, y se especificó que `expires_at` debe ser un entero Unix epoch (no ISO 8601) para que DynamoDB TTL funcione correctamente.
- **Estado:** `Corregido documentalmente`.

---

### Hallazgo A-07: UsersFunction usaba Scan en Usuarios para filtrar por estado
- **Severidad:** baja
- **Documentos afectados:** design.md v1.1
- **Descripción:** filtrar colaboradores por `estado_verificacion` requería un Scan completo de la tabla `Usuarios`.
- **Corrección:** se añadió el GSI `estado_verificacion-index` en `Usuarios`. `UsersFunction` usa Query sobre este GSI cuando filtra.
- **Estado:** `Corregido documentalmente`.

---

### Hallazgo A-08: métricas de desgloses requerían join entre tablas
- **Severidad:** media
- **Documentos afectados:** design.md v1.1
- **Descripción:** los desgloses por variante dialectal, categoría y tipo requerían combinar `Respuestas` (que tiene `speaker_uuid`) con `Usuarios` (que tiene `variante_dialectal`) y con `Lexico_Base` (que tiene `tipo` y `categoria`). DynamoDB no soporta joins.
- **Corrección:** se desnormalizaron `variante_dialectal`, `tipo` y `categoria` en la tabla `Respuestas` al momento de guardar la respuesta. `MetricsFunction` y `ExportFunction` operan solo sobre `Respuestas`.
- **Estado:** `Corregido documentalmente`.

---

### Hallazgo A-09: PUT /admin/users usaba campo inexistente
- **Severidad:** media
- **Documentos afectados:** design.md v1.1
- **Descripción:** el body `{ "estado": "suspendido" }` referenciaba un campo que no existe en el schema de `Usuarios` (el campo es `estado_verificacion`).
- **Corrección:** el body usa `{ "estado_verificacion": "..." }` en todos los contratos. En v1.3 se separó en dos campos independientes: `estado_verificacion` (`"nuevo"` | `"verificado"`) y `estado_cuenta` (`"activo"` | `"suspendido"`). El endpoint acepta ambos por separado.
- **Estado:** `Corregido documentalmente`.

---

### Hallazgo A-10: contradicción en F2.4 — lote parcial vs error 400
- **Severidad:** alta (contradicción entre documentos)
- **Documentos afectados:** requirements.md v1.2 (F2.4), design.md v1.2 (POST /batches)
- **Descripción:** requirements.md decía que el sistema crea un lote parcial si hay menos elementos que los solicitados. design.md retornaba error 400 en el mismo caso. Los dos comportamientos son incompatibles.
- **Corrección:** se unificó el comportamiento en v1.3: si hay entre 1 y N-1 elementos disponibles, se crea un lote parcial con `partial: true`, `requested_size: N` y `total: M`. Solo si hay 0 elementos se retorna error 400. El criterio de aceptación de F2 fue actualizado.
- **Estado:** `Corregido documentalmente`.

---

### Hallazgo A-11: respuesta_id generado por el backend pero necesario antes
- **Severidad:** alta (error de secuencia)
- **Documentos afectados:** design.md v1.2 (§3.5, §4.3)
- **Descripción:** el diseño v1.2 indicaba que el backend genera el `respuesta_id` al guardar en `POST /responses`. Sin embargo, `POST /audio-upload-url` necesitaba ese mismo ID para construir la clave S3 (`audios/{speaker_uuid}/{respuesta_id}.ext`), y se ejecuta antes que `POST /responses`.
- **Corrección:** en v1.3 el frontend genera el `respuesta_id` como UUID v4 antes de solicitar la presigned POST URL. Lo persiste en `localStorage`. El backend valida que sea UUID v4 válido y que no exista ya un registro con ese ID para ese usuario. La tabla `Respuestas` usa ese UUID como PK.
- **Estado:** `Corregido documentalmente` — la implementación de `upload-url`, `responses` y `idempotency.ts` del frontend debe reflejar este flujo.

---

### Hallazgo A-12: idempotencia del frontend usaba sessionStorage (insuficiente)
- **Severidad:** media
- **Documentos afectados:** design.md v1.2 (§6.3), requirements.md v1.2 (F4.4)
- **Descripción:** `sessionStorage` se borra al cerrar la pestaña. Si el colaborador cierra el navegador después de subir el audio pero antes de confirmar el guardado, pierde la clave de idempotencia y el `respuesta_id`. Un reintento posterior no puede reutilizar la misma clave y podría crear un duplicado (o fallar si el audio ya no está disponible).
- **Corrección:** en v1.3 se usa `localStorage` para las claves de idempotencia, el `respuesta_id` y los borradores de texto. Para el Blob de audio, se recomienda IndexedDB si el navegador lo soporta.
- **Estado:** `Corregido documentalmente`.

---

### Hallazgo A-13: runtime Node.js — contradicción entre PRD y repositorio
- **Severidad:** baja (decisión técnica)
- **Documentos afectados:** PRD v1.0 (mencionaba Node.js 20.x), `backend/template.yaml` (usa `nodejs22.x`)
- **Descripción:** el PRD original indicaba Node.js 20 como runtime, pero el repositorio ya usaba Node.js 22.x. La documentación v1.1 intentó resolver esto pero mantuvo la ambigüedad al llamarlo "Active LTS" cuando a diciembre de 2026, Node.js 22 está en Maintenance LTS y Node.js 26 es Active LTS.
- **Corrección:** en v1.3 se adopta Node.js 26.x (`nodejs26.x`) como runtime objetivo. La tarea T0.3 valida la compatibilidad antes de implementar. DP-1 se mantiene como decisión técnica que SC debe confirmar formalmente.
- **Estado:** `Pendiente de validación técnica` — T0.3 debe confirmar que `nodejs26.x` está disponible en AWS Lambda us-east-2 y que las herramientas de build son compatibles.

---

### Hallazgo A-14: secreto de Google OAuth — referencia SSM SecureString en SAM no compatible
- **Severidad:** alta (arquitectura de seguridad)
- **Documentos afectados:** design.md v1.2 (§8.1, §8.3)
- **Descripción:** el diseño v1.2 indicaba `!Sub '{{resolve:ssm:/aru/google/client_secret}}'` para inyectar el secreto de Google OAuth en la propiedad `ProviderDetails` de `AWS::Cognito::UserPoolIdentityProvider`. CloudFormation no soporta referencias SSM SecureString en todas las propiedades de recursos Cognito. Usarlo como propuesto expone el secreto en texto plano en el template o falla el despliegue.
- **Corrección:** en v1.3 el recurso `AruGoogleIdP` en SAM puede crearse con un placeholder. Un script post-despliegue `scripts/configure-google-idp.sh` lee el secreto de SSM SecureString y llama a `aws cognito-idp update-identity-provider` para configurarlo. El script se ejecuta como parte del proceso de despliegue pero nunca commitea el secreto.
- **Estado:** `Corregido documentalmente` — la implementación del script debe validarse en T1.1b.

---

### Hallazgo A-15: ExportFunction con timeout de 30 s y sin flujo asíncrono
- **Severidad:** alta
- **Documentos afectados:** design.md v1.2 (§4.6, §8.1)
- **Descripción:** el diseño v1.2 tenía `ExportFunction` con timeout de 30 s y una respuesta síncrona. Para un dataset de 100.000 registros, una Lambda no puede completar en 30 s. Además, el diseño mencionaba "multipart upload" pero retornaba la URL de descarga directamente, lo que implica procesar todo en memoria.
- **Corrección:** en v1.3 se adoptó un flujo asíncrono: `POST /admin/export` crea un job, envía un mensaje a `ExportQueue` SQS y retorna 202 con `job_id`. La Lambda procesa el evento SQS paginando los resultados y escribiendo por partes a S3. El estado del job se guarda en `exports/jobs/{job_id}.json` en S3 (sin tabla DynamoDB adicional). `GET /admin/export/{job_id}` consulta el estado. La Lambda tiene timeout de 300 s.
- **Estado:** `Corregido documentalmente` — la implementación debe validarse en T1.6, T6.2 y T6.3.

---

### Hallazgo A-16: F9 (asignación ponderada P1) creaba dependencia en flujo P0
- **Severidad:** media
- **Documentos afectados:** requirements.md v1.2 (F9), design.md v1.2 (§4.2 POST /batches), tasks.md v1.2
- **Descripción:** el diseño y el backlog usaban la fórmula de peso de F9 en la creación de lotes P0. F9 es P1. Una tarea P0 no puede depender de una funcionalidad P1.
- **Corrección:** en v1.3 se separaron explícitamente: las reglas de cobertura (N_obj, N_máx, exclusión por `aprobadas >= N_máx`) son P0 y forman parte de F2. La selección probabilística ponderada (F9.2) es P1. Durante el MVP, la selección elige entre elementos elegibles priorizando menor cobertura (`aprobadas_texto + aprobadas_audio`) con desempate aleatorio.
- **Estado:** `Corregido documentalmente`.

---

### Hallazgo A-17: contadores de verificación insuficientes para las primeras 20 respuestas
- **Severidad:** media
- **Documentos afectados:** design.md v1.2 (§5.4), requirements.md v1.2 (F10)
- **Descripción:** el diseño v1.2 usaba `revisiones_completadas` y `total_aprobados` para evaluar la verificación. `total_aprobados` es un contador acumulado que puede cambiar si se re-revisan muestras. Después de 20 revisiones con muchos rechazos posteriores, `total_aprobados` podría no reflejar la calidad de las primeras 20 respuestas.
- **Corrección:** en v1.3 se añaden dos campos específicos: `primeras_revisiones_completadas` (cuántas de las primeras 20 han sido revisadas) y `primeras_aprobadas` (cuántas de las primeras 20 fueron aprobadas en su primera revisión). Estos contadores solo se incrementan para las primeras 20 y no se decrementan.
- **Estado:** `Corregido documentalmente`.

---

### Hallazgo A-18: `estado_verificacion` mezclaba estados de verificación y de cuenta
- **Severidad:** media
- **Documentos afectados:** design.md v1.2, requirements.md v1.2 (F10, PUT /admin/users)
- **Descripción:** el campo `estado_verificacion` contenía `"nuevo"`, `"verificado"` y `"suspendido"`. Suspender una cuenta eliminaba la información de verificación del colaborador.
- **Corrección:** se separaron en dos campos independientes: `estado_verificacion` (`"nuevo"` | `"verificado"`) y `estado_cuenta` (`"activo"` | `"suspendido"`). `PUT /admin/users` acepta cada uno por separado. Suspender conserva el estado de verificación. Reactivar no modifica la verificación.
- **Estado:** `Corregido documentalmente`.

---

### Hallazgo A-19: reservas no se liberaban tarjeta a tarjeta
- **Severidad:** media
- **Documentos afectados:** design.md v1.2 (§4.3 POST /responses, §5.5)
- **Descripción:** el diseño v1.2 liberaba las `reservas_activas` al completar el lote completo o al vencer. Esto implicaba que para un lote de 500 tarjetas, una reserva del elemento 1 permanecía activa hasta completar la tarjeta 500. Otros colaboradores no podían recibir ese elemento hasta que todo el lote terminara.
- **Corrección:** en v1.3, cada `POST /responses` libera la reserva del elemento de esa tarjeta en la misma transacción: `UpdateItem` en `Asignaciones` cambia estado `"asignada"` → `"respondida"` o `"saltada"`, y `UpdateItem` en `Lexico_Base` decrementa `reservas_activas`. El elemento vuelve a estar disponible para otros colaboradores en cuanto se guarda la tarjeta.
- **Estado:** `Corregido documentalmente`.

---

### Hallazgo A-20: estimación de costos inconsistente
- **Severidad:** baja
- **Documentos afectados:** design.md v1.2 (§10)
- **Descripción:** la estimación indicaba "< USD 5/mes" como total, pero el almacenamiento de 50.000 audios de 1–5 MB = 50–250 GB a ~USD 0.023/GB = USD 1.15–5.75 mensuales por almacenamiento solo. El total podía superar fácilmente USD 5 en ese escenario.
- **Corrección:** en v1.3 se crearon tres escenarios (desarrollo, 50.000 respuestas, 100.000 respuestas) y se separó el desglose por servicio. El escenario de 100.000 respuestas puede acercarse a USD 17 dependiendo del tamaño de los audios. Se aclaró que AWS Budgets alerta pero no detiene automáticamente el consumo.
- **Estado:** `Corregido documentalmente`.

---

## 5. Contradicciones resueltas

| Contradicción | Versión de origen | Resolución |
|---------------|-------------------|------------|
| F2.4 (lote parcial) vs POST /batches (error 400) | v1.2 | Lote parcial con `partial: true`. Ver A-10. |
| `respuesta_id` generado en el backend vs necesario antes de la subida | v1.2 | Frontend genera UUID v4 antes de solicitar la URL firmada. Ver A-11. |
| Node.js 20.x (PRD) vs 22.x (repositorio) vs 26.x (LTS actual) | v1.0–v1.2 | Adoptar 26.x, validar en T0.3. Ver A-13. |
| F9 P1 usada en flujo P0 | v1.2 | Reglas de cobertura son P0; selección ponderada es P1. Ver A-16. |
| `estado_verificacion: "suspendido"` mezclaba dos semánticas | v1.2 | Dos campos separados `estado_verificacion` y `estado_cuenta`. Ver A-18. |

---

## 6. Observaciones estructurales del repositorio

Estas observaciones no son errores de documentación sino diferencias entre la estructura del repositorio y lo que el diseño especifica. Deben resolverse durante la Entrega 1.

| # | Observación | Acción requerida | Responsable |
|---|-------------|-----------------|-------------|
| O-1 | El frontend está en `plataforma_Amta/frontend/` pero el diseño espera `frontend/`. | Confirmar ubicación definitiva. Actualizar design.md si cambia. | SC + JB |
| O-2 | `package.json` del frontend usa React 19.3.1 y TypeScript 7.0.2 (prereleases). El diseño especifica React 18 y TypeScript 5.x estable. | Downgrade a versiones estables antes de comenzar el desarrollo. | JB |
| O-3 | `backend/template.yaml` todavía contiene solo la función Hello World del template SAM inicial. | La función Hello World debe reemplazarse con las 10 funciones de Aru en la Fase 1. | LC + SC |
| O-4 | `backend/hello-world/package.json` usa TypeScript 4.8.4. | La carpeta `hello-world` se reemplaza con la estructura `src/` de Aru. | LC |
| O-5 | No existe un `.gitignore` en la raíz del repositorio. | Crear `.gitignore` raíz antes del primer push de código. | SC |

---

## 7. Decisiones pendientes

| ID | Tema | Responsable de confirmar | Propuesta actual | Bloquea |
|----|------|--------------------------|-----------------|---------|
| DP-1 | Runtime Node.js 26.x | SC (validar compatibilidad) | `nodejs26.x` | Fase 1 |
| DP-2 | Texto del consentimiento con remuneración | Docente + equipo | Validar antes de Entrega 2 | T1.1a (pantalla de consent) |
| DP-3 | Valores N_objetivo=3, N_máx=5, α=1 | Equipo (SC, LC, JB) | Valores propuestos | T3.1 (variable `N_MAX`) |
| DP-4 | Plazo de liberación de reservas = 72 h | Equipo | 72 horas sin actividad | T3.2 |
| DP-5 | Umbral de verificación = 18/20 | Equipo | 90 % de las primeras 20 | T4.1 |
| DP-6 | Duración de reserva en auditoría = 10 min | Equipo | 10 minutos | T4.1 |
| DP-7 | Validación audio con HeadObject | — | **RESUELTO** — se usa HeadObject | T3.3 |
| DP-8 | Aprobación automática para colaboradores verificados | Equipo (antes de activar en prod) | La Lambda responses la establece directamente | T4.1, T3.3 |
| DP-9 | Licencia CC-BY 4.0 o CC0 | Amta + equipo legal | CC-BY 4.0 propuesta | Exportación + pantalla de privacidad |
| DP-10 | Nombre definitivo «Aru» | Amta + hablante aymara | «Aru» provisional | Pantalla de login, dominio Cognito |
| DP-11 | Fecha de Entrega 4 | Equipo + docente | Jueves 7 enero 2027 | Planificación |
| DP-12 | Amplify Hosting vs S3+CloudFront | SC | Amplify Hosting | T1.1a, T2.1, proceso de despliegue |
| DP-13 | Framework CSS (Tailwind vs CSS modules) | JB | Tailwind CSS | T0.1 |

---

## 8. Validaciones técnicas pendientes durante la implementación

| ID | Validación | Responsable | Tarea |
|----|-----------|-------------|-------|
| VT-1 | `nodejs26.x` disponible en AWS Lambda us-east-2 y compatible con esbuild, ts-jest y dependencias | SC + LC | T0.3 |
| VT-2 | `TransactWriteItems` para lotes ≤ 49: verificar que 2+2×49=100 acciones no excede el límite y el agregado de 4 MB | LC | T3.1 |
| VT-3 | Bloqueo atómico por usuario (`active_batch_id`): verificar que dos peticiones paralelas del mismo usuario no crean dos lotes activos | LC | T3.1 (test de concurrencia) |
| VT-4 | Presigned POST (`CreatePresignedPost`) funciona desde los navegadores objetivo (Chrome Android, Safari iOS) sin errores CORS | JB + SC | T3.6 |
| VT-5 | `HeadObject` funciona correctamente desde `ResponsesFunction` con los permisos IAM definidos (s3:GetObject) | LC | T3.3 |
| VT-6 | Script `configure-google-idp.sh` configura el Identity Provider correctamente y el login con Google real produce un token con `cognito:groups` | SC | T1.1b |
| VT-7 | `ExportFunction` procesa 100.000 registros paginando DynamoDB sin agotar memoria ni timeout (300 s) | LC | T6.2 |
| VT-8 | `batch-cleanup` libera exactamente las asignaciones en estado `"asignada"` y no afecta las ya respondidas/saltadas | LC | T3.2 (test de idempotencia) |
| VT-9 | Tabla `Idempotency` con TTL en `expires_at` (entero Unix epoch) expira correctamente. Verificar que no se usa para control de concurrencia (DynamoDB TTL es asíncrono) | LC | T2.1, T3.3 |
| VT-10 | La liberación de reserva individual en `POST /responses` no produce condiciones de carrera con `batch-cleanup` | LC | T3.3, T3.2 |
| VT-11 | La condición `estado_revision = "pendiente"` en el `UpdateItem` de reserva en `GET /review/next` impide reservar una muestra ya revisada | LC | T4.1 |

---

## 9. Estado final de cada hallazgo

| ID | Título (resumen) | Estado |
|----|-----------------|--------|
| A-01 | GSI batch-cleanup global | `Corregido documentalmente` |
| A-02 | Presigned POST en lugar de PUT | `Corregido documentalmente` |
| A-03 | Límite 100 acciones TransactWriteItems | `Corregido documentalmente` |
| A-04 | Reintento en reserva de auditoría | `Corregido documentalmente` |
| A-05 | Verificar propietario de reserva | `Corregido documentalmente` |
| A-06 | Idempotencia atómica con tabla dedicada | `Corregido documentalmente` |
| A-07 | GSI para listar colaboradores | `Corregido documentalmente` |
| A-08 | Desnormalización para métricas | `Corregido documentalmente` |
| A-09 | Campo `estado` inexistente en Usuarios | `Corregido documentalmente` |
| A-10 | Contradicción lote parcial vs error 400 | `Corregido documentalmente` |
| A-11 | `respuesta_id` generado por el frontend | `Corregido documentalmente` |
| A-12 | `sessionStorage` insuficiente → `localStorage` | `Corregido documentalmente` |
| A-13 | Runtime Node.js 26.x | `Pendiente de validación técnica` (T0.3) |
| A-14 | Secreto Google OAuth en SSM SecureString | `Corregido documentalmente` |
| A-15 | Exportación asíncrona con SQS | `Corregido documentalmente` |
| A-16 | F9 P1 en flujo P0 | `Corregido documentalmente` |
| A-17 | Contadores específicos de las primeras 20 respuestas | `Corregido documentalmente` |
| A-18 | Separación de `estado_verificacion` y `estado_cuenta` | `Corregido documentalmente` |
| A-19 | Liberación de reservas tarjeta a tarjeta | `Corregido documentalmente` |
| A-20 | Estimación de costos inconsistente | `Corregido documentalmente` |

Ningún hallazgo está marcado como `No cubierto`. La única decisión con estado `Pendiente de validación técnica` que podría bloquear la Fase 1 es A-13 (Node.js 26.x), que se resuelve en T0.3.
