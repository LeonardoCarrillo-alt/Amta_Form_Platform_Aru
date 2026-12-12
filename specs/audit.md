# Aru — Auditoría técnica

**Versión:** 1.4  
**Fecha:** diciembre de 2026  
**Versiones anteriores:** v1.3 (reconstruido desde documentos actuales e historial de sesiones anteriores)  
**Alcance:** `PRD.md` v1.4 · `specs/requirements.md` v1.4 · `specs/design.md` v1.4 · `specs/tasks.md` v1.4  
**No cubre:** código fuente, infraestructura desplegada, ni pruebas ejecutadas.

---

## 1. Propósito y alcance

Este documento registra todos los problemas encontrados durante las revisiones de la documentación técnica de Aru, las correcciones aplicadas y el estado actual de cada hallazgo. Sirve como trazabilidad de las decisiones de diseño y como referencia para el equipo durante la implementación.

**Estados posibles:**
- `Corregido documentalmente` — resuelto en los documentos; la implementación debe validarlo.
- `Pendiente de decisión` — requiere aprobación del equipo, el docente o Amta.
- `Pendiente de validación técnica` — solución documentada pero no probada en código ni infraestructura.
- `No cubierto` — fuera del alcance de esta documentación.
- `Fuera de alcance` — no forma parte del MVP ni de las cuatro entregas.

---

## 2. Documentos revisados

| Documento | Versión | Estado en repositorio |
|-----------|---------|----------------------|
| `PRD_Aru_Amta.docx.md` | v1.0 | Commitido (commit `a1789df`). Original del equipo. No modificar. |
| `PRD.md` | v1.4 | Commitido (commit `f8430ee`). Versión activa. |
| `specs/requirements.md` | v1.4 | Commitido. Versión activa. |
| `specs/design.md` | v1.4 | Commitido. Versión activa. |
| `specs/tasks.md` | v1.4 | Commitido. Versión activa. |
| `backend/template.yaml` | Esqueleto Aru (T0.5) | Commitido. Reemplazado por el esqueleto Aru con `Parameters` y `Outputs`; validado con `sam validate --lint`. Ver §11. |
| `plataforma_Amta/frontend/package.json` | React 18 / TS 5 / Vite 5 | Commitido. Actualizado en T0.1 a React `^18.3.1`, TypeScript `^5.9.3` y Vite `^5.4.21`. Ver §11. |
| `backend/hello-world/package.json` | — | Commitido. Muestra temporal conservada como función de humo del runtime (T0.3); se retirará cuando exista la primera función real de Aru. |

---

## 3. Resumen ejecutivo

La documentación de Aru v1.4 está técnicamente coherente y lista para comenzar la implementación. Se corrigieron 20 problemas en versiones anteriores. Los problemas más graves eran de concurrencia y atomicidad, incompatibilidades con la API de AWS, contradicciones entre documentos y omisiones de funcionalidades del PRD original.

Quedan 12 decisiones pendientes. Las que pueden bloquear el inicio del desarrollo son DP-1 (validar Node.js 26.x en Lambda) y DP-2 (texto del consentimiento). Las demás pueden resolverse en paralelo con la implementación.

**Estado del repositorio al momento de esta auditoría v1.4:**
- Todo el código original del equipo está intacto y sin modificar.
- Los cinco documentos de specs están en v1.4.
- `backend/template.yaml` todavía es el Hello World original — se reemplaza en T0.5.
- `plataforma_Amta/frontend/package.json` todavía tiene React 19 y TS 7.0 beta — se actualiza en T0.1.

> **Actualización posterior (T0.1–T0.5):** el template ya es el esqueleto Aru, el frontend usa React 18 / TypeScript 5 / Vite 5 y el runtime de Lambda es `nodejs26.x` (DP-1 resuelto). El detalle de las decisiones y validaciones está en §11.

---

## 4. Registro de hallazgos

### A-01 — GSI de batch-cleanup no permitía búsqueda global de lotes vencidos
- **Severidad:** Alta
- **Documentos afectados:** design.md v1.0–v1.2
- **Descripción:** el GSI `user_id-estado-index` de `Lotes` tiene PK=`user_id`. Para encontrar todos los lotes vencidos globalmente, la Lambda necesitaría un Scan de `Usuarios` para obtener todos los `user_id`.
- **Corrección:** se añadió `estado-ultima_actividad-index` (PK=`estado`, SK=`ultima_actividad`) en v1.2. La Lambda realiza tres Queries separadas (una por cada estado: `"activo"`, `"provisionando"`, `"fallido"`) porque DynamoDB no soporta `IN` en partition key de `KeyConditionExpression`.
- **Estado:** `Corregido documentalmente`
- **Riesgo residual:** La consulta con tres Queries separadas es correcta, pero el volumen de lotes por página debe ajustarse con el parámetro `Limit` para no procesar demasiados en una sola invocación de 60 s. Validar en T3.2.
- **Responsable de validación:** LC

---

### A-02 — Presigned PUT de S3 no soporta Content-Length-Range
- **Severidad:** Alta
- **Documentos afectados:** design.md v1.0–v1.1, requirements.md NF2
- **Descripción:** AWS S3 presigned PUT URLs no soportan la condición `Content-Length-Range`. Esa condición solo funciona con presigned POST (`CreatePresignedPost`).
- **Corrección:** se adoptó presigned POST en v1.2. La respuesta del backend incluye `{ url, fields }`. El frontend construye `FormData` con los `fields` y el Blob. CORS del bucket actualizado para permitir `POST`.
- **Estado:** `Corregido documentalmente`
- **Riesgo residual:** La prueba real del flujo presigned POST desde navegador (Chrome Android y Safari iOS) debe hacerse en T3.6.
- **Responsable de validación:** JB

---

### A-03 — TransactWriteItems no soporta lotes de 500 elementos
- **Severidad:** Alta
- **Documentos afectados:** design.md v1.1
- **Descripción:** DynamoDB `TransactWriteItems` tiene límite de 100 acciones y 4 MB. Un lote de 500 requeriría 1.001 operaciones.
- **Corrección en v1.2:** estrategia de dos fases con estado `"fallido"`. En v1.3 se añadió bloqueo atómico (`active_batch_id`) y estado `"provisionando"`. La transacción única se usa solo para lotes ≤ 49 (máx 100 acciones: 1 Lote + 1 Usuario + 49 Asignaciones + 49 Lexico = 100 exactas para N=49).
- **Estado:** `Corregido documentalmente`
- **Riesgo residual:** La estrategia de dos fases para lotes > 49 es compleja. Los tests de concurrencia y fallo simulado en T3.1 son críticos. Verificar que el campo `palabras_adquiridas` en `Lotes` se actualiza correctamente para que batch-cleanup libere solo las reservas realmente adquiridas.
- **Responsable de validación:** LC

---

### A-04 — GET /review/next sin reintento ante race condition de reserva
- **Severidad:** Media
- **Documentos afectados:** design.md v1.1
- **Descripción:** cuando dos revisores solicitan simultáneamente, el `UpdateItem` condicional de uno falla. El flujo original no documentaba qué hace la Lambda.
- **Corrección:** reintenta con la siguiente muestra candidata hasta 3 veces antes de retornar 204. La condición del `UpdateItem` incluye `estado_revision = "pendiente"` para no reservar una muestra ya revisada desde que fue leída del GSI (consistencia eventual).
- **Estado:** `Corregido documentalmente`

---

### A-05 — POST /reviews no verificaba la identidad del revisor propietario
- **Severidad:** Alta
- **Documentos afectados:** design.md v1.1
- **Descripción:** `en_revision_hasta` solo guardaba la fecha de expiración. Dos revisores con ventanas solapadas podían procesar la misma muestra.
- **Corrección:** se añadió `en_revision_por` (Speaker_UUID del revisor). `POST /reviews` verifica tanto la expiración como la identidad. La condición del `UpdateItem` de reserva incluye `estado_revision = "pendiente"`.
- **Estado:** `Corregido documentalmente`

---

### A-06 — Idempotencia con Query GSI + PutItem no es atómica
- **Severidad:** Alta
- **Documentos afectados:** design.md v1.0–v1.1
- **Descripción:** Query en GSI seguida de PutItem no es atómica. Dos peticiones simultáneas con la misma clave pueden crear duplicados.
- **Corrección:** tabla `Idempotency` dedicada con `PutItem` condicional atómico (`attribute_not_exists(idempotency_key)`). Se añadió `request_hash` para detectar reutilización de clave con contenido diferente. TTL en atributo numérico `expires_at` (Unix epoch seconds — DynamoDB TTL requiere tipo N).
- **Estado:** `Corregido documentalmente`
- **Riesgo residual:** La creación del registro de idempotencia y de la respuesta deben ser parte de la misma transacción atómica. No operar dos veces sobre el mismo ítem dentro de una transacción. Validar en T3.3.
- **Responsable de validación:** LC

---

### A-07 — UsersFunction usaba Scan para filtrar por estado_verificacion
- **Severidad:** Baja
- **Documentos afectados:** design.md v1.1
- **Descripción:** filtrar colaboradores por `estado_verificacion` requería Scan completo de `Usuarios`.
- **Corrección:** se añadió GSI `estado_verificacion-index` en `Usuarios`. `UsersFunction` usa Query sobre este GSI cuando filtra.
- **Estado:** `Corregido documentalmente`

---

### A-08 — Métricas requerían join entre tablas
- **Severidad:** Media
- **Documentos afectados:** design.md v1.1
- **Descripción:** los desgloses por variante dialectal, categoría y tipo requerían combinar `Respuestas` con `Usuarios` y `Lexico_Base`. DynamoDB no soporta joins.
- **Corrección:** se desnormalizaron `variante_dialectal`, `tipo` y `categoria` en `Respuestas` al momento de guardar. `MetricsFunction` y `ExportFunction` operan solo sobre `Respuestas`.
- **Estado:** `Corregido documentalmente`

---

### A-09 — PUT /admin/users usaba campo inexistente
- **Severidad:** Media
- **Documentos afectados:** design.md v1.1
- **Descripción:** el body `{ "estado": "suspendido" }` referenciaba un campo que no existe en `Usuarios`.
- **Corrección:** se separaron dos campos independientes: `estado_verificacion` (`"nuevo"` | `"verificado"`) y `estado_cuenta` (`"activo"` | `"suspendido"`). El endpoint acepta cada uno por separado.
- **Estado:** `Corregido documentalmente`

---

### A-10 — Contradicción entre F2.4 (lote parcial) y POST /batches (error 400)
- **Severidad:** Alta (contradicción entre documentos)
- **Documentos afectados:** requirements.md v1.2, design.md v1.2
- **Descripción:** requirements.md decía que el sistema crea un lote parcial si hay menos elementos que los solicitados. design.md retornaba error 400 en el mismo caso.
- **Corrección:** comportamiento unificado en v1.3 y v1.4: si hay entre 1 y N-1 elementos disponibles, se crea un lote parcial con `partial: true`. Solo si hay 0 elementos se retorna error 400.
- **Estado:** `Corregido documentalmente`

---

### A-11 — respuesta_id generado en backend pero necesario antes de la subida de audio
- **Severidad:** Alta (error de secuencia)
- **Documentos afectados:** design.md v1.2 §3.5, §4.3
- **Descripción:** el diseño v1.2 indicaba que el backend genera el `respuesta_id` al guardar en `POST /responses`. Sin embargo, `POST /audio-upload-url` necesita ese mismo ID para construir la clave S3, y se ejecuta antes.
- **Corrección:** en v1.3+ el frontend genera el `respuesta_id` como UUID v4 antes de solicitar la presigned POST. Lo persiste en `localStorage`. El backend valida que sea UUID v4 válido.
- **Estado:** `Corregido documentalmente`

---

### A-12 — sessionStorage insuficiente para supervivencia al cierre del navegador
- **Severidad:** Media
- **Documentos afectados:** design.md v1.2 §6.3, requirements.md v1.2 F4.4
- **Descripción:** `sessionStorage` se borra al cerrar la pestaña. Las claves de idempotencia, el `respuesta_id` y los borradores se perderían.
- **Corrección:** se usa `localStorage` para claves de idempotencia, `respuesta_id` y borradores de texto. Para el Blob de audio se recomienda IndexedDB si el navegador lo soporta.
- **Estado:** `Corregido documentalmente`

---

### A-13 — Runtime Node.js — versión incorrecta en documentación v1.4 inicial
- **Severidad:** Alta
- **Documentos afectados:** design.md v1.4, PRD.md v1.4, requirements.md v1.4, tasks.md v1.4
- **Descripción:** la primera versión de v1.4 afirmaba incorrectamente que Node.js 26 no existe en diciembre de 2026. Node.js 26 fue lanzado en mayo de 2026 y entró en LTS en octubre de 2026. AWS Lambda documenta el runtime `nodejs26.x`.
- **Corrección:** se restauró `nodejs26.x` como runtime propuesto en todos los documentos. El repositorio actualmente usa `nodejs22.x` y deberá actualizarse.
- **Estado:** `Corregido documentalmente`
- **Riesgo residual:** La disponibilidad real de `nodejs26.x` en AWS Lambda us-east-2 y la compatibilidad de las herramientas de build (esbuild, ts-jest, `@types/node`) deben verificarse en T0.3 antes de cualquier código.
- **Responsable de validación:** SC + LC

---

### A-14 — Secreto de Google OAuth — SSM SecureString incompatible con SAM
- **Severidad:** Alta (arquitectura de seguridad)
- **Documentos afectados:** design.md v1.2 §8.1
- **Descripción:** CloudFormation no soporta referencias SSM SecureString en la propiedad `ProviderDetails` de `AWS::Cognito::UserPoolIdentityProvider`.
- **Corrección:** se adoptó un script post-despliegue `scripts/configure-google-idp.sh` que lee el secreto de SSM y llama a `aws cognito-idp update-identity-provider`. El secreto nunca aparece en el template SAM ni en los logs de CloudFormation.
- **Estado:** `Corregido documentalmente`
- **Riesgo residual:** El script debe probarse en un entorno real antes de la Entrega 2 (T1.1b).
- **Responsable de validación:** SC

---

### A-15 — ExportFunction con timeout de 30 s y sin flujo asíncrono
- **Severidad:** Alta
- **Documentos afectados:** design.md v1.2 §4.6, §8.1
- **Descripción:** para un dataset de 100.000 registros, una Lambda no puede completar en 30 s. El diseño original tampoco contemplaba multipart upload real.
- **Corrección:** flujo asíncrono con SQS en v1.3+. `POST /admin/export` inicia un job y retorna 202. La Lambda procesa el evento SQS paginando DynamoDB y escribiendo por partes a S3 (multipart upload). Estado del job en `exports/jobs/{job_id}.json`. `ExportFunction` timeout = 300 s. SQS `VisibilityTimeout` = 360 s (mayor que el timeout Lambda). La Lambda debe ser idempotente porque SQS puede entregar el mensaje más de una vez.
- **Estado:** `Corregido documentalmente`
- **Riesgo residual:** Validar que 300 s es suficiente para 100.000 registros paginando DynamoDB y escribiendo por partes a S3 en T6.2.
- **Responsable de validación:** LC

---

### A-16 — F9 (asignación ponderada P1) creaba dependencia en flujo P0
- **Severidad:** Media
- **Documentos afectados:** requirements.md v1.2, design.md v1.2, tasks.md v1.2
- **Descripción:** el diseño y el backlog usaban la fórmula de peso de F9 en la creación de lotes P0. F9 es P1.
- **Corrección:** se separaron explícitamente: las reglas de cobertura (N_obj, N_máx, exclusión de saturados) son P0 y forman parte de F2. La selección probabilística ponderada (F9.2) es P1. Durante el MVP se usa selección priorizando menor cobertura con desempate aleatorio.
- **Estado:** `Corregido documentalmente`

---

### A-17 — Contadores de verificación insuficientes para las primeras 20 respuestas
- **Severidad:** Media
- **Documentos afectados:** design.md v1.2 §5.4, requirements.md v1.2 F10
- **Descripción:** usar `total_aprobados` acumulado para evaluar la verificación es incorrecto porque puede cambiar con re-revisiones posteriores.
- **Corrección:** se añadieron dos campos específicos en `Usuarios`: `primeras_revisiones_completadas` y `primeras_aprobadas`. Solo se incrementan para las primeras 20 y nunca se decrementan.
- **Estado:** `Corregido documentalmente`

---

### A-18 — estado_verificacion mezclaba verificación y estado de cuenta
- **Severidad:** Media
- **Documentos afectados:** design.md v1.2, requirements.md v1.2 F10, PUT /admin/users
- **Descripción:** `estado_verificacion: "suspendido"` mezclaba dos semánticas distintas.
- **Corrección:** dos campos separados: `estado_verificacion` (`"nuevo"` | `"verificado"`) y `estado_cuenta` (`"activo"` | `"suspendido"`). `PUT /admin/users` acepta cada uno por separado. Suspender conserva la verificación.
- **Estado:** `Corregido documentalmente`

---

### A-19 — Reservas se liberaban solo al completar el lote completo
- **Severidad:** Media
- **Documentos afectados:** design.md v1.2 §4.3, §5.5
- **Descripción:** para un lote de 500 tarjetas, una reserva del elemento 1 permanecía activa hasta completar la tarjeta 500.
- **Corrección:** cada `POST /responses` libera la reserva del elemento de esa tarjeta en la misma transacción: `UpdateItem` en `Asignaciones` cambia estado `"asignada"` → `"respondida"` o `"saltada"`, y `UpdateItem` en `Lexico_Base` decrementa `reservas_activas`. El elemento vuelve a estar disponible para otros colaboradores en cuanto se guarda la tarjeta.
- **Estado:** `Corregido documentalmente`

---

### A-20 — Estimación de costos inconsistente con el escenario real
- **Severidad:** Baja
- **Documentos afectados:** design.md v1.2 §10
- **Descripción:** la estimación indicaba "< USD 5/mes" como total, pero el almacenamiento de 50.000 audios de 1–5 MB puede costar USD 1.15–5.75 mensuales por almacenamiento solo, sin contar solicitudes ni transferencia.
- **Corrección:** se crearon tres escenarios (desarrollo, 50.000 respuestas, 100.000 respuestas) con desglose por servicio. El escenario de 100.000 respuestas puede llegar a USD 7–17 dependiendo del tamaño de los audios. Se aclaró que AWS Budgets alerta pero no bloquea automáticamente el consumo.
- **Estado:** `Corregido documentalmente`

---

### A-21 — batch-cleanup usaba IN en partition key de DynamoDB (inválido)
- **Severidad:** Alta
- **Documentos afectados:** design.md v1.3 §5.5, tasks.md v1.3 T3.2
- **Descripción:** el flujo documentado en v1.3 usaba `estado IN ["activo", "provisionando", "fallido"]` en la `KeyConditionExpression`. DynamoDB no soporta `IN` en la partition key de una Query.
- **Corrección:** tres Queries separadas en el GSI `estado-ultima_actividad-index`, una para cada valor de estado.
- **Estado:** `Corregido documentalmente`

---

### A-22 — Métricas de colaboradores activos usaban inicio del día en lugar de ventana deslizante
- **Severidad:** Baja
- **Documentos afectados:** design.md v1.3 §4.6, tasks.md v1.3 T6.1
- **Descripción:** el diseño calculaba colaboradores activos con `timestamp >= inicio_de_hoy` (UTC), lo que da ventanas inconsistentes dependiendo de la hora de la consulta.
- **Corrección:** se usa `timestamp >= (ahora - 24h)` donde `ahora` es el momento de la solicitud. Ventana deslizante real de 24 horas.
- **Estado:** `Corregido documentalmente`

---

### A-23 — Búsqueda por frase en F8 eliminada silenciosamente en v1.3
- **Severidad:** Media
- **Documentos afectados:** requirements.md v1.3, PRD original v1.0
- **Descripción:** el PRD original v1.0 incluía búsqueda por frase en F8 (Historial de revisiones). Esta funcionalidad desapareció de requirements.md v1.3 sin justificación documentada.
- **Corrección:** recuperada como F8.2 en requirements.md v1.4. Implementada con `FilterExpression contains(texto_es, :frase)` sobre los resultados del GSI. Se documenta la limitación de rendimiento para datasets grandes.
- **Estado:** `Corregido documentalmente`

---

### A-24 — F15 (notificaciones) perdió el caso de asignación de revisiones en v1.3
- **Severidad:** Baja
- **Documentos afectados:** requirements.md v1.3, PRD original v1.0
- **Descripción:** el PRD original v1.0 definía dos casos para F15: (1) aviso cuando se le asigna una revisión de sus respuestas, y (2) cuando queda verificado. La v1.3 solo conservó el caso 2.
- **Corrección:** recuperados los dos casos originales en PRD.md v1.4 y requirements.md v1.4.
- **Estado:** `Corregido documentalmente`

---

### A-25 — PRD.md v1.3 era esquelético (235 líneas, sin contexto del producto)
- **Severidad:** Alta
- **Documentos afectados:** PRD.md v1.3
- **Descripción:** el PRD v1.3 de 235 líneas no incluía descripción del producto, contexto de investigación, problema que resuelve, flujos del usuario, identidad visual, ni las 23 secciones del documento original. No era un PRD utilizable por el docente ni por Amta.
- **Corrección:** PRD.md v1.4 reconstruido con todas las secciones del documento original: descripción, contexto, problema, objetivos, producto de datos, roles, funcionalidades F1–F15, criterios, flujos, pantallas, arquitectura, modelo de datos, tecnologías, NF, privacidad, alcance, entregas, criterios de éxito, decisiones, historial.
- **Estado:** `Corregido documentalmente`

---

### A-26 — Tarea explícita de inicialización SAM ausente en tasks.md v1.3
- **Severidad:** Alta
- **Documentos afectados:** tasks.md v1.3
- **Descripción:** no existía una tarea explícita para que SC cree el esqueleto del `template.yaml` de Aru desde cero. El `template.yaml` actual es el Hello World de SAM. Sin esta tarea, las demás tareas de infraestructura no tienen base sobre la que construir.
- **Corrección:** añadida T0.5 «Inicialización del proyecto AWS SAM» como tarea P0 bloqueante, responsabilidad exclusiva de SC.
- **Estado:** `Corregido documentalmente`

---

### A-27 — SQS VisibilityTimeout incoherente con timeout de ExportFunction
- **Severidad:** Media
- **Documentos afectados:** design.md v1.3 §2.6, tasks.md v1.3 T1.6 y T6.2
- **Descripción:** no se especificaba que el `VisibilityTimeout` de SQS debe ser mayor que el timeout de la Lambda que procesa los mensajes. Si la Lambda tarda 300 s y el VisibilityTimeout es menor, el mensaje vuelve a la cola y se procesa dos veces.
- **Corrección:** `ExportQueue` con `VisibilityTimeout: 360 s` (> 300 s del timeout de ExportFunction). La Lambda de exportación debe ser idempotente porque SQS puede entregar el mensaje más de una vez.
- **Estado:** `Corregido documentalmente`

---

### A-28 — Smoke test en T7.3 usaba lote de 5 tarjetas (tamaño inválido)
- **Severidad:** Baja
- **Documentos afectados:** tasks.md v1.3 T7.3
- **Descripción:** el smoke test especificaba "un lote de 5 tarjetas", pero los tamaños válidos son 10, 20, 50, 100 y 500.
- **Corrección:** corregido a "un lote de 10 tarjetas (tamaño mínimo válido)".
- **Estado:** `Corregido documentalmente`

---

### A-29 — Despliegue de producción bloqueado por tareas P1 no completadas
- **Severidad:** Media
- **Documentos afectados:** tasks.md v1.3 T7.3
- **Descripción:** T7.3 dependía implícitamente de todas las tareas anteriores incluyendo P1, lo que bloqueaba el despliegue de producción si el dashboard o el historial no estaban listos.
- **Corrección:** T7.3 depende explícitamente solo de las tareas P0. El smoke test no requiere dashboard ni historial completo.
- **Estado:** `Corregido documentalmente`

---

### A-30 — Escaneo de secretos en T7.1 limitado a prefijo "AKIA"
- **Severidad:** Baja
- **Documentos afectados:** tasks.md v1.3 T7.1
- **Descripción:** el criterio de aceptación de T7.1 usaba `git log --all -S "AKIA"` para detectar secretos. Las claves AWS pueden tener otros prefijos, y los secretos incluyen client_secrets, passwords y private keys.
- **Corrección:** escaneo ampliado: `git log --all -p | grep -iE "(AKIA|SECRET|PASSWORD|CLIENT_SECRET|private_key)" | grep -v "\.example"`.
- **Estado:** `Corregido documentalmente`

---

## 5. Contradicciones resueltas

| Contradicción | Documentos | Resolución |
|---------------|-----------|------------|
| F2.4 lote parcial vs error 400 en POST /batches | req v1.2 / design v1.2 | Lote parcial con `partial: true`. Resuelto en A-10. |
| `respuesta_id` generado en backend vs necesario antes de la subida | design v1.2 | Frontend genera UUID v4. Resuelto en A-11. |
| Node.js 22.x vs 26.x | docs v1.4 (primera versión) | Restaurado Node.js 26.x (Active LTS). Resuelto en A-13. |
| F9 P1 usada en flujo P0 | req v1.2 / tasks v1.2 | Reglas de cobertura son P0; selección ponderada es P1. Resuelto en A-16. |
| `estado_verificacion: "suspendido"` mezclaba semánticas | design v1.2 / req v1.2 | Dos campos separados. Resuelto en A-18. |
| `IN` en partition key de KeyConditionExpression | design v1.3 | Tres Queries separadas. Resuelto en A-21. |
| Inicio del día vs ventana deslizante de 24 h | design v1.3 | Ventana deslizante real. Resuelto en A-22. |

---

## 6. Decisiones pendientes

| ID | Tema | Responsable | Propuesta | Bloquea |
|----|------|-------------|-----------|---------|
| DP-1 | Runtime Node.js 26.x — disponible en Lambda, lanzado mayo 2026, Active LTS oct 2026. El repositorio usaba 22.x. | SC | **RESUELTO (T0.3)** — `template.yaml` actualizado a `nodejs26.x`; `sam validate --lint`, `sam build` y `sam local invoke` con la imagen `nodejs26` pasan. | — |
| DP-2 | Texto del consentimiento con remuneración voluntaria | Docente | Validar antes de Entrega 2 | T1.1a |
| DP-3 | Valores N_objetivo=3, N_máx=5, α=1 | Equipo | Propuestos. Ajustar según cobertura real. | T3.1 |
| DP-4 | Plazo de liberación de reservas = 72 h | Equipo | 72 horas sin actividad | T3.2 |
| DP-5 | Umbral de verificación = 18/20 (90 %) | Equipo | Propuesto | T4.1 |
| DP-6 | Duración de reserva en auditoría = 10 min | Equipo | Propuesto | T4.1 |
| DP-7 | HeadObject antes de guardar respuesta | — | **RESUELTO** — se usa HeadObject | T3.3 |
| DP-8 | Aprobación automática para colaboradores verificados | Equipo (antes de activar en producción) | Lambda `responses` establece estado directamente; crea registro en `Revisiones` con `tipo_revision: "automatica"` | T4.1, T3.3 |
| DP-9 | Licencia de publicación del corpus | Amta + equipo legal | CC-BY 4.0 o CC0 | Exportación + pantalla 06 |
| DP-10 | Nombre definitivo «Aru» | Amta + hablante aymara | Provisional | Pantalla 01 |
| DP-11 | Fecha de Entrega 4 | Equipo + docente | 7 enero 2027 | Planificación |
| DP-12 | Alojamiento del frontend | Equipo + Amta AI | **RESUELTO (11-dic-2026):** Cloudflare Pages (antes: Amplify preferido) | T1.1a, T7.3 |
| DP-13 | Tailwind CSS vs CSS modules | JB | Tailwind (preferido) | T0.1 |

---

## 7. Validaciones técnicas pendientes durante la implementación

| ID | Validación | Responsable | Tarea |
|----|-----------|-------------|-------|
| VT-1 | `nodejs26.x` disponible en AWS Lambda us-east-2 y compatible con esbuild, ts-jest y `@types/node` | SC + LC | T0.3 — validado en local; falta confirmar en AWS al desplegar |
| VT-2 | TransactWriteItems para lotes ≤ 49: verificar que 2+2×49=100 acciones no excede el límite y que el agregado de 4 MB se respeta | LC | T3.1 |
| VT-3 | Bloqueo atómico por usuario (`active_batch_id`): dos peticiones paralelas del mismo usuario no crean dos lotes activos | LC | T3.1 (test de concurrencia) |
| VT-4 | Presigned POST (`CreatePresignedPost`) funciona desde Chrome Android y Safari iOS sin errores CORS | JB + SC | T3.6 |
| VT-5 | `HeadObject` funciona correctamente desde `ResponsesFunction` con los permisos IAM definidos (`s3:GetObject`) | LC | T3.3 |
| VT-6 | Script `configure-google-idp.sh` configura el Identity Provider correctamente y el login con Google produce token con `cognito:groups` | SC | T1.1b |
| VT-7 | `ExportFunction` procesa 100.000 registros paginando DynamoDB sin agotar memoria ni timeout (300 s) | LC | T6.2 |
| VT-8 | `batch-cleanup` libera exactamente las asignaciones en estado `"asignada"` y no las ya respondidas/saltadas | LC | T3.2 (test de idempotencia) |
| VT-9 | Tabla `Idempotency` con TTL en `expires_at` (entero Unix epoch) expira correctamente. DynamoDB TTL es asíncrono y no debe usarse para control de concurrencia. | LC | T2.1, T3.3 |
| VT-10 | La liberación de reserva individual en `POST /responses` no produce condiciones de carrera con `batch-cleanup` | LC | T3.3, T3.2 |
| VT-11 | La condición `estado_revision = "pendiente"` en el `UpdateItem` de reserva en `GET /review/next` impide reservar una muestra ya revisada | LC | T4.1 |
| VT-12 | SQS `VisibilityTimeout` = 360 s garantiza que la Lambda de exportación (timeout 300 s) no vea mensajes duplicados en condiciones normales | SC + LC | T1.6, T6.2 |

---

## 8. Verificación cruzada de los cinco documentos

### Cobertura de requisitos P0

| Requisito | PRD | Requirements | Design | Tasks |
|-----------|-----|-------------|--------|-------|
| F1 Autenticación | ✓ §7 | ✓ §1 F1 | ✓ §2.1, §4.1 | ✓ T0.5, T1.1a, T1.1b, T2.2, T3.4 |
| F2 Lotes | ✓ §7 | ✓ §1 F2 | ✓ §4.2, §5.2 | ✓ T3.1, T3.2 |
| F3 Tarjeta | ✓ §7 | ✓ §1 F3 | ✓ §6.3 | ✓ T3.5, T3.6 |
| F4 Guardado | ✓ §7 | ✓ §1 F4 | ✓ §4.3, §5.2 | ✓ T2.3, T3.3, T3.5, T3.6 |
| F5 Banco | ✓ §7 | ✓ §1 F5 | ✓ §4.4 | ✓ T2.4, T5.1 |
| F6 Auditoría | ✓ §7 | ✓ §1 F6 | ✓ §4.5, §5.3 | ✓ T4.1, T4.2 |
| F7 Exportación | ✓ §7 | ✓ §1 F7 | ✓ §4.7 | ✓ T6.2, T6.3 |

### Cobertura de requisitos P1

| Requisito | PRD | Requirements | Design | Tasks |
|-----------|-----|-------------|--------|-------|
| F8 Historial | ✓ §8 | ✓ §2 F8 | ✓ §4.5 GET /reviews | ✓ T4.1, T4.3 |
| F9 Asignación ponderada | ✓ §8 | ✓ §2 F9 | ✓ §4.2 | ✓ T3.1 |
| F10 Verificado | ✓ §8 | ✓ §2 F10 | ✓ §4.8, §5.4 | ✓ T4.1, T2.5, T5.2 |
| F11 Dashboard | ✓ §8 | ✓ §2 F11 | ✓ §4.6 | ✓ T6.1, T6.4 |

### Consistencia de componentes clave

| Componente | design.md | tasks.md | Consistente |
|-----------|-----------|----------|-------------|
| 10 Lambdas | §8.1 lista las 10 | T2.2–T2.5, T3.1–T3.3, T4.1, T6.1–T6.2 | ✓ |
| 7 tablas DynamoDB | §3 define las 7 | T1.2 | ✓ |
| GSI Lotes (dos) | `user_id-estado-index`, `estado-ultima_actividad-index` | T1.2, T3.1, T3.2 | ✓ |
| IdempotencyTable TTL en N | §3.7 `expires_at` tipo N | T2.1 (lib/idempotency.ts) | ✓ |
| Presigned POST | §2.5 flujo de subida | T2.3, T3.6 | ✓ |
| SQS VisibilityTimeout | §2.6 1800 s (corregido) | T1.6 (corregido) | ✓ |
| Batch-cleanup tres Queries | §5.5 | T3.2 | ✓ |
| Búsqueda por frase | §4.5 GET /reviews | T4.1 | ✓ |
| T0.5 inicialización SAM | — | T0.5 | ✓ |
| DP-1 Node.js 26.x | §11 DP-1 | T0.3 | ✓ |

---

## 4b. Hallazgos adicionales — revisión final v1.4

### A-31 — Idempotencia de POST /responses no era atómica
- **Severidad:** Alta
- **Descripción:** Un `PutItem` condicional en `Idempotency` seguido de operaciones separadas en `Respuestas`, `Lotes`, `Asignaciones`, `Lexico_Base` y `Usuarios` no es atómico. Un fallo entre el primer `PutItem` y los siguientes deja una clave registrada sin respuesta, impidiendo reintentar.
- **Corrección:** toda la operación usa una única `TransactWriteItems` con 6 acciones (normal) u 8 (con DP-8 aprobado). La condición `attribute_not_exists(idempotency_key)` dentro de la transacción es la garantía real. Si la transacción falla en una acción que no sea idempotencia, la clave no queda registrada y el cliente puede reintentar.
- **Estado:** `Corregido documentalmente` — VT-9 actualizado.
- **Responsable de validación:** LC (T3.3)

### A-32 — Compensación de lotes no era atómica entre Asignaciones y Lexico_Base
- **Severidad:** Alta
- **Descripción:** El batch-cleanup actualizaba Asignaciones y Lexico_Base en operaciones separadas. Un fallo entre ambas podía dejar una asignación liberada pero su reserva sin decrementar (o viceversa).
- **Corrección:** se usa `TransactWriteItems` con dos acciones por par: cambio de estado en Asignaciones (condición `estado = "asignada"`) y decremento en Lexico_Base (condición `reservas_activas >= 1`). El `active_batch_id` del usuario se limpia solo después de completar todas las compensaciones.
- **Estado:** `Corregido documentalmente`
- **Responsable de validación:** LC (T3.2)

### A-33 — Contadores de verificación no identificaban las primeras 20 respuestas
- **Severidad:** Alta
- **Descripción:** La condición `primeras_revisiones_completadas < 20` en `POST /reviews` no garantizaba que la respuesta revisada fuera de las primeras 20 del colaborador. Las re-revisiones podían incrementar el contador dos veces.
- **Corrección:** se añaden tres campos: `orden_colaborador` y `ciclo_verificacion` en `Respuestas`, y `orden_verificacion_ciclo` en `Usuarios`. El campo `contada_en_verificacion` en `Respuestas` evita el doble conteo mediante `UpdateItem` condicional.
- **Estado:** `Corregido documentalmente`
- **Responsable de validación:** LC (T4.1)

### A-34 — `texto_es` ausente en Revisiones impedía la búsqueda por frase
- **Severidad:** Media
- **Descripción:** §4.5 usaba `contains(texto_es, :frase)` en `GET /reviews`, pero la tabla `Revisiones` no tenía el campo `texto_es` ni los GSIs proyectaban ese atributo.
- **Corrección:** `texto_es` desnormalizado en `Revisiones` al crear el registro. Los GSIs `revisor_id-fecha-index` y `respuesta_id-fecha-index` usan proyección `ALL`.
- **Estado:** `Corregido documentalmente`

### A-35 — Consulta de colaboradores activos inválida en DynamoDB
- **Severidad:** Alta
- **Descripción:** §4.6 y T6.1 usaban `Query` con `timestamp >= (ahora - 24h)` en el GSI `estado_revision-timestamp-index`. Este GSI tiene `estado_revision` como PK y `timestamp` como SK. No se puede consultar el SK sin especificar el PK. Una Query con solo condición de SK no es válida.
- **Corrección:** tres Queries separadas (una por cada valor de `estado_revision`: `"pendiente"`, `"aprobada"`, `"rechazada"`), cada una con `KeyConditionExpression: estado_revision = :e AND timestamp >= :t`. Los `speaker_uuid` se acumulan y deduplicан entre las tres.
- **Estado:** `Corregido documentalmente`
- **Responsable de validación:** LC (T6.1)

### A-36 — Exportación no era reanudable y la URL de descarga podía quedar obsoleta
- **Severidad:** Alta
- **Descripción:** §4.7 describía el procesamiento como una única ejecución de Lambda (300 s), sin checkpoints ni mecanismo de continuación. Para 100.000 registros esto podía no ser suficiente. Además, la URL presigned GET se almacenaba en el job state, lo que la hacía inaccesible después de 1 hora.
- **Corrección:** procesamiento reanudable por lotes de 10.000 registros con checkpoints (`last_evaluated_key`, `upload_id`, `parts`) en el job state. La Lambda encola un mensaje de continuación cuando quedan más registros. `GET /admin/export/{job_id}` genera una nueva presigned GET URL en el momento de la consulta; solo se almacena la `s3_key`.
- **Estado:** `Corregido documentalmente`
- **Responsable de validación:** LC (T6.2)

### A-37 — API de Amplify v5 usada en un stack v6
- **Severidad:** Media
- **Descripción:** §2.1 y §5.1 usaban `Auth.currentAuthenticatedUser({ bypassCache: true })`, que es la API de Amplify v4/v5. El stack usa `@aws-amplify/auth` v6 cuya API es distinta.
- **Corrección:** reemplazado por `fetchAuthSession({ forceRefresh: true })` importado de `aws-amplify/auth`.
- **Estado:** `Corregido documentalmente`
- **Responsable de validación:** JB (T3.4)

### A-38 — DP-8 descrito como activo cuando es una decisión pendiente
- **Severidad:** Media
- **Descripción:** §4.3 describía la aprobación automática para colaboradores verificados como si fuera el comportamiento por defecto, usando `muestreo_contador % 10 == 1`. DP-8 todavía está pendiente de aprobación del equipo.
- **Corrección:** la aprobación automática está deshabilitada por defecto (`ENABLE_AUTO_APPROVE=false`). Solo se activa cuando DP-8 esté aprobado y se configure la variable de entorno. Las acciones 7 y 8 de la `TransactWriteItems` solo se incluyen con DP-8 habilitado.
- **Estado:** `Corregido documentalmente`

---

## 10. Validaciones técnicas actualizadas

| ID | Validación | Estado |
|----|-----------|--------|
| VT-1 | `nodejs26.x` disponible en Lambda us-east-2 y compatible con esbuild/ts-jest | `Validado` (T0.3 + despliegue §13): `sam validate --lint`, `sam build`, `sam local invoke` y despliegue real de `aru-dev` en `us-east-2`. |
| VT-2 | TransactWriteItems ≤ 100 acciones y ≤ 4 MB para lotes de 49 | `Pendiente de validación técnica` (T3.1) |
| VT-3 | Bloqueo atómico por usuario: dos peticiones paralelas → un solo lote | `Pendiente de validación técnica` (T3.1) |
| VT-4 | Presigned POST funciona desde Chrome Android y Safari iOS | `Pendiente de validación técnica` (T3.6) |
| VT-5 | HeadObject con permisos IAM correctos | `Pendiente de validación técnica` (T3.3) |
| VT-6 | Script `configure-google-idp.sh` configura IdP y token incluye grupos | `Pendiente de validación técnica` (T1.1b) |
| VT-7 | ExportFunction procesa 100.000 registros con procesamiento reanudable | `Validado en local` (T6.2): checkpoint, continuación, cabecera única y partes ≥ 5 MiB (salvo la última) en pruebas; falta ejecución de 100k en AWS. |
| VT-8 | batch-cleanup solo libera asignaciones en estado `"asignada"` | `Pendiente de validación técnica` (T3.2) |
| VT-9 | TransactWriteItems en `POST /responses` es atómica (incluye idempotencia y respuesta) | `Pendiente de validación técnica` (T3.3) |
| VT-10 | Liberación de reserva en `POST /responses` no produce carreras con batch-cleanup | `Pendiente de validación técnica` (T3.3, T3.2) |
| VT-11 | Condición `estado_revision = "pendiente"` en `GET /review/next` impide reservar muestra ya revisada | `Pendiente de validación técnica` (T4.1) |
| VT-12 | SQS VisibilityTimeout = 1800 s suficiente para ExportFunction de 300 s | `Pendiente de validación técnica` (T1.6, T6.2) |
| VT-13 | `fetchAuthSession({ forceRefresh: true })` funciona en Amplify v6 para renovar claims de grupo | `Pendiente de validación técnica` (T3.4) |
| VT-14 | Tres Queries separadas en T6.1 correctas para colaboradores activos en 24 h | `Validado en local` (T6.1): las 3 Queries incluyen `timestamp >= :desde`; falta despliegue real. |

---

## 11. Registro de implementación y validación de tareas T0–T6

Esta sección registra las decisiones técnicas, implementaciones y evidencias de validación de las tareas desarrolladas en las distintas fases del proyecto. Incluye los avances de infraestructura, autenticación, persistencia, funciones Lambda, API, seguridad y monitoreo. Se documentan tanto las pruebas realizadas localmente como las actividades que requieren despliegue para su validación en AWS. Esta sección complementa, sin sustituir, el historial de auditoría anterior.

> Las cifras de pruebas y algunos estados de cada fila corresponden al momento de esa tarea. El total vigente del repositorio es **183 pruebas backend** y **61 pruebas frontend**. El estado actual de despliegue AWS, administrador, S3, exportación y pendientes está en §13.

| Tarea | Decisión / resultado | Evidencia |
|-------|----------------------|-----------|
| T0.1 | Se mantiene la ruta canónica `plataforma_Amta/frontend/` (design.md §6.1) para no romper el trabajo existente. La estructura interna `src/` sigue la convención del diseño; las carpetas de `features`, `hooks` y `components` que pertenecen a tareas posteriores se crearán en su propia tarea. Frontend fijado a React `^18.3.1`, TypeScript `^5.9.3` y Vite `^5.4.21`. Se añadió `.gitignore` en la raíz. | `npm ci` (React 18.3.1, TS 5.9.3, Vite 5.4.21), `npm run lint`, `npm test` (41 pruebas) y `npm run build` sin errores. |
| T0.1 | **Compatibilidad con Node 26:** el global experimental `localStorage` de Node queda `undefined` sin `--localstorage-file` y tapa el de jsdom, lo que hacía fallar 8 tests con las dependencias correctas. Se añadió `src/test/setup.ts` (restaura el Storage de jsdom) y se registró en `vitest.config.ts`. | 41/41 tests, `npm run build` y `npm run lint` verdes en Node.js 26.7.0. |
| T0.1 | **DP-13 permanece pendiente:** JB no ha confirmado formalmente Tailwind. El frontend actual usa CSS plano; no se añadió Tailwind para no adelantar una decisión no confirmada. | Sin cambios de estilo en esta tarea. |
| T0.2 | Se crean `.env.example` en la raíz y en `plataforma_Amta/frontend/`, con todas las variables `VITE_*` sin valores reales. El README documenta la copia a `.env.local` y la generación con `scripts/load-env.sh` (T1.8). | `.env.local` queda cubierto por los `.gitignore`; `.env.example` no se ignora. |
| T0.3 | Runtime actualizado a `nodejs26.x` en `template.yaml` y `engines` de `backend/package.json` a `>=26.0.0`. DP-1 marcado como resuelto. | `sam validate --lint` pasa; `sam build` compila con runtime `nodejs26.x`; `sam local invoke` ejecuta la imagen `public.ecr.aws/lambda/nodejs:26-rapid-x86_64` y devuelve 200. |
| T0.3 | La validación se ejecutó en un host con Node.js 26.7.0. `sam local invoke` usa la imagen `public.ecr.aws/lambda/nodejs:26-rapid-x86_64`, ejecuta `HelloWorldFunction` y devuelve 200. La disponibilidad en la cuenta/región real de AWS se confirmará en el primer despliegue (no realizado). | VT-1 actualizado a «Validado en local». |
| T0.4 | `samconfig.toml` separa `aru-dev` (perfil por defecto) y `aru-prod` (`--config-env prod`), conforme a design.md §8.4. La tarea mencionaba `aru-prod` como `stack_name` por defecto, pero el diseño prohíbe usar producción durante el desarrollo; se prioriza el diseño. Se usan los `parameter_overrides` de §8.4. | `sam validate --lint` y `sam validate --lint --config-env prod` pasan. |
| T0.5 | `template.yaml` reemplazado por el esqueleto Aru con `Transform`, descripción, `Globals`, los cinco `Parameters` y los seis `Outputs` del diseño. Los valores de los outputs son placeholders que cada tarea T1.x reemplaza sin cambiar nombres ni estructura. | `sam validate --lint` pasa. |
| T0.5 | `backend/src/functions/` y `backend/src/lib/` ya existían por la implementación de T2.1; no se eliminó código. `hello-world/` y su función se conservan temporalmente como prueba de humo del runtime; se retirarán cuando exista la primera función real. | Estructura verificada en el repositorio. |
| T1.2 | Se añaden las 7 tablas de `design.md` §3 (`LexicoBaseTable`, `UsuariosTable`, `LotesTable`, `AsignacionesTable`, `RespuestasTable`, `RevisionesTable`, `IdempotencyTable`) con sus GSI, PK/SK y proyecciones exactas. Todas en `PAY_PER_REQUEST`; `IdempotencyTable` con TTL en `expires_at`. | `sam validate --lint` y `sam build` pasan; 7/7 tablas con `PAY_PER_REQUEST`; GSI contrastados uno a uno contra `design.md` §3. |
| T1.2 | **Desplegada en AWS de prueba.** Las 7 tablas se crearon en `aru-dev` (`us-east-2`) y el TTL de Idempotency está habilitado. | Evidencia AWS en §13. |
| T1.3 | `AudioBucket` con nombre `aru-audio-${AWS::AccountId}-${Environment}`, Block Public Access total, SSE-S3 (`AES256`), sin versionado y CORS `POST`/`GET` con `AllowedOrigins` parametrizado por `FrontendOrigin`. El output `AudioBucketName` pasa de placeholder a `!Ref AudioBucket`. | `sam validate --lint` pasa; configuración contrastada con `design.md` §2.5. |
| T1.3 | **Bucket desplegado y verificado.** Block Public Access 4/4, SSE-S3 y sin versionado. Falta la prueba autenticada de presigned POST desde navegador. | Evidencia AWS en §13. |
| T2.1 | Estructura `backend/src/{functions,lib}` y los ocho módulos de `lib/`: `types` (7 tablas), `errors`, `auth`, `validation`, `dynamo`, `s3` (presigned POST/GET + HeadObject), `idempotency` (PutItem condicional + `request_hash`) y `verification` (18/20 y muestreo 1/10). Incluye 6 suites con 60 pruebas. Se usa `jest.config.js` en lugar de `jest.config.ts` para no depender de `ts-node`. | `tsc -p src/tsconfig.json` sin errores y `npm test` con 60/60 pruebas en Node.js 26.7.0. |
| T2.1 | Integración con el esqueleto de T0.5: `s3.ts` lee `AUDIO_PRESIGNED_TTL_SECONDS`, variable que el template ya define en `Globals`. Las variables `TABLE_*` quedan pendientes hasta que T1.2 cree las tablas. | Nombres de variables contrastados contra `backend/template.yaml`. |
| T3.1 | `backend/src/functions/batches/{handler,service}.ts`. Creación con bloqueo atómico (`attribute_not_exists(active_batch_id) OR attribute_type(active_batch_id, :tipoNulo)`), lote ≤ 49 en una transacción y > 49 en bloques de 49. Selección por menor cobertura con desempate aleatorio; excluye asignaciones previas y elementos en `N_máx`. `LoteItem` gana `requested_size` para calcular `partial` (hueco de design.md §3.3). | `npm run typecheck` y `npm test` (86/86). Tests de lote parcial, 0 disponibles (400), concurrencia (409), 500 elementos (≤ 100 acciones por transacción) y fallo de fase 2 (lote `fallido`). |
| T3.1 | **Criterio corregido:** la aceptación decía que al fallar la fase 2 se limpia `active_batch_id`; se corrigió en `tasks.md` para que coincida con design.md §4.2 y T3.2: se conserva hasta que batch-cleanup compense. El lote queda `fallido` y el bloqueo se mantiene. | Texto actualizado; el test verifica que no se limpia. |
| T3.3 | `backend/src/functions/responses/{handler,service}.ts`. `TransactWriteItems` de 5–6 acciones: idempotencia condicional, respuesta, asignación, `reservas_activas`, avance/completado del lote y aportes/`active_batch_id`. `HeadObject` + prefijo `audios/{speaker_uuid}/`. DP-8 deshabilitado: todo `pendiente`. `orden_colaborador` y `ciclo_verificacion` se guardan. | Tests: replay por mismo body, 409 por body distinto, carrera resuelta por la condición de idempotencia, 500 en fallo no-idempotente, `HeadObject` 404 → 400, prefijo inválido → 400, suspendido → 403, última tarjeta limpia el bloqueo y DP-8. |
| T3.3 | **Contrato de respuesta:** design.md §2.2 describe un sobre `{data}`; design.md §4 y el frontend (`api.ts`) esperan el objeto directo. Se usa `jsonResponse` (directo) para no romper el frontend ya mergeado. | Tests de handler verifican 201/200/400/403 con body directo. |
| T3.2 | `backend/src/functions/batch-cleanup/{handler,service}.ts`. Tres Queries por estado en el GSI `estado-ultima_actividad-index` (activo/provisionando con corte de 72 h; fallido sin corte). Compensación por pares en transacciones de hasta 24 pares (48 acciones), con reintento par a par si un bloque se cancela. `active_batch_id` se limpia después de compensar. | `npm run typecheck` y `npm test` (94/94). Tests: 73 h → vencido, 71 h no toca, solo `asignada` se libera, idempotencia, `fallido` → `fallido_compensado`, fallo de compensación conserva el bloqueo y tres Queries separadas. |
| T3.2 | **Prueba de integración real:** se levantó DynamoDB Local y se ejecutó `sam local invoke BatchCleanupFunction` con un lote de 73 h. Resultado: `lotes_revisados: 1`, `vencidos: 1`, `reservas_liberadas: 2`, `errores: 0`; lote `vencido`, `active_batch_id` NULL, p1/p3 `liberada`, p2 `respondida` y reservas 0. La segunda invocación no encontró lotes (idempotencia). | Evidencia de ejecución local; las variables de endpoint se revirtieron del template. |
| T3.2 | **Orden de operaciones:** se compensa antes de marcar el lote y se limpia `active_batch_id` al final, para que un fallo a mitad no deje el lote fuera de las consultas ni al usuario bloqueado. Condición de Usuarios `active_batch_id = lote_id`. | Documentado; cumple la invariante de la aceptación. |
| T3.2 | `esbuild` se movió de `devDependencies` a `dependencies` en `backend/package.json` para que el builder de SAM lo encuentre al empaquetar. La función queda definida en `template.yaml`; la regla `BatchCleanupRule` es T1.7. | `sam validate --lint` y `sam build` pasan. |
| T3.1–T3.3 | Funciones Lambda implementadas y probadas localmente. Las rutas HTTP y la regla EventBridge correspondientes se encuentran configuradas en la infraestructura SAM. | Código y pruebas disponibles en el repositorio. Validación end-to-end en AWS pendiente de despliegue. |
| T1.1a/T1.1b | `AruUserPool`, `AruUserPoolDomain`, `AruGoogleIdP` (placeholder), `AruUserPoolClient` (sin secret, flujo code, scopes `openid email profile`, callbacks/logout desde `FrontendOrigin`) y los grupos `AdminsGroup`, `ReviewersGroup`, `CollaboratorsGroup`. El dominio usa `aru-${Environment}-${AWS::AccountId}` para unicidad global. `GoogleClientId` y `GoogleClientSecretParameterName` son parámetros SAM; el secreto real permanece en SSM. `scripts/configure-google-idp.sh` lee el secreto con `--with-decryption` y crea/actualiza el IdP sin imprimirlo. | `sam validate --lint`, `sam build` y `bash -n` del script pasan. Login real con Google, callback del Hosted UI y ejecución del script requieren despliegue y credenciales OAuth. |
| T1.1a | **Ambigüedad de callbacks:** `design.md` no fija la ruta exacta de callback/logout. Se usa únicamente el parámetro existente `FrontendOrigin`, sin añadir rutas ni variantes con barra final. Debe confirmarse contra la configuración de Cloudflare Pages en T3.4/T1.1b. | Documentado; no bloquea la validación del template. |
| T1.4 | `AruHttpApi` con CORS (`FrontendOrigin`, headers `Authorization`, `Content-Type`, `Idempotency-Key`; métodos GET/POST/PUT/DELETE; `MaxAge: 300`) y JWT authorizer contra `AruUserPool`/`AruUserPoolClient`. Se cablearon las 20 rutas de `design.md` §4 a Lambdas reales: me (3), batches (2), upload-url (1), responses (1), lexicon (4), reviews (4), metrics (1), export (2) y users (2). | `sam validate --lint` y `sam build` pasan. `sam local start-api` monta las rutas; sin token devuelve 401 desde la Lambda. SAM Local omite el authorizer JWT y responde 403 al preflight OPTIONS, por lo que CORS y 401 de API Gateway deben validarse en despliegue real. |
| T1.5 | Se crean 10 roles IAM explícitos (`MeFunctionRole` … `BatchCleanupFunctionRole`) con permisos por acción y recurso, más una política de logs compartida acotada a los 10 log groups. `BatchCleanupFunction` se migró de `DynamoDBCrudPolicy` a su rol explícito. | Verificación estructural: 10 roles, sin `*` en recursos de datos ni acciones comodín. `sam validate --lint` y `sam build` pasan. |
| T1.5 | **Bloqueo de `UploadUrlFunction` resuelto por autorización del responsable del proyecto.** El código real solo necesita `Query` sobre el GSI `cognito_sub-index` de `Usuarios` y `GetItem` sobre `Lotes`; no usa `Lexico_Base`. Se concedieron exactamente esas dos lecturas, más el `s3:PutObject` ya existente, sin Scan, sin escritura DynamoDB y sin permisos administrativos. Se actualizaron `design.md` §3.2/§8.3/§9 y `requirements.md` PV2. | Verificación estructural del rol; `sam validate --lint`, `sam build`, `npm run typecheck` y `npm test` (156 pruebas) pasan. |
| T1.5 | **Otras desviaciones documentadas:** batches/responses consultan el GSI `cognito_sub-index`; §4.7 exige `sqs:SendMessage` y `AbortMultipartUpload` para export; §4.5 exige `GetItem` en Respuestas para reviews; §4.1 exige `lote_activo` en `GET /me` (GetItem Lotes); `GET /admin/lexicon` y `GET /reviews` sin filtros usan Scan. Estas ampliaciones siguen documentadas para revisión del equipo. | Documentado; no forma parte del bloqueo resuelto de upload-url. |
| T1.6 | `ExportQueue` con `VisibilityTimeout: 1800`, retención 24 h y `RedrivePolicy` a `ExportDLQ` con `maxReceiveCount: 3`; output `ExportQueueUrl` conectado a `!Ref ExportQueue`. | `sam validate --lint` y `sam build` pasan. El Event Source Mapping SQS → ExportFunction queda para T6.2. |
| T1.7 | Se crean 10 log groups con retención de 7 días, política IAM de escritura de logs, alarmas de tasa de errores para las 10 Lambdas del diseño, alarma de duración de `ExportFunction` (>240 s) y `API-5XXError` para `AruHttpApi`. `BatchCleanupRule` EventBridge `rate(1 hour)` apunta a `BatchCleanupFunction` con permiso de invocación. | `sam validate --lint` y `sam build` pasan; las referencias `!GetAtt BatchCleanupFunction.Arn` y `!Ref AruHttpApi` resuelven. |
| T1.7 | **Budgets implementado y correo configurado:** `AWS::Budgets::Budget` mensual de USD 20 con notificaciones absolutas a USD 15 y USD 19. `BudgetNotificationEmail` tiene por defecto el correo confirmado por el responsable del proyecto (`juancarlosguzmantecnico@gmail.com`); no es un secreto. | `sam validate --lint` y `sam build` pasan. La entrega real de correos requiere despliegue y confirmación de la suscripción de Budgets. |
| T1.8 | `scripts/load-env.sh <stack-name> [region]` lee `ApiBaseUrl`, `UserPoolId`, `UserPoolClientId` y `CognitoHostedUIDomain` con AWS CLI y emite las cuatro variables `VITE_*` por stdout. No escribe archivos ni contiene credenciales; falla sin emitir contenido parcial. | Probado localmente con un `aws` simulado: salida normal de 4 variables; error y exit 1 por output faltante; error y exit 1 por fallo de AWS CLI; exit 2 por uso incorrecto; `bash -n` sin errores. |
| Revisión final T1.1a–T1.8 | Infraestructura SAM configurada con Cognito, API Gateway, JWT Authorizer, 20 rutas HTTP, roles IAM explícitos, SQS, EventBridge, CloudWatch, alarmas y AWS Budgets. Se configuraron los parámetros y scripts necesarios para el entorno. | `sam validate --lint`, `sam build`, `npm run typecheck`, `npm test` y `git diff --check` ejecutados correctamente. Las funcionalidades que dependen de servicios reales requieren despliegue para su validación en AWS. |

| T2.2 | `backend/src/functions/me/{handler,service}.ts`: GET `/me`, POST `/consent` y PUT `/me/profile`. Crea el usuario en el primer login con UUID v4 y los campos por defecto, asigna `Collaborators` usando el `cognito:username` (con fallback al `sub`) **antes** de crear el registro para no dejar usuarios sin grupo, devuelve perfil sin `email`/`nombre`/`cognito_sub`, incluye `lote_activo` con `partial`, consentimiento idempotente por versión y perfil con variante dialectal validada. | 16 pruebas unitarias/integración; `npm run typecheck` y `npm test` (156/156) pasan. Prueba real local: DynamoDB Local + bundle con `addToGroup` inyectado → primer GET 200 y grupo asignado una sola vez, segundo GET sin reasignar, consentimiento 201/200, perfil 200 y variante inválida 400. La validación con Cognito real queda pendiente de despliegue. |
| T2.2 | **Modo local:** `addUserToCollaborators` no llama a Cognito cuando `AWS_SAM_LOCAL=true` y `ENVIRONMENT=local`; el bypass local ya envía `x-local-groups`. | `GET /me` con un `x-local-sub` nuevo crea el usuario y devuelve `consentimiento_aceptado: false`; tras `POST /consent` pasa a `true`. Añadida prueba unitaria del modo local. |

| T2.3 | `backend/src/functions/upload-url/{handler,service}.ts`. Valida UUID v4, `content_type` (`audio/webm`/`audio/mp4`), lote del usuario y activo, `palabra_id` en `indice_actual`, cuenta activa y consentimiento. La clave utiliza la identidad del usuario extraída del token. Soporta versiones `_v{n}` y devuelve `{url, fields, audio_key}`. | `npm run typecheck` y `npm test` (156/156). Pruebas de validación de contenido, propiedad del lote, estado, orden de tarjetas, suspensión, identidad del usuario, TTL de 900 segundos y límite de 10 MB. |
| T2.3 | **Prueba de integración local:** DynamoDB Local + `sam local invoke UploadUrlFunction`. Se obtuvo respuesta HTTP 200 con `audio_key = audios/u1/{respuesta_id}.webm`. La política decodificada incluye `content-length-range [1, 10485760]` y expiración de 900 segundos. | Evidencia de integración local. Las variables temporales de endpoint y tablas fueron revertidas del template. |
| T2.3 | **IAM:** Se resolvieron los permisos necesarios para consultar el GSI `cognito_sub-index` de `Usuarios`, consultar `Lotes` y permitir la carga mediante `s3:PutObject` sobre el prefijo `audios/*`. Los permisos se limitaron a los recursos necesarios. | `sam validate --lint` y `sam build` pasan. La validación definitiva de permisos y carga requiere despliegue en AWS. |
| T2.4 | `backend/src/functions/lexicon/{handler,service}.ts` y helpers `lib/{multipart,tabular,pagination}.ts`. `GET /admin/lexicon` usa Query al GSI `estado-creado_en-index` cuando hay `estado` y Scan con filtros de `tipo`/`categoria` cuando no; paginación opaca con `next_token`. `POST` individual valida los tres campos y crea en estado `pendiente`. `POST /import` acepta `multipart/form-data` con campo `file`, parsea CSV (coma, punto y coma o tab) y Excel `.xlsx`, valida cada fila de forma independiente y escribe en bloques de 25 con hasta 3 reintentos de `UnprocessedItems`. `PUT` permite `pendiente` o `rechazada`. Se usan `exceljs@4.4.0` y `@fastify/busboy@3.2.7`; `LexiconFunction` tiene timeout 30 s, 512 MB, rol IAM explícito (T1.5) y las 4 rutas HTTP (T1.4). | `npm run typecheck` OK; `npm test` (156/156, 16 suites). Tests: CSV 3 válidas + tipo inválido + texto vacío → 3 importadas / 2 rechazos con fila y campo; Excel; 30 filas en bloques 25+5; reintentos de `UnprocessedItems`; formato no soportado → 400; Reviewer → 403. Prueba real: DynamoDB Local + `sam local invoke LexiconFunction` → import 3/2, listado y `PUT` a `rechazada` con 200. |
| T2.5 | `backend/src/functions/users/{handler,service}.ts`. `GET /admin/users` usa el GSI `estado_verificacion-index` si se filtra por verificación y Scan con paginación en caso contrario; proyecta solo `user_id`, `grupo`, `variante_dialectal`, ambos estados y los totales, sin `email`, `nombre` ni `cognito_sub`. `PUT /admin/users/{user_id}` acepta verificación y cuenta por separado en un único `UpdateItem` con `ALL_NEW`; `estado_verificacion: "nuevo"` resetea `primeras_revisiones_completadas`/`primeras_aprobadas` e incrementa `orden_verificacion_ciclo`; suspender conserva la verificación. `UsersFunction` tiene rol IAM explícito (T1.5) y las 2 rutas HTTP (T1.4). | `npm run typecheck` OK; `npm test` (156/156, 16 suites). Tests: listado sin PII, Query al GSI, Scan con filtro de cuenta, paginación, suspensión sin tocar verificación, reinicio de contadores/ciclo, 404 y 400, Reviewer → 403. Prueba real: DynamoDB Local + `sam local invoke UsersFunction` → `GET` sin datos personales, `PUT` suspende y el `GET` posterior conserva `estado_verificacion: "verificado"`. |
| T4.1 | `backend/src/functions/reviews/{handler,service}.ts`: GET `/review/next`, reserva/re-revisión, POST de decisión con contadores y verificación, y GET de historial con filtros/paginación. `texto_es` se desnormaliza en `Revisiones`; `busqueda_frase` usa `contains` sobre ese campo. Se protege `total_aprobados` con `attribute_exists(user_id)` y la verificación solo cuenta `orden_colaborador` 1–20 del ciclo actual. La renovación de reserva permite al mismo revisor extender su reserva activa sin abrir la muestra a otros revisores. | 17 pruebas unitarias: dos revisores en paralelo reciben muestras distintas, rechazo sin motivo/comentario → 400, transiciones pendiente/aprobada/rechazada, re-revisión sin doble conteo, 20 revisiones con 18 aprobadas → verificado, ciclo anterior no cuenta, búsqueda por frase, GSI de revisor y renovación idempotente por el mismo revisor. `npm run typecheck` y `npm test` pasan. La validación con DynamoDB/AWS real queda pendiente de despliegue. |
| T6.1 | `backend/src/functions/metrics/{handler,service}.ts`: totales de aprobadas/pendientes, desgloses por variante/categoría/tipo y duración de audios aprobados. Los colaboradores activos se calculan con **tres Queries separadas** en el GSI `estado_revision-timestamp-index`, cada una con `timestamp >= ahora - 24h`; no se usa Scan. | 3 pruebas unitarias: datos conocidos, ventana deslizante/5 Queries y agregación distinta de colaboradores; `npm run typecheck` y `npm test` pasan. Falta validación con DynamoDB/AWS real. |
| T6.2 | `backend/src/functions/export/{handler,service}.ts`: POST crea job en S3 y encola SQS; GET regenera la presigned URL en cada consulta; procesamiento multipart con checkpoint (`estado_idx`, `last_evaluated_key`, `upload_id`, `parts`), continuación por SQS, cabecera CSV solo en la primera parte, **partes acumuladas hasta ≥ 5 MiB salvo la última**, aborto y estado `error` ante fallos, y exportación vacía. El handler **propaga los errores de SQS** (reintento + DLQ); `BatchSize: 1`. IAM: solo `s3:PutObject`, `s3:GetObject` y `s3:AbortMultipartUpload` (las acciones `*MultipartUpload`/`UploadPart` no existen en IAM y las cubre `s3:PutObject`). | 8 pruebas unitarias: creación/encolado, URL nueva por consulta, ausencia de PII, solo aprobadas, cabecera única, reanudación/continuación, idempotencia, aborto, exportación vacía, propagación de error SQS y partes ≥ 5 MiB. `sam validate --lint`/`sam build` pasan. DLQ, S3/SQS reales y 100k registros quedan pendientes de despliegue. |
| Integración | Las 10 Lambdas del diseño tienen rol explícito, variables `TABLE_*`, bucket/queue cuando aplica, y eventos HTTP o SQS. `ExportQueueEvent` conecta `ExportQueue` con `ExportFunction`; `BatchCleanupRule` conecta EventBridge con `BatchCleanupFunction`. | `sam validate --lint`, `sam build`, `npm run typecheck`, `npm test` (156 pruebas) y revisión estructural de referencias. |
| Región us-east-2 | **Implementado y preparado para despliegue.** Se actualizaron `backend/samconfig.toml` (dev y prod), `scripts/configure-google-idp.sh`, `scripts/load-env.sh`, `backend/events/batch-cleanup.json`, `design.md`, `requirements.md`, `tasks.md`, `audit.md` y `PRD.md`. El PRD original `PRD_Aru_Amta.docx.md` se dejó intacto por ser documento histórico. | `sam validate --lint --region us-east-2`, `sam build --region us-east-2`, `npm run typecheck`, `npm test` (156 pruebas), `git diff --check` y `bash -n` de scripts pasan. |
| Google OAuth | **Preparado, pendiente de credenciales externas.** `configure-google-idp.sh` usa `us-east-2`, lee `GoogleClientId` del stack y el secreto desde SSM `SecureString`. El README documenta el comando de `aws ssm put-parameter` sin imprimir el secreto. Callback/logout de desarrollo usan `http://localhost:5173`; producción usa `https://<proyecto>.pages.dev` en Cloudflare Pages. | Requiere Client ID real, secreto en SSM, dominio de Cloudflare Pages y confirmación del callback. |
| Auditoría de recursos | **Preparado para despliegue.** Template con 7 tablas, 1 bucket, Cognito completo, 10 Lambdas de Aru + HelloWorld temporal, 10 roles, 20 rutas HTTP, 2 colas SQS, 1 regla EventBridge, 12 alarmas CloudWatch y 1 Budget. | Conteo estructural verificado. |
| HelloWorldFunction | Se revisaron sus dependencias: solo su evento `/hello`, su API implícita y su rol automático; ningún recurso de Aru depende de ella. Puede retirarse antes de producción, pero no se eliminó porque falta confirmación explícita. | Pendiente de decisión de retiro; no bloquea un despliegue dev. |
| T3.5 | `plataforma_Amta/frontend/src/features/{batch,card}/`, `services/{api,mockApi,idempotency,types}.ts`, `utils/aymara.ts`. Pantallas 03–05; guardado URL firmada → S3 → `POST /responses` con `Idempotency-Key`; borrador en `localStorage` y audio en IndexedDB; API simulada con interruptor «API caída» para demostraciones. | 14 tests (Vitest) + guion de la Entrega 1 en Chromium a 390 px y 1440 px. PR #3. |
| T3.6 | `plataforma_Amta/frontend/src/features/recorder/`, `services/s3.ts`. WebM/Opus o MP4/AAC según navegador, alerta 25 s, corte 30 s, presigned POST con `fields` antes de `file`, Blob conservado ante fallos. | 27 tests (Vitest) + Chromium con micrófono simulado; probado por JB en su celular. PR #2. |
| T3.4 | `plataforma_Amta/frontend/src/services/auth/` (`aws-amplify` v6: `signInWithRedirect`, `fetchAuthSession`), `features/auth/` (AuthProvider, pantallas 01, 02 y 06, redirección de `/`), `components/layout/ProtectedRoute.tsx`, `hooks/useAuth.ts`. Se usa el **ID token** porque el autorizador JWT valida `aud` = `AruUserPoolClient`. Tras `GET /me`, si el token no trae grupos se llama a `fetchAuthSession({ forceRefresh: true })` (design.md §2.1 paso 4). El callback de OAuth vuelve a la raíz (`CallbackURLs = FrontendOrigin`); `/` espera el intercambio del `code` antes de decidir. Modo simulado (sin Cognito) cuando se usa la API simulada, con selector de grupos en el panel de demostración. | 9 tests: Collaborator en `/admin/*` → 403 en pantalla; sin sesión → `/login`; sin consentimiento `/batch` → `/consent`; `forceRefresh` tras primer `GET /me`; flujo login → consentimiento → lote; cuenta suspendida. Flujo completo en Chromium (modo simulado). |
| T3.4 | **Pendiente:** login real con Google contra Cognito desplegado (requiere stack desplegado, `configure-google-idp.sh` y `.env.local` generado con `load-env.sh`) y DoD en Chrome Android y Safari iOS. El texto de consentimiento v1.0 refleja participación voluntaria **con compensación** y derecho a retirarse (DP-2); falta validación del docente. | Sin despliegue disponible al momento de la implementación. |
| T3.7 | Auditoría con axe-core 4 (reglas WCAG 2.0 A/AA, 2.1 AA y best-practice) en las pantallas 01, 02, 03, 04 (con variante abierta y audio grabado), 05, 06 y 403, a **360 px** y a 1440 px. Corregido: `landmark-unique` (dos grabadores con el mismo nombre: ahora `role="group"` con nombre propio) y objetivos táctiles de 40 px → 48 px (`.aru-link`, enlaces del grabador, «Quitar», logo). En móvil, «Cerrar sesión» queda en una línea y el botón del panel de demostración no tapa el encabezado. | **0 violaciones de axe** en las 7 pantallas a 360 px y 1440 px; 0 controles < 48 px de alto a 360 px; sin desbordamiento horizontal; 0 errores de consola. Controles de audio con `aria-label` («Empezar a grabar», «Detener grabación», «Escuchar grabación», «Pausar reproducción»). Capturas a 360 px revisadas visualmente. |
| T4.2–T6.4 | Panel de administración `plataforma_Amta/frontend/src/features/admin/` con `AdminShell` (menú filtrado por grupo, móvil con cajón). T4.2 auditoría: `GET /review/next` (204 → «Sin muestras pendientes»), `POST /reviews/{id}/reserve` para re-revisión, `POST /reviews`; Rechazar deshabilitado sin motivo y comentario; atajos A/R/Espacio; 409 → reserva vencida. T4.3 historial: filtros de `GET /reviews` (frase con aviso de rendimiento, revisor, decisión, motivo, categoría, fechas), línea de tiempo por respuesta y «Cambiar decisión». T5.1 banco: `POST /admin/lexicon/import` (multipart) con resumen fila/campo/motivo, alta rápida, filtros y excluir/reactivar. T5.2 colaboradores: `GET/PUT /admin/users` sin PII, verificación y cuenta como acciones separadas. T6.3 exportación: `POST /admin/export` + consulta cada 5 s, job en `sessionStorage`, URL nueva en cada descarga. T6.4 dashboard: `GET /admin/metrics`. Modo de sesión local con cabeceras `x-local-sub`/`x-local-groups` para SAM Local. | 10 tests nuevos (60 en total): Rechazar deshabilitado sin motivo+comentario, 204, atajos, re-revisión, polling 5 s y URL nueva por descarga, error de exportación, tabla sin PII y suspensión sin tocar verificación, resumen de importación, filtros combinados de revisor/decisión, historial cronológico y exportación de todas las páginas filtradas. Flujo completo en Chromium (API simulada) a 1440 y 390 px: **0 violaciones de axe** en las 6 pantallas, 0 controles < 48 px, sin desbordamiento horizontal, 0 errores de consola; Reviewer solo ve Auditoría/Historial y recibe 403 en exportación. |
| T5.1–T5.2 | **Criterios revisados.** T5.1: la importación muestra `fila`/`campo`/`motivo`, los cuatro estados tienen color propio y `LoadMore` usa `next_token`. T5.2: `UsersPage` solo recibe campos seudónimos, separa verificación y cuenta en acciones independientes y la suspensión envía únicamente `estado_cuenta`. Se corrigió el selector de archivo para ofrecer CSV y `.xlsx` (el backend no soporta `.xls` legacy). | `npx jest src/functions/lexicon src/functions/users` → 26/26; admin UI → 10/10; frontend completo → 60/60; `tsc`, `oxlint` y `vite build` limpios. Pendiente la prueba con backend real. |
| T4.2–T6.4 | **Prueba local resuelta** (ver «Demo local E2E»); queda pendiente la prueba contra el stack desplegado. Diferencias con Figma/criterios: T6.4 pide «activos en la última hora» y `GET /admin/metrics` usa 24 h; el histograma de N=3 y los filtros extra de exportación (variante, formato de audio, ZIP) no existen en la API; los revisores se muestran como `Revisor_xxxx` (sin nombres). | Documentado para el equipo. |
| T4.3 historial por colaborador | `GET /reviews` acepta `colaborador_id` y filtra por el `speaker_uuid` desnormalizado en `Revisiones`; funciona con `Scan` y combinado con el GSI `revisor_id-fecha-index`. El frontend agrega el filtro «Colaborador» (UUID anónimo con sugerencias), un resumen de aprobadas/rechazadas por colaborador y la columna `colaborador` en el CSV. Sirve para que un revisor consulte el progreso de cualquier colaborador sin acceder a `/admin/users` (solo Admins). | `npm run typecheck`; backend `186/186` (2 pruebas nuevas: filtro por colaborador y combinación con revisor); frontend `62/62` (1 prueba nueva: filtro y resumen por colaborador); `npx vitest run` y `npx jest` limpios. Datos de prueba locales (2 colaboradores y 20 respuestas) eliminados para que la demo arranque solo con las 10 muestras del usuario. |
| Login real con Google (demo local) | `scripts/local/local-google-auth.mjs` implementa el flujo OAuth en el proxy de desarrollo: redirige a Google, intercambia el `code`, valida el ID token con `tokeninfo` y crea una sesión local en cookie HttpOnly. El proxy inyecta `x-local-sub`/`x-local-groups` hacia SAM Local y exige sesión cuando `requireSession` está activo. `scripts/local/configure-google-oauth.sh` guarda Client ID/Secret en `google-oauth.local.json` (ignorado por git, permisos 600); `VITE_AUTH_MODE=local-google` activa el proveedor en el frontend. El flujo de producción con Cognito no se modifica. | `npm run build`, lint y frontend `65/65`. Prueba manual del redirect a Google (302 con `redirect_uri=http://127.0.0.1:8080/auth/google/callback`), `/auth/session` sin sesión y `/api/me` con 401 sin sesión; login completo validado con una cuenta real de Google. Roles locales por correo (`admins`/`reviewers`). |
| Demo local E2E (Entrega 1) | **Validado en macOS con Docker Desktop, SAM Local, DynamoDB Local y LocalStack.** Flujo completo: usuario nuevo con cabeceras locales (sin Cognito) → consentimiento → `POST /batches` → tarjetas → presigned POST a S3 → `POST /responses` con audio → `GET /review/next` con audio reproducible → `POST /reviews/{id}/reserve` → aprobación → métricas → alta e importación de léxico → verificación de usuario → exportación CSV con `process-export.sh` → descarga presignada. | Cuatro terminales con `scripts/local/{start-services,run-backend,run-frontend,run-proxy}.sh` y `http://127.0.0.1:8080`. Correcciones necesarias para la demo: `S3_PUBLIC_ENDPOINT` firma las URLs hacia `127.0.0.1` (el gateway de Docker no es accesible desde el navegador), credenciales ficticias en `process-export.sh`, alta de usuario local sin llamar a Cognito y renovación de reserva por el mismo revisor. Importación de Excel: SAM Local decodifica el body como UTF-8 y corrompe los `.xlsx`; el proxy local reenvía `multipart/form-data` en base64 (`x-aru-body-encoding`) y la Lambda lo decodifica. `npm test` backend 181/181 y frontend 61/61; `sam validate --lint`, `sam build`, typecheck, lint y builds limpios. |
| Región us-east-2 y frontend en Cloudflare (11-dic-2026) | **Cambio de decisión.** La SCP de la organización de «Paper A Dev» (403351349608) niega CloudFormation, Lambda, DynamoDB, Cognito y API Gateway en us-east-1 (y en us-west-2, sa-east-1 y eu-west-1); en us-east-2 están permitidos todos los servicios de Aru. `samconfig.toml` (dev y prod), `load-env.sh`, `set-role.sh` y `configure-google-idp.sh` usan us-east-2. DP-12 se resuelve con **Cloudflare Pages** (cuenta de Amta AI) en lugar de Amplify Hosting; `aws-amplify` sigue siendo la librería de login con Cognito. | Despliegue de prueba desde CloudShell en us-east-2: Cognito (User Pool, App Client, dominio y grupos), 7 tablas, bucket, colas y 11 Lambdas creados. Fallos encontrados y corregidos en el PR #26 (`BudgetType: COST`, permisos de SQS de `ExportFunctionRole` y acciones de transacción de DynamoDB). El primer stack de prueba de CloudShell fue borrado; el despliegue vigente se documenta en §13. Guía en `docs/despliegue.md`. |

**Consecuencia para tareas siguientes:** la infraestructura fue desplegada en la cuenta de prueba `095641213920`, región `us-east-2`, stack `aru-dev`. El secreto de Google está en SSM y el administrador fue creado con invitación. Quedan pendientes el redirect URI de Google, el frontend en Cloudflare Pages, el smoke test desde celular, la confirmación de Budgets, la primera ejecución de GitHub Actions y la revisión final de T7.4. Los detalles están en §13.

---

## 12. T7.1 — Auditoría de seguridad y T7.2 — CI/CD

### T7.1 — Revisión integral de seguridad

**Fecha:** 10 de diciembre de 2026. **Alcance:** revisión local; AWS real pendiente porque no se ha desplegado.

| Control | Resultado | Evidencia |
|---------|-----------|-----------|
| Wildcards IAM | **Cumple con excepción acotada.** No hay acciones `*` ni recursos `*` sobre DynamoDB/S3/SQS/Cognito. La única expansión es `:*` en el ARN de cada log group, necesaria para que Lambda escriba log streams. | Revisión estructural de `AruLambdaLogsPolicy` y de los 10 roles. |
| Acceso a `UsuariosTable` | **Cumple.** Roles con acceso: `MeFunctionRole`, `BatchesFunctionRole`, `ResponsesFunctionRole`, `UploadUrlFunctionRole`, `ReviewsFunctionRole`, `UsersFunctionRole` y `BatchCleanupFunctionRole`. `Metrics` y `Lexicon` no tienen acceso. `Export` no lo necesita porque solo consulta `Respuestas`. | Revisión del template + corrección de PV2/design.md para incluir `batch-cleanup` (necesita limpiar `active_batch_id`). |
| Gitleaks | **Cumple.** Gitleaks v8.24.0 sobre 38 commits y ~1.94 MB. Detectó inicialmente 2 falsos positivos (`generic-api-key`) sobre UUIDs de pruebas. Se añadieron los fingerprints a `.gitleaksignore`; el segundo escaneo finalizó con **0 leaks**. | `/tmp/aru-gitleaks2.json` local; no se imprimieron secretos (`--redact`). |
| Exportación sin PII | **Validado en local.** Se insertó un registro ficticio en `Respuestas` con `email`, `nombre` y `cognito_sub`; la exportación CSV terminó con encabezado permitido y esos campos no aparecieron. | Export local con `ExportFunction` + LocalStack/S3. Pendiente repetirlo sobre el stack AWS real. |
| Block Public Access S3 | **Validado en AWS.** Los cuatro ajustes están en `true`; SSE-S3 `AES256`; versionado desactivado. | `aws s3api get-public-access-block`, `get-bucket-encryption` y `get-bucket-versioning` sobre `aru-audio-095641213920-dev`. |
| Lista IAM vs. PV2 | **Cumple tras corrección documental.** PV2 y design.md ahora incluyen `batch-cleanup` en el acceso a `Usuarios`, coherente con §8.3 y con la necesidad funcional de limpiar `active_batch_id`. | `specs/requirements.md` PV2; `specs/design.md` §3.2 y §9. |

**Estado T7.1:** completada. Block Public Access fue verificado en el bucket desplegado y la exportación de muestra en AWS no incluyó PII. El checklist queda documentado en esta sección y en §13.

### T7.2 — Pipeline CI/CD

| Elemento | Resultado |
|----------|-----------|
| Workflow | `.github/workflows/ci.yml` con jobs `backend` y `frontend`. |
| Disparadores | `push` y `pull_request` hacia `main`. |
| Backend | `npm ci`, `npm run typecheck`, `npm test`, `sam validate --lint --region us-east-2`, `sam build --region us-east-2`. |
| Frontend | `npm ci`, `npm run lint`, `tsc --noEmit` para app/node, `npm test`, `npm run build`. |
| Validación local de comandos | `npm run typecheck`, **183 tests backend**, **61 tests frontend**, `sam validate`, `sam build`, `tsc --noEmit`, lint y build ejecutados correctamente. |
| Bloqueo de merge | El workflow falla en PR si algo falla, pero **branch protection** debe activarse en GitHub para bloquear el merge. |

**Estado T7.2:** implementado localmente. Pendiente la primera ejecución en GitHub Actions y activar branch protection en `main`.

## 13. Despliegue real `aru-dev` — 12 de diciembre de 2026

**Cuenta de prueba:** `095641213920`. **Región:** `us-east-2`. **Stack:** `aru-dev`. **Estado CloudFormation:** `CREATE_COMPLETE`.

### Outputs verificados

| Output | Valor |
|---|---|
| `ApiBaseUrl` | `https://l132phxjhg.execute-api.us-east-2.amazonaws.com` |
| `UserPoolId` | `us-east-2_Jg8KeOq23` |
| `UserPoolClientId` | `3tt9u9mnm4pnpnpbfdlefp19e8` |
| `CognitoHostedUIDomain` | `aru-dev-095641213920.auth.us-east-2.amazoncognito.com` |
| `AudioBucketName` | `aru-audio-095641213920-dev` |
| `ExportQueueUrl` | `https://sqs.us-east-2.amazonaws.com/095641213920/aru-dev-ExportQueue-KEuN1D7zwyya` |

### Verificaciones AWS

| Área | Resultado |
|---|---|
| DynamoDB | 7 tablas creadas. `Idempotency` con TTL `ENABLED` sobre `expires_at`. |
| S3 | Block Public Access 4/4, SSE-S3 `AES256`, sin versionado. |
| Cognito | User Pool, dominio, App Client, grupos y Google IdP creados. Administrador `juancarlosguzmantecnico@gmail.com` creado con invitación y grupo `Admins`; estado inicial `FORCE_CHANGE_PASSWORD`. |
| API Gateway | `GET /me` sin token → 401. `OPTIONS /batches` → 204 con `Access-Control-Allow-Origin: http://localhost:5173`, métodos y headers correctos. |
| SQS | `VisibilityTimeout=1800`, retención `86400`, redrive `maxReceiveCount=3`, DLQ y Event Source Mapping presentes. |
| EventBridge | Regla `rate(1 hour)` habilitada, target `aru-dev-batch-cleanup`. |
| CloudWatch | 12 alarmas creadas y en estado `OK`. |
| Budgets | `aru-dev-monthly`, tipo `COST`, límite USD 20, notificaciones absolutas USD 15 y USD 19. |
| `load-env.sh` | Probado contra el stack real; genera las cinco variables `VITE_*`. |
| Gitleaks | 0 leaks sobre 47 commits y ~2.02 MB. |

### Pendiente para cerrar AWS

1. Agregar en Google Cloud Console el redirect URI:
   `https://aru-dev-095641213920.auth.us-east-2.amazoncognito.com/oauth2/idpresponse`.
2. El administrador debe abrir la invitación de Cognito y establecer su contraseña.
3. Publicar el frontend en Cloudflare Pages y actualizar `FrontendOrigin` + redeploy.
4. Ejecutar el smoke test de T7.3 desde celular real.
5. Confirmar la suscripción de correo de AWS Budgets.
6. Primera ejecución de GitHub Actions y branch protection de `main`.
7. Retirar o mantener `HelloWorldFunction` según decisión final.

---

| Versión | Cambios |
|---------|---------|
| v1.0–v1.2 | Versiones intermedias. Hallazgos A-01 a A-12. |
| v1.3 | Reconstruido tras eliminación accidental. Hallazgos A-01 a A-20. |
| v1.4 (rev. final) | Hallazgos A-31 a A-45. Corregida idempotencia de respuestas a `TransactWriteItems` atómica. Corregida compensación de lotes (atómica por par asignación-reserva, `active_batch_id` limpiado solo al finalizar). Añadidos campos `orden_colaborador`, `ciclo_verificacion`, `contada_en_verificacion` en `Respuestas` y `orden_verificacion_ciclo` en `Usuarios`. Añadido `texto_es` y proyección ALL en GSIs de `Revisiones`. Corregida API de Amplify v6 (`fetchAuthSession`). Corregida consulta de métricas de colaboradores activos (tres Queries separadas). Exportación reanudable con checkpoints. URL de descarga regenerable por consulta. SQS VisibilityTimeout = 1800 s. Escaneado de secretos con Gitleaks. DP-8 deshabilitado por defecto. Ruta canónica frontend y entornos dev/prod separados. |
