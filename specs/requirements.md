# Aru — Requisitos

**Versión:** 1.4  
**Versiones anteriores:** v1.3  
**Fuente:** PRD Aru v1.4 (`PRD.md`)  
**Región AWS:** `us-east-2` (Ohio). La política SCP de la organización bloquea el uso de `us-east-1` en la cuenta de prueba `Paper A Dev`.
**Presupuesto:** USD 20 en créditos AWS  
**Cambios respecto a v1.3:** corregido runtime a Node.js 26.x (Active LTS); recuperada búsqueda por frase en F8; recuperado F15 completo; corregida separación P0/P1 en F9; aclarada ventana de 24 h en F11; corregido TTL de exportaciones en NF5; actualizada lista IAM en PV2.

---

## Índice

1. [Requisitos funcionales P0 — MVP](#1-requisitos-funcionales-p0--mvp)
2. [Requisitos funcionales P1 — Importantes](#2-requisitos-funcionales-p1--importantes)
3. [Requisitos funcionales P2 — Baja prioridad](#3-requisitos-funcionales-p2--baja-prioridad)
4. [Requisitos no funcionales](#4-requisitos-no-funcionales)
5. [Requisitos de privacidad y ética](#5-requisitos-de-privacidad-y-ética)
6. [Restricciones de alcance](#6-restricciones-de-alcance)
7. [Criterios de éxito globales](#7-criterios-de-éxito-globales)
8. [Decisiones pendientes](#8-decisiones-pendientes)

---

## 1. Requisitos funcionales P0 — MVP

### F1. Autenticación, consentimiento y perfil

**Entrega:** 2  
**Criterio de aceptación:** Sin aceptar el consentimiento no se puede acceder a las tarjetas. Las respuestas y audios se guardan solo con el `Speaker_UUID`. Un colaborador recibe 403 en cualquier ruta de administración.

| ID | Requisito | Reglas de negocio |
|----|-----------|-------------------|
| F1.1 | El sistema permite inicio de sesión mediante Cognito Hosted UI con correo/contraseña verificado y, opcionalmente, Google OAuth (Authorization Code Flow con PKCE). | Las contraseñas se gestionan únicamente en Cognito; no hay almacenamiento propio de contraseñas. Google es opcional y se habilita por configuración. |
| F1.2 | El sistema permite cierre de sesión explícito desde cualquier pantalla. | El cierre de sesión invalida la sesión local y redirige al Hosted UI de Cognito para logout global. |
| F1.3 | La primera vez que un usuario accede, el sistema muestra el consentimiento informado. No puede continuar sin aceptarlo. | Si el usuario navega directamente a `/batch` sin consentimiento, es redirigido a `/consent`. |
| F1.4 | El sistema guarda la versión del consentimiento aceptada y la fecha/hora exacta de aceptación (ISO 8601, UTC). | Si existe una nueva versión del consentimiento, el usuario debe volver a aceptarlo. |
| F1.5 | Al registrarse se genera un `Speaker_UUID` (UUID v4). Es el identificador seudónimo del colaborador y el único que aparece en respuestas, audios y exportaciones. Los campos `cognito_sub`, `email` y `nombre` nunca salen de la tabla `Usuarios`. Otros identificadores como `respuesta_id` o `lote_id` también existen en el sistema, pero no identifican al colaborador como persona. | El `Speaker_UUID` no puede derivarse del `cognito_sub` ni del email. Es un UUID v4 generado por el backend al crear el registro. |
| F1.6 | El perfil del colaborador incluye campos opcionales: región/variante del aymara (La Paz/Altiplano, Oruro, Potosí, Cochabamba, otra) y forma de aprendizaje del idioma. | Campos opcionales. No se bloquea al usuario si no los completa. |
| F1.7 | El sistema implementa tres grupos de Cognito: `Admins`, `Reviewers` y `Collaborators`. | Los usuarios nuevos se asignan automáticamente a `Collaborators`. Los grupos `Admins` y `Reviewers` se asignan solo por procedimiento administrativo manual. |
| F1.8 | El control de acceso se verifica en el frontend (rutas protegidas) y en cada Lambda (validación del token + grupo). | El frontend es una barrera visual, no de seguridad. La autorización real ocurre en cada Lambda. |

**Dependencias de diseño:** `design.md` §2.1 (Cognito), §4.1 (contratos de `/me`, `/consent`).  
**Tareas:** T0.5 (SAM), T1.1a, T1.1b, T2.2, T3.4.

---

### F2. Selección de lote y asignación sin repeticiones

**Entrega:** 1–3  
**Criterio de aceptación:** El colaborador recibe todos los elementos disponibles hasta el máximo solicitado. Si se crea un lote parcial, la respuesta incluye `partial: true`. Si no hay elementos disponibles, el sistema retorna un error explicativo sin crear lote. Dos usuarios compitiendo por el último cupo: solo uno obtiene el lote. Las reservas vencidas vuelven a la cola.

| ID | Requisito | Reglas de negocio |
|----|-----------|-------------------|
| F2.1 | El colaborador elige el tamaño de su lote: 10, 20, 50, 100 o 500 elementos. | Tamaños fijos. No se permiten valores intermedios. |
| F2.2 | Si el colaborador tiene un lote activo, el sistema le ofrece continuar. No puede crear un segundo lote mientras tenga uno activo. | El bloqueo es atómico: se implementa con el campo `active_batch_id` en `Usuarios` y escritura condicional. |
| F2.3 | Un colaborador nunca recibe un elemento que ya haya tenido asignado previamente, ya sea respondido o saltado. | Se consulta la tabla `Asignaciones` para excluir todos los elementos ya asignados al usuario, independientemente del estado. |
| F2.4 | Si hay entre 1 y N-1 elementos disponibles, el sistema crea un lote parcial con todos los disponibles, informa con `partial: true`, `requested_size: N` y `total: M`. Si no hay ningún elemento disponible, no se crea lote y se retorna error. | Un lote de 0 elementos nunca se crea. Un lote de 1 elemento es válido. |
| F2.5 | Las reservas de lotes con más de 72 horas de inactividad se liberan automáticamente. Los elementos vuelven a estar disponibles. *(DP-4)* | El plazo se mide por el campo `ultima_actividad` del lote, no por `creado_en`. |
| F2.6 | Las asignaciones concurrentes usan escrituras condicionales y bloqueo atómico por usuario. Si dos colaboradores compiten por el último cupo, solo uno lo obtiene. | La creación del lote y la adquisición del bloqueo deben ser parte de la misma operación atómica. |
| F2.7 | Los elementos saltados no vuelven a asignarse al mismo colaborador. Se registran en `Asignaciones` con estado `"saltado"`. | Un salto no es un aporte pero sí es una asignación consumida. |
| F2.8 | Los lotes que no completaron su creación quedan en estado `"fallido"`. La Lambda `batch-cleanup` libera únicamente las reservas ya adquiridas, no las de todos los elementos del lote. | La compensación debe ser idempotente. El estado `"fallido_compensado"` impide una segunda compensación. |

**Dependencias de diseño:** `design.md` §3.3 (Lotes), §3.4 (Asignaciones), §4.2, §5.2.  
**Tareas:** T3.1, T3.2.

---

### F3. Tarjeta de traducción

**Entrega:** 1–2  
**Criterio de aceptación:** No se puede guardar sin traducción principal y audio. Las variantes y el comentario se guardan cuando están completos. Los botones de caracteres especiales insertan el carácter en la posición exacta del cursor.

| ID | Requisito | Reglas de negocio |
|----|-----------|-------------------|
| F3.1 | Cada tarjeta muestra: indicador de progreso («Frase X de N»), categoría, tipo y texto en español. | Si el lote es parcial, N refleja el total real del lote, no el tamaño solicitado. |
| F3.2 | Campo de texto para la traducción al aymara con botones que insertan `ä`, `ï`, `ü` y el apóstrofo de consonantes glotalizadas (`k'`, `t'`, `p'`, `ch'`, `q'`) en la posición del cursor. | La inserción usa `setRangeText` del DOM con fallback a `execCommand`. Textos en UTF-8 NFC. |
| F3.3 | Grabador de audio con la API MediaRecorder: grabar, detener, escuchar y volver a grabar antes de enviar. El audio no se envía hasta que el colaborador pulsa «Guardar y siguiente». | Chrome: `audio/webm;codecs=opus`. Safari: `audio/mp4`. Duración máxima 30 s con alerta visual a los 25 s. |
| F3.4 | Sección plegable para agregar variantes: texto obligatorio, región y audio opcionales. | Restricción técnica de DynamoDB: el ítem completo de `Respuestas` no puede superar 400 KB. Propuesta de límite operativo: 5 variantes por tarjeta (pendiente de aprobación del equipo). Sin aprobación del equipo, implementar sin límite en el frontend pero con validación de tamaño del ítem en el backend antes de guardar. |
| F3.5 | Campo de comentario opcional. | Se guarda al guardar la respuesta, no de forma independiente. |
| F3.6 | Botón «Saltar» que registra el salto sin exigir traducción ni audio, sin contarlo como aporte y sin incrementar contadores de cobertura. | El salto avanza el índice del lote. Se registra en `Asignaciones` como `"saltado"`. |
| F3.7 | La traducción principal y el audio principal son obligatorios para habilitar «Guardar y siguiente». | El botón permanece deshabilitado mientras falte alguno de los dos. |

**Dependencias de diseño:** `design.md` §6.3.  
**Tareas:** T3.5, T3.6.

---

### F4. Guardado incremental y reanudación

**Entrega:** 1–2  
**Criterio de aceptación:** Al cerrar en la tarjeta 45 de 100 y volver a entrar, se continúa en la 45 con el borrador conservado. Si falla el envío, el reintento no duplica el registro. La tarjeta no avanza si el guardado falló.

| ID | Requisito | Reglas de negocio |
|----|-----------|-------------------|
| F4.0 | El frontend genera un UUID v4 como `respuesta_id` antes de solicitar la presigned POST URL. El mismo UUID se usa en `POST /audio-upload-url` y en `POST /responses`. El backend valida que sea UUID v4 y que no exista ya una respuesta con ese ID. | El `respuesta_id` es persistido por el frontend en `localStorage` para sobrevivir al cierre del navegador. |
| F4.1 | Al pulsar «Guardar y siguiente», el audio se sube a S3 y la respuesta se persiste en DynamoDB antes de avanzar. Si alguno falla, la tarjeta no avanza. | La secuencia es: (1) subir audio, (2) guardar respuesta. El índice solo avanza tras el éxito del paso 2. |
| F4.2 | El audio se sube directamente a S3 mediante presigned POST. El servidor web nunca recibe el archivo de audio. | El frontend construye un `FormData` con los `fields` de la presigned POST y hace `fetch` directo a S3. |
| F4.3 | Si el envío falla, la tarjeta conserva el texto, el audio y el `respuesta_id` y muestra «Reintentar». | El borrador de texto y los identificadores se guardan en `localStorage`. El Blob de audio **debe** persistirse en IndexedDB antes de intentar la subida. Si IndexedDB no está disponible, la interfaz informa claramente que el audio no sobrevivirá al cierre del navegador antes de permitir iniciar la grabación. No se puede afirmar que el Blob sobrevive al cierre si solo está en memoria del componente. |
| F4.4 | La clave de idempotencia se persiste en `localStorage` bajo `idempotency:{lote_id}:{indice}`. El borrador de texto en `draft:{lote_id}:{indice}`. El `respuesta_id` en `respuesta_id:{lote_id}:{indice}`. Los datos se limpian al confirmar guardado exitoso (recibir 201). | `sessionStorage` no es suficiente porque se borra al cerrar la pestaña. Se usa `localStorage`. |
| F4.5 | Si el audio se subió a S3 pero DynamoDB falla, el reintento intenta guardar solo la respuesta sin volver a subir. La Lambda `responses` realiza `HeadObject` en S3 antes de guardar, verificando que el objeto existe y que la clave comienza con `audios/{speaker_uuid}/`. | **(DP-7: RESUELTO)** — se usa HeadObject. El `speaker_uuid` se extrae del token JWT, nunca del body. |
| F4.6 | Al volver a entrar, `GET /me` retorna el lote activo con `indice_actual`, y el sistema muestra la tarjeta pendiente. | Si el colaborador tiene borrador guardado en `localStorage` para esa tarjeta, se restaura automáticamente. |
| F4.7 | Al terminar el lote se muestra la pantalla de fin de lote con el total aportado (excluidos saltos) y las opciones «Pedir otro lote» y «Salir». | El total excluye tarjetas saltadas pero las cuenta como procesadas. |

**Dependencias de diseño:** `design.md` §4.3 (contratos de audio y respuestas), §5.2 (flujo de traducción).  
**Tareas:** T2.3, T3.3, T3.5, T3.6.

---

### F5. Banco de palabras y frases

**Entrega:** 3  
**Criterio de aceptación:** Un CSV con una fila inválida importa todas las filas válidas e informa el motivo de cada rechazo. El elemento individual se puede agregar sin archivo.

| ID | Requisito | Reglas de negocio |
|----|-----------|-------------------|
| F5.1 | Carga masiva por CSV o Excel con columnas `texto_es`, `tipo` (palabra o frase) y `categoria`. | Columnas obligatorias. El orden puede variar si hay encabezados. |
| F5.2 | Validación independiente por fila. Las filas válidas se importan aunque existan inválidas. El resultado incluye total importado, total rechazado y el motivo de cada rechazo con número de fila. | La importación nunca falla completamente por una sola fila inválida. |
| F5.3 | Formulario para añadir una palabra o frase individual con los mismos campos que el CSV. | Los tres campos son obligatorios en el formulario individual. |
| F5.4 | Tabla del banco con estado (`pendiente`, `asignada`, `completada`, `rechazada`), respuestas de texto recibidas y respuestas de audio recibidas. | El estado `"rechazada"` permite a un administrador excluir un elemento del banco. Requiere `PUT /admin/lexicon/{palabra_id}`. |

**Dependencias de diseño:** `design.md` §4.4.  
**Tareas:** T2.4, T5.1.

---

### F6. Auditoría de muestras

**Entrega:** 4  
**Criterio de aceptación:** No se puede rechazar sin motivo ni comentario. Cada decisión queda registrada con revisor, decisión, motivo, comentario y fecha. Una muestra rechazada no incrementa contadores. Dos revisores no pueden procesar la misma muestra simultáneamente. Solo el revisor que reservó puede emitir la decisión.

| ID | Requisito | Reglas de negocio |
|----|-----------|-------------------|
| F6.1 | La pantalla muestra: frase en español, traducción principal, variantes, comentario del colaborador, reproductor de audio y `Speaker_UUID`. | Nunca muestra nombre, email ni ningún dato personal del colaborador. |
| F6.2 | Botones Aprobar (A) y Rechazar (R) con atajos de teclado. Espacio reproduce el audio. | Los atajos solo actúan cuando el foco está en la pantalla de auditoría. |
| F6.3 | Motivos de rechazo predefinidos: «audio inaudible o con ruido», «error en el texto», «no corresponde a la frase», «otro». | El campo «otro» no requiere texto adicional en el motivo, pero sí requiere el comentario obligatorio. |
| F6.4 | Comentario del revisor: obligatorio al rechazar, opcional al aprobar. | El botón Rechazar permanece deshabilitado si no hay motivo y comentario. |
| F6.5 | Cada decisión se guarda como registro inmutable en `Revisiones`. Nunca se modifica ni elimina. El estado de la muestra refleja la última decisión. | La tabla `Revisiones` es de solo inserción. |
| F6.6 | `GET /review/next` reserva la muestra para el revisor durante el período configurado (DP-6: propuesta 10 min), guardando `en_revision_hasta` y `en_revision_por`. La escritura condicional incluye `estado_revision = "pendiente"` en la condición. | La condición sobre `estado_revision` impide reservar una muestra ya revisada desde que fue leída del GSI. |
| F6.7 | `POST /reviews` verifica que el revisor que llama es el mismo que tiene la reserva activa (`en_revision_por`) y que la reserva no expiró. | Si la reserva expiró o pertenece a otro revisor, retorna 409. |
| F6.8 | Una muestra rechazada no incrementa `aprobadas_texto` ni `aprobadas_audio` en `Lexico_Base`. El elemento permanece disponible para reasignación. | El rechazo no decrece los contadores tampoco; solo la aprobación los incrementa. |
| F6.9 | Existe un flujo explícito para revisar una muestra ya revisada: `POST /reviews/{respuesta_id}/reserve` reserva la muestra (misma lógica de reserva, sin restricción de `estado_revision` previo). Después, `POST /reviews` emite la nueva decisión. Los contadores se ajustan según la transición entre el estado anterior y el nuevo. | Reglas de transición: Pendiente→Aprobada: incrementar. Aprobada→Rechazada: decrementar. Rechazada→Aprobada: incrementar. Aprobada→Aprobada o Rechazada→Rechazada: sin cambio. |

**Dependencias de diseño:** `design.md` §4.5, §5.3.  
**Tareas:** T4.1, T4.2.

---

### F7. Exportación del dataset

**Entrega:** 3–4  
**Criterio de aceptación:** El archivo no contiene PII. Por defecto solo muestras aprobadas. En tres filas aleatorias, texto, traducción y ruta del audio coinciden con DynamoDB.

| ID | Requisito | Reglas de negocio |
|----|-----------|-------------------|
| F7.1 | Formato CSV o JSONL con campos: `respuesta_id`, `texto_es`, `traduccion_aymara`, `variantes`, `audio_key`, `region`, `speaker_uuid`, `timestamp`. | `region` corresponde al campo `variante_dialectal` desnormalizado en `Respuestas`, no a un join con `Usuarios`. |
| F7.2 | Por defecto incluye solo muestras con `estado_revision = "aprobada"`. Opcionalmente todas con su estado. | Incluye aprobaciones automáticas (si DP-8 está activado), que se distinguen por `tipo_revision = "automatica"`. |
| F7.3 | El archivo nunca incluye `email`, `nombre`, `cognito_sub` ni ningún identificador interno. | La Lambda de exportación filtra estos campos explícitamente antes de escribir. |
| F7.4 | Solo los administradores pueden iniciar la exportación. | Un revisor que intente acceder a esta ruta recibe 403. |
| F7.5 | La exportación es asíncrona y reanudable: `POST /admin/export` inicia un trabajo y retorna 202 con `job_id`. El procesamiento se realiza en lotes con checkpoints del progreso. `GET /admin/export/{job_id}` retorna el estado; cuando está completado, **genera una nueva presigned GET URL en el momento de la consulta** (TTL 1 hora). La URL no se guarda en el estado del trabajo; solo la clave S3 del archivo. | La URL se regenera en cada consulta a `GET /admin/export/{job_id}`. Las URLs anteriores pueden haber vencido sin que eso impida la descarga. |

**Dependencias de diseño:** `design.md` §4.7 (exportación asíncrona).  
**Tareas:** T6.2, T6.3.

---

## 2. Requisitos funcionales P1 — Importantes

*Se implementan cuando el MVP (P0) esté completamente estable.*

### F8. Historial de revisiones

**Entrega:** 4  
**Criterio de aceptación:** Filtrar por revisor y por decisión retorna las filas correctas. Después de registrar una nueva decisión, la anterior sigue visible en la línea de tiempo.

| ID | Requisito | Reglas de negocio |
|----|-----------|-------------------|
| F8.1 | Lista paginada de todas las decisiones, con filtros por: revisor (`Speaker_UUID`), decisión, motivo, categoría y rango de fechas. | Los filtros por `revisor_id` y `fecha` usan el GSI `revisor_id-fecha-index`. El filtro por `categoría` se aplica como FilterExpression. |
| F8.2 | **Búsqueda por texto de la frase.** El colaborador o revisor puede buscar una frase específica en el historial. | *Limitación conocida:* DynamoDB no soporta búsqueda full-text. Se implementa con FilterExpression sobre los resultados del GSI, paginando completamente. Para datasets > 50.000 revisiones puede ser lenta. Una búsqueda escalable requeriría Amazon OpenSearch, fuera del presupuesto actual. Esta limitación debe ser visible en la interfaz. |
| F8.3 | Resumen por revisor: total aprobadas, total rechazadas y tasa de aprobación. | El resumen se calcula sobre los datos filtrados. |
| F8.4 | Panel de detalle con la línea de tiempo cronológica de decisiones de una muestra, con revisor, decisión, motivo y fecha de cada registro. | La línea de tiempo usa el GSI `respuesta_id-fecha-index` de `Revisiones`. |
| F8.5 | Exportación del historial filtrado a CSV. | El archivo exportado respeta los mismos filtros activos en la pantalla. No incluye PII. |

**Dependencias de diseño:** `design.md` §4.5 (`GET /reviews`).  
**Tareas:** T4.1 (Lambda reviews), T4.3 (pantalla 12).

---

### F9. Asignación ponderada por cobertura

**Entrega:** 3  
**Criterio de aceptación:** En simulación con 1.000 lotes sobre 100 elementos, ningún elemento supera N_máx respuestas aprobadas y la distribución es más uniforme que con selección aleatoria.

| ID | Requisito | Reglas de negocio |
|----|-----------|-------------------|
| F9.0 | **[P0 — Reglas de cobertura]** Los límites N_máx y N_objetivo son P0. Los elementos que alcanzaron N_máx no se asignan. La condición de elegibilidad verifica `aprobadas_texto + reservas_activas < N_máx` Y `aprobadas_audio + reservas_activas < N_máx`. | N_objetivo y N_máx son configurables como variables de entorno. Propuesta: N_objetivo = 3, N_máx = 5. *(DP-3)* |
| F9.1 | **[P1 — Selección ponderada]** Cuando F9.0 está activo (P0), la selección durante el MVP elige entre elementos elegibles priorizando menor cobertura (`aprobadas_texto + aprobadas_audio`) con desempate aleatorio. | No depende de F9 P1 para funcionar. |
| F9.2 | **[P1 — Selección probabilística]** La selección usa `peso = 1 / (1 + aprobadas)^α`. Los pesos se normalizan como probabilidades. *(DP-3: confirmar α = 1)* | Esta es la parte P1 de F9. Se activa como mejora sobre la selección MVP de F9.1. |
| F9.3 | Un elemento deja de asignarse cuando su conteo de respuestas aprobadas alcanza `N_máx` en cualquiera de las dos modalidades. La condición exacta es: `aprobadas_texto >= N_máx` O `aprobadas_audio >= N_máx`. Mientras no alcance ese límite, la elegibilidad también depende de que `aprobadas_texto + reservas_activas < N_máx` Y `aprobadas_audio + reservas_activas < N_máx` (consistent con F9.0 y F9.4). | Aplica P0. Los contadores son independientes por modalidad. |
| F9.4 | La suma `reservas_activas + aprobadas` no puede superar `N_máx`. Esta condición se verifica con escritura condicional al crear el lote. | Aplica P0. Impide sobreasignación cuando muchos colaboradores crean lotes simultáneamente. |

**Dependencias de diseño:** `design.md` §4.2 (POST /batches).  
**Tareas:** T3.1 (incluye F9.0 P0 en la creación de lotes).

---

### F10. Colaborador verificado

**Entrega:** 4  
**Criterio de aceptación:** Tras completar y revisar 20 respuestas con ≥ 18 aprobadas, el colaborador pasa a verificado y solo 1 de cada 10 nuevas entra a la cola manual.

| ID | Requisito | Reglas de negocio |
|----|-----------|-------------------|
| F10.1 | Las primeras 20 respuestas de cada colaborador nuevo entran a la cola manual. El conteo es de respuestas *revisadas* (aprobadas o rechazadas), no de respuestas enviadas. | Las respuestas elegibles son las que tienen `orden_colaborador <= 20` y `ciclo_verificacion == orden_verificacion_ciclo` del colaborador. `orden_colaborador` se asigna al guardar la respuesta en `POST /responses`. Las re-revisiones de la misma muestra no vuelven a incrementar los contadores, garantizado por el campo `contada_en_verificacion` en `Respuestas`. |
| F10.2 | La tabla `Usuarios` mantiene `primeras_revisiones_completadas` y `primeras_aprobadas`. Estos contadores solo se incrementan para las primeras 20 del ciclo actual y nunca se decrementan. | El campo `contada_en_verificacion` en `Respuestas` evita contabilizar la misma muestra dos veces. Los campos `ciclo_verificacion` y `orden_verificacion_ciclo` identifican a qué ciclo pertenece cada respuesta. |
| F10.3 | Cuando `primeras_revisiones_completadas == 20` y `primeras_aprobadas >= 18` (≥ 90%), el colaborador pasa a `estado_verificacion: "verificado"`. Si no alcanza el umbral, permanece en `"nuevo"` con revisión manual completa. *(DP-5)* | El evaluador se llama desde la Lambda `reviews` al procesar cada revisión de las primeras 20. |
| F10.4 | Para colaboradores verificados, 1 de cada 10 respuestas nuevas entra a la cola manual. Las 9 restantes se aprueban según lo defina el equipo. *(DP-8)* | Si DP-8 se aprueba, las aprobaciones automáticas crean registro en `Revisiones` con `tipo_revision: "automatica"` y `revisor_id: "SYSTEM"`. |
| F10.5 | El campo `estado_cuenta` (`"activo"` | `"suspendido"`) es independiente de `estado_verificacion`. Suspender conserva la verificación. Reactivar no modifica la verificación. | Dos campos separados en `Usuarios`. El endpoint `PUT /admin/users/:id` acepta cada uno por separado. |
| F10.6 | Un administrador puede revertir la verificación. Al hacerlo: `primeras_revisiones_completadas = 0`, `primeras_aprobadas = 0`, y `orden_verificacion_ciclo` se incrementa en 1. Las siguientes 20 respuestas nuevas del colaborador (con el nuevo ciclo) son las que se evalúan. Las respuestas del ciclo anterior quedan con un `ciclo_verificacion` diferente y no se reevalúan. | Implementado en `PUT /admin/users/:id` con `estado_verificacion: "nuevo"`. |

**Dependencias de diseño:** `design.md` §4.8, §5.4.  
**Tareas:** T4.1, T2.5, T5.2.

---

### F11. Dashboard de monitoreo

**Entrega:** 3  
**Criterio de aceptación:** Los totales del dashboard coinciden con un conteo directo en DynamoDB sobre los mismos filtros.

| ID | Requisito | Reglas de negocio |
|----|-----------|-------------------|
| F11.1 | Indicador de progreso global: muestras aprobadas sobre la meta de 100.000. | Se obtiene con Query en GSI `estado_revision-timestamp-index` de `Respuestas`. |
| F11.2 | Colaboradores que registraron al menos una respuesta en las **últimas 24 horas** (ventana deslizante real desde el momento de la consulta). | La Lambda ejecuta tres Queries en el GSI `estado_revision-timestamp-index` de `Respuestas` (una por estado: `"pendiente"`, `"aprobada"`, `"rechazada"`), cada una con `timestamp >= (ahora - 24h)`. Se acumulan los `speaker_uuid` distintos. Las respuestas saltadas no tienen `estado_revision` y no se incluyen — correcto porque no son aportes. |
| F11.3 | Duración total acumulada de audios aprobados (campo `duracion_audio_seg` de `Respuestas`). | Solo se suman respuestas con `estado_revision = "aprobada"` y `saltada = false`. |
| F11.4 | Desglose por variante dialectal, categoría y tipo. | Los campos `variante_dialectal`, `categoria` y `tipo` están desnormalizados en `Respuestas` (corrección A-08). No requiere join con `Usuarios`. |

**Dependencias de diseño:** `design.md` §4.6.  
**Tareas:** T6.1.

---

## 3. Requisitos funcionales P2 — Baja prioridad

Los requisitos P2 no forman parte del MVP ni de las cuatro entregas comprometidas. Se abordan solo si P0 y P1 están completamente estables y hay tiempo disponible.

| ID | Funcionalidad | Descripción | Notas |
|----|---------------|-------------|-------|
| F12 | Métricas de distribución | Histograma de respuestas aprobadas por elemento, coeficiente de variación y porcentaje que alcanzó N_objetivo. | Requiere procesamiento agrupado sobre toda la tabla `Lexico_Base`. |
| F13 | Descarte de audios rechazados | Mover archivos de audio con respuestas rechazadas a `descartados/` con regla de expiración en S3. | Libera almacenamiento sin borrar inmediatamente. |
| F14 | Modo sin conexión | Cola local de tarjetas con sincronización al recuperar la conexión. | Requiere Service Worker. |
| F15 | Notificaciones por correo | Dos casos: (1) aviso al colaborador cuando se le asigna una revisión de sus respuestas; (2) notificación cuando el colaborador queda verificado. | Requiere Amazon SES. Fuera del presupuesto de USD 20 en desarrollo inicial. |

---

## 4. Requisitos no funcionales

| ID | Categoría | Requisito | Criterio verificable |
|----|-----------|-----------|----------------------|
| NF1 | Mobile-first | La interfaz funciona en Chrome para Android y Safari para iOS desde 360 px de ancho. Los botones táctiles tienen mínimo 48 px de alto. | Prueba visual en viewport 360 px. Inspección CSS con 48 px mínimo. |
| NF2 | Audio | Se aceptan `audio/webm` (Chrome/Android) y `audio/mp4` (Safari/iOS). Duración máxima 30 s. Tamaño máximo 10 MB, impuesto mediante condición `content-length-range` en la presigned POST. La duración se guarda en segundos en `duracion_audio_seg`. La conversión a WAV 16 kHz se hace al exportar, no en tiempo real. | Intentar subir un archivo >10 MB → S3 retorna 400. |
| NF3 | Conectividad | Una tarjeta debe poder guardarse correctamente en conexión 3G. Los reintentos son automáticos y visibles. | Prueba con throttling a 3G en Chrome DevTools. |
| NF4 | Rendimiento | Carga inicial < 3 s en 4G. Avance entre tarjetas (sin contar subida de audio) < 1 s. | Medición con Chrome DevTools Lighthouse. |
| NF5 | Seguridad y TTL | HTTPS en todo el sitio. Bucket S3 privado. Presigned URLs de **audio** con TTL ≤ 15 minutos. Presigned URL de **descarga de exportaciones**: excepción de TTL de **1 hora**. Validación de grupo en cada Lambda. Ninguna clave de acceso AWS en el repositorio. | `aws s3api get-public-access-block` confirma Block Public Access. `git log -S "AKIA"` sin resultados. |
| NF6 | Costos | Alerta en AWS Budgets a USD 15 (temprana) y USD 19 (crítica). DynamoDB en modo bajo demanda. Todos los recursos en us-east-2. AWS Budgets alerta pero no bloquea automáticamente el consumo. | Alertas visibles en la consola AWS con umbral correcto. |
| NF7 | Idioma y codificación | Interfaz en español. Textos en UTF-8 NFC para preservar ä, ï, ü y apóstrofos glotalizados. | Test de inserción de caracteres especiales en la tarjeta. |
| NF8 | Accesibilidad | Contraste nivel AA. Etiquetas ARIA en todos los controles de audio. | Reporte de axe sin errores críticos. |
| NF9 | Infraestructura | Toda la infraestructura del backend está definida mediante AWS SAM en un único stack. El frontend se despliega por separado en Cloudflare Pages. Los outputs de SAM se utilizan para configurar las variables de entorno `VITE_*` del proyecto en Cloudflare Pages mediante `scripts/load-env.sh`. | `sam validate --lint` sin errores y despliegue exitoso de `aru-dev` en AWS, región `us-east-2`. |

---

## 5. Requisitos de privacidad y ética

| ID | Requisito | Regla de negocio |
|----|-----------|-----------------|
| PV1 | El consentimiento informado es obligatorio, versionado y se registra con fecha exacta (ISO 8601, UTC). | El texto debe reflejar participación voluntaria, remuneración y derecho de retiro. *(DP-2)* |
| PV2 | La tabla `Usuarios` es privada. Las Lambdas con acceso IAM son: `me` (lectura/escritura completa), `batches` (GetItem para `estado_cuenta`), `responses` (GetItem para `variante_dialectal`), `upload-url` (solo lectura: `Query` en el GSI `cognito_sub-index` para resolver el Speaker_UUID), `reviews` (actualización de contadores de verificación), `users` (lectura y actualización de estado), `export` (GetItem solo si es necesario), `batch-cleanup` (UpdateItem de `active_batch_id` tras compensar un lote). `metrics` y `lexicon` no tienen acceso. La ampliación de `upload-url` fue autorizada formalmente por el responsable del proyecto; no incluye escrituras, `Scan` ni acceso a `Lexico_Base`. | La lista de Lambdas con acceso a `Usuarios` debe coincidir exactamente con la tabla IAM de `design.md` §8.3. |
| PV3 | Respuestas, audios y exportaciones usan únicamente el `Speaker_UUID`. Los campos `email`, `nombre` y `cognito_sub` nunca aparecen en respuestas de API ni en archivos exportados. | La Lambda de exportación filtra estos campos explícitamente. |
| PV4 | Los nombres de los archivos de audio en S3 se construyen solo con el `Speaker_UUID` y el `respuesta_id`. | Patrón: `audios/{speaker_uuid}/{respuesta_id}.{webm|mp4}`. |
| PV5 | Los datos se publicarán con licencia académica abierta. *(DP-9: CC-BY 4.0 o CC0, pendiente de aprobación de Amta.)* | No se publica el corpus hasta tener licencia confirmada. |
| PV6 | El colaborador puede pedir que se retiren sus aportes. El procedimiento está en la pantalla 06 de privacidad. La ejecución es manual por el equipo administrador. Plazo de respuesta por definir. | La plataforma no ejecuta la eliminación automáticamente. |
| PV7 | El corpus no es completamente anónimo: existe la tabla `Usuarios` que relaciona `Speaker_UUID` con el `cognito_sub` y el email. La seudonimización garantiza que el corpus publicado no contenga PII, pero el equipo interno puede relacionar anonimizadores con personas. | Esta distinción debe reflejarse en el texto del consentimiento. |

---

## 6. Restricciones de alcance

### Incluye
- Plataforma web responsive, frontend y backend serverless en AWS.
- Ingreso con Cognito (correo/contraseña o Google opcional), consentimiento, seudonimización y perfiles.
- Tarjetas de traducción con texto, audio, variantes, comentario y guardado incremental con reanudación.
- Asignación de lotes sin repeticiones y liberación automática de reservas.
- Panel de administración: banco de frases, auditoría, historial, dashboard y exportación.
- Infraestructura reproducible con AWS SAM.

### No incluye
- Entrenamiento o evaluación de modelos de traducción o de voz.
- Generación del idioma o dataset sintético (tarea de otro equipo).
- Transcripción automática de audios ni validación automática de traducciones.
- Aplicación nativa Android/iOS.
- Gestión de pagos o contratos con colaboradores.
- Eliminación automática de datos ante solicitudes de retiro.
- Búsqueda full-text escalable (requeriría Amazon OpenSearch).

---

## 7. Criterios de éxito globales

1. Un colaborador completa un lote de 20 tarjetas desde el celular sin perder datos, incluso cerrando el navegador a mitad del lote.
2. Ninguna exportación contiene nombres, correos ni identificadores de Cognito.
3. Cada muestra exportada tiene al menos una revisión aprobada registrada con revisor (UUID) y fecha.
4. Ningún colaborador recibe un elemento que ya tuvo asignado; ningún elemento supera N_máx respuestas aprobadas.
5. El historial permite responder quién revisó una muestra, qué decidió, por qué y cuándo.
6. El gasto de AWS se mantiene dentro del crédito asignado con alertas activas.
7. El código está versionado, revisado cruzadamente antes de integrar y desplegado con AWS SAM.

---

## 8. Decisiones pendientes

| ID | Tema | Responsable | Propuesta | Bloquea |
|----|------|-------------|-----------|---------|
| DP-1 | Runtime Node.js | SC | **RESUELTO:** `template.yaml` usa `nodejs26.x`; validado en local y en el despliegue de prueba. | — |
| DP-2 | Texto del consentimiento con remuneración voluntaria | Docente | Validar antes de Entrega 2 | T1.1a |
| DP-3 | N_objetivo=3, N_máx=5, α=1 | Equipo | Valores propuestos | T3.1 |
| DP-4 | Plazo liberación de reservas = 72 h | Equipo | 72 horas sin actividad | T3.2 |
| DP-5 | Umbral verificación ≥ 18/20 | Equipo | 90 % de las primeras 20 | T4.1 |
| DP-6 | Duración reserva auditoría = 10 min | Equipo | 10 minutos | T4.1 |
| DP-7 | HeadObject antes de guardar respuesta | — | **RESUELTO** | T3.3 |
| DP-8 | Aprobación automática para verificados | Equipo | Lambda `responses` establece estado directamente | T4.1 |
| DP-9 | Licencia CC-BY 4.0 o CC0 | Amta | CC-BY 4.0 propuesta | Exportación + pantalla 06 |
| DP-10 | Nombre definitivo «Aru» | Amta + hablante aymara | Provisional | Pantalla 01, dominio Cognito |
| DP-11 | Fecha Entrega 4 | Equipo + docente | 7 enero 2027 | Planificación |
| DP-12 | Alojamiento del frontend | Equipo + Amta AI | **RESUELTO:** Cloudflare Pages (antes: Amplify preferido) | T1.1a, T7.3 |
| DP-13 | Tailwind CSS vs CSS modules | JB | Tailwind (preferido) | T0.1 |

---

*Todos los requisitos F1–F11 tienen cobertura técnica en `specs/design.md` v1.4 y tareas asignadas en `specs/tasks.md` v1.4.*
