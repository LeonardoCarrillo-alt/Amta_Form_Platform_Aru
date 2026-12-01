# Aru — Requisitos

**Versión:** 1.3  
**Versiones anteriores:** v1.2  
**Fuente:** PRD Aru v1.3 (`PRD.md`)  
**Región AWS:** us-east-2 (Ohio)  
**Presupuesto:** USD 20 en créditos AWS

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
**Criterio de aceptación:** Sin aceptar el consentimiento no se puede acceder a las tarjetas. Las respuestas y audios se guardan solo con el Speaker_UUID. Un colaborador recibe 403 en cualquier ruta de administración.

| ID | Requisito |
|----|-----------|
| F1.1 | El sistema permite inicio de sesión exclusivamente con Google mediante AWS Cognito (OAuth 2.0). |
| F1.2 | El sistema permite cierre de sesión explícito desde cualquier pantalla. |
| F1.3 | La primera vez que un usuario accede, se muestra el consentimiento informado obligatorio. No puede continuar sin aceptarlo. |
| F1.4 | El sistema guarda la versión del consentimiento aceptada y la fecha/hora exacta de aceptación (ISO 8601, UTC). |
| F1.5 | Al registrarse se genera un UUID seudónimo (Speaker_UUID). Es el único identificador que aparece en respuestas, audios y exportaciones. Los campos `cognito_sub` y `email` nunca salen de la tabla `Usuarios`. |
| F1.6 | El perfil del colaborador incluye campos opcionales: región/variante del aymara (La Paz/Altiplano, Oruro, Potosí, Cochabamba, otra) y forma de aprendizaje del idioma. |
| F1.7 | El sistema implementa tres grupos de Cognito: `Admins`, `Reviewers` y `Collaborators`. |
| F1.8 | El control de acceso se verifica en el frontend (rutas protegidas) y en cada función Lambda (validación del token + grupo). El frontend nunca es la única barrera de seguridad. |

---

### F2. Selección de lote y asignación sin repeticiones

**Entrega:** 1–3  
**Criterio de aceptación:** El colaborador recibe todos los elementos disponibles hasta el máximo solicitado. Si se crea un lote parcial, la respuesta incluye `partial: true`. Si no hay elementos disponibles, el sistema retorna un error explicativo sin crear lote. Si dos usuarios compiten por el último cupo disponible, solo uno obtiene el lote. Las reservas vencidas vuelven a la cola automáticamente. Los lotes con estado `fallido` son recuperados por el batch-cleanup.

| ID | Requisito |
|----|-----------|
| F2.1 | El colaborador elige el tamaño de su lote: 10, 20, 50, 100 o 500 elementos. |
| F2.2 | Si el colaborador tiene un lote activo, el sistema le ofrece continuar en la tarjeta exacta donde quedó. No puede crear un segundo lote mientras tenga uno activo. |
| F2.3 | Un colaborador nunca recibe un elemento que ya haya tenido asignado previamente, ya sea respondido o saltado. El sistema rastrea el historial de asignaciones por usuario de forma persistente en la tabla `Asignaciones`. |
| F2.4 | Si el banco tiene entre 1 y N-1 elementos disponibles, el sistema crea un lote parcial con todos los disponibles e informa mediante `partial: true`, `requested_size: N` y `total: M` en la respuesta. Si no hay ningún elemento disponible, no se crea el lote y se retorna un error. El criterio de aceptación de F2 unifica ambos casos. |
| F2.5 | Las reservas de lotes que llevan más de 72 horas sin actividad se liberan automáticamente. Los elementos del lote vencido vuelven a la cola y pueden ser asignados a otros colaboradores. *(DP-4: confirmar el plazo exacto.)* |
| F2.6 | Las asignaciones concurrentes usan escrituras condicionales en DynamoDB para garantizar atomicidad. Si dos colaboradores compiten por el mismo último cupo, solo uno lo obtiene; el otro recibe un error y puede volver a intentar. Para lotes de más de 49 elementos se usa una estrategia de dos fases con compensación (ver `design.md` sección 5.2). |
| F2.7 | Los elementos saltados en un lote anterior no vuelven a asignarse al mismo colaborador. Se registran como parte de su historial en `Asignaciones` con estado `saltado`. |
| F2.8 | El estado `fallido` existe para lotes que no completaron su creación por error en alguna fase de escritura. El Lambda `batch-cleanup` detecta y recupera lotes con estado `fallido` de la misma forma que los `vencido`, decrementando las `reservas_activas` ya incrementadas. |

---

### F3. Tarjeta de traducción

**Entrega:** 1–2  
**Criterio de aceptación:** No se puede guardar sin traducción principal y audio principal. Las variantes y el comentario se guardan cuando están completos. Los botones de caracteres especiales insertan el carácter en la posición exacta del cursor.

| ID | Requisito |
|----|-----------|
| F3.1 | Cada tarjeta muestra: indicador de progreso («Frase X de N»), categoría, tipo (palabra o frase) y texto en español. |
| F3.2 | Campo de texto para la traducción al aymara con botones que insertan ä, ï, ü y el apóstrofo de consonantes glotalizadas (k', t', p', ch', q') en la posición del cursor. |
| F3.3 | Grabador de audio usando la API MediaRecorder del navegador, con acciones: grabar, detener, escuchar y volver a grabar antes de enviar. El audio grabado no se envía hasta que el colaborador pulse «Guardar y siguiente». |
| F3.4 | Sección plegable «Otra traducción o variante» que permite agregar una o más variantes. Cada variante tiene texto obligatorio, región opcional y audio opcional. |
| F3.5 | Campo de comentario opcional para el colaborador (contexto de uso, naturalidad de la frase, dificultad, etc.). |
| F3.6 | Botón «No conozco esta frase / Saltar» que registra el salto sin exigir traducción ni audio, sin contarlo como aporte y sin incrementar contadores de cobertura. |
| F3.7 | La traducción principal y el audio principal son obligatorios para habilitar «Guardar y siguiente». Sin ambos campos presentes, el botón permanece deshabilitado. |

---

### F4. Guardado incremental y reanudación

**Entrega:** 1–2  
**Criterio de aceptación:** Al cerrar en la tarjeta 45 de 100 y volver a entrar, se continúa en la tarjeta 45. Si falla el envío, el texto y el audio no se pierden y el reintento no duplica el registro. El avance de tarjeta solo ocurre si el guardado fue exitoso.

| ID | Requisito |
|----|-----------|
| F4.0 | El frontend genera un UUID v4 como `respuesta_id` antes de solicitar la presigned POST URL. El mismo UUID se usa en `POST /audio-upload-url` (campo `respuesta_id`) y en el body de `POST /responses`. El backend valida que sea un UUID v4 válido y que no exista ya una respuesta con ese ID para ese usuario. |
| F4.1 | Al pulsar «Guardar y siguiente», el audio se sube a S3 y la respuesta se persiste en DynamoDB antes de avanzar. Si alguno de los dos pasos falla, la tarjeta no avanza. |
| F4.2 | El audio se sube directamente a S3 mediante presigned POST generada por el backend (ver NF2). El servidor web nunca recibe el archivo de audio. |
| F4.3 | Si el envío del audio o de la respuesta falla, la tarjeta conserva el texto ingresado y el audio grabado y muestra la opción de reintentar. No se pierde ningún dato del colaborador. |
| F4.4 | La clave de idempotencia se persiste en `localStorage` bajo la clave `idempotency:{lote_id}:{indice}`. El borrador de texto se guarda en `localStorage` como `draft:{lote_id}:{indice}`. El Blob de audio puede conservarse temporalmente usando la API de IndexedDB si el navegador lo soporta. Los datos se limpian al confirmar el guardado exitoso. |
| F4.5 | Si el audio se subió correctamente a S3 pero el guardado de la respuesta en DynamoDB falla, el reintento intenta guardar solo la respuesta sin volver a subir el audio. La Lambda `responses` realiza `HeadObject` en S3 antes de guardar para verificar que el objeto existe y pertenece al usuario (la clave S3 incluye el `speaker_uuid`). **DP-7: RESUELTO** — se utilizará HeadObject. |
| F4.6 | Al volver a entrar, `GET /me` retorna el lote activo con `indice_actual`, y el sistema muestra la tarjeta pendiente sin exigir que el colaborador recuerde dónde quedó. |
| F4.7 | Al terminar el lote se muestra la pantalla de felicitación con el total de tarjetas aportadas (excluidos los saltos) y las opciones «Pedir otro lote» y «Salir». |

---

### F5. Banco de palabras y frases

**Entrega:** 3  
**Criterio de aceptación:** Un CSV con una fila inválida importa todas las filas válidas e informa el motivo de cada rechazo. El elemento individual se puede agregar sin archivo.

| ID | Requisito |
|----|-----------|
| F5.1 | Carga masiva por archivo CSV o Excel con columnas `texto_es`, `tipo` (palabra o frase) y `categoria`. |
| F5.2 | La importación valida cada fila de forma independiente. Las filas válidas se importan aunque existan filas inválidas. El resultado incluye el total importado, el total rechazado y el motivo de cada rechazo con número de fila. |
| F5.3 | Formulario para añadir una palabra o frase individual con los mismos campos que el CSV. |
| F5.4 | Tabla del banco con columnas: texto, tipo, categoría, estado (`pendiente` \| `asignada` \| `completada` \| `rechazada`), respuestas de texto recibidas, respuestas de audio recibidas. |

---

### F6. Auditoría de muestras

**Entrega:** 4  
**Criterio de aceptación:** No se puede rechazar sin motivo ni comentario. Cada decisión queda registrada con revisor, decisión, motivo, comentario y fecha. Una muestra rechazada vuelve a la cola. No se puede emitir una decisión sobre una muestra que otro revisor ya está revisando. Solo el revisor que reservó la muestra puede emitir la decisión sobre ella.

| ID | Requisito |
|----|-----------|
| F6.1 | La pantalla de auditoría muestra una muestra a la vez: frase en español, traducción principal, variantes, comentario del colaborador, reproductor de audio y Speaker_UUID (nunca el nombre ni el email). |
| F6.2 | Botones «Aprobar» y «Rechazar» con atajos de teclado (A para aprobar, R para rechazar, Espacio para reproducir audio). |
| F6.3 | Los motivos de rechazo disponibles son: «audio inaudible o con ruido», «error en el texto», «no corresponde a la frase», «otro». |
| F6.4 | El comentario del revisor es opcional al aprobar y obligatorio al rechazar. |
| F6.5 | Cada decisión se guarda como un registro nuevo e inmutable en la tabla `Revisiones`. Nunca se modifica ni elimina un registro existente. El estado actual de la muestra refleja la última decisión registrada. |
| F6.6 | El endpoint `GET /review/next` reserva temporalmente la muestra para el revisor que la solicita durante un período de tiempo fijo, para evitar que dos revisores reciban la misma muestra simultáneamente. La reserva registra tanto la fecha de expiración como el UUID del revisor que la posee. *(DP-6: definir el tiempo de reserva, propuesta 10 minutos.)* |
| F6.7 | El endpoint `POST /reviews` verifica que el revisor que llama es el mismo que tiene la reserva activa (campo `en_revision_por`) y que la reserva no ha expirado. Si ambas condiciones no se cumplen, retorna 409. |
| F6.8 | Una muestra rechazada no incrementa los contadores `aprobadas_texto` ni `aprobadas_audio` del elemento en `Lexico_Base`. El elemento permanece disponible para reasignación. |
| F6.9 | Existe un flujo explícito para revisar una muestra ya revisada: `POST /reviews/{respuesta_id}/reserve` reserva la muestra para el revisor (misma lógica de reserva con `en_revision_hasta` y `en_revision_por`). Después, `POST /reviews` emite la nueva decisión. Cada nueva decisión es un registro inmutable. Los contadores se actualizan según la transición entre el estado anterior y el nuevo (ver `design.md` sección 4.5). |

---

### F7. Exportación del dataset

**Entrega:** 3–4  
**Criterio de aceptación:** El archivo no contiene nombres, correos ni identificadores de Cognito. Por defecto incluye solo muestras aprobadas. En tres filas tomadas al azar, el texto en español, la traducción y la ruta del audio coinciden con los registros en DynamoDB.

| ID | Requisito |
|----|-----------|
| F7.1 | El formato de exportación es CSV o JSONL con campos: `respuesta_id`, `texto_es`, `traduccion_aymara`, `variantes`, `audio_key`, `region`, `speaker_uuid` y `timestamp`. |
| F7.2 | Por defecto incluye solo muestras con `estado_revision = "aprobada"`. Opcionalmente incluye todas con su estado actual. |
| F7.3 | La exportación nunca incluye `email`, `nombre`, `cognito_sub` ni ningún otro dato personal. La Lambda filtra estos campos explícitamente antes de generar el archivo. |
| F7.4 | Solo los administradores pueden iniciar la exportación. |
| F7.5 | La Lambda genera el archivo, lo guarda en S3 bajo el prefijo `exports/` y retorna una presigned GET URL con TTL de 1 hora. |

---

## 2. Requisitos funcionales P1 — Importantes

### F8. Historial de revisiones

**Entrega:** 4  
**Criterio de aceptación:** Filtrar por revisor y por decisión retorna las filas correctas. Después de registrar una nueva decisión sobre una muestra ya revisada, la decisión anterior sigue visible en la línea de tiempo.

| ID | Requisito |
|----|-----------|
| F8.1 | Lista paginada de todas las decisiones con filtros por: revisor (Speaker_UUID), decisión, motivo, categoría y rango de fechas. |
| F8.2 | Resumen por revisor: total de aprobadas, total de rechazadas y tasa de aprobación. |
| F8.3 | Panel de detalle con la línea de tiempo cronológica de decisiones de una muestra, incluyendo revisor, decisión, motivo y fecha de cada registro. |
| F8.4 | Exportación del historial filtrado a CSV. |

---

### F9. Asignación ponderada por cobertura

**Entrega:** 3  
**Criterio de aceptación:** En simulación con 1.000 lotes sobre un banco de 100 elementos, ningún elemento supera N_máx respuestas aprobadas y la distribución es más uniforme que con selección aleatoria pura.

| ID | Requisito |
|----|-----------|
| F9.1 | Cada elemento tiene una meta de respuestas aprobadas `N_objetivo` y un tope `N_máx`, contados por separado para texto y audio. *(DP-3: confirmar valores. Propuesta: N_objetivo = 3, N_máx = 5.)* |
| F9.2 | El peso de selección para la asignación es `peso = 1 / (1 + aprobadas)^α`, donde `aprobadas` es el contador de texto o audio aprobados (`aprobadas_texto` o `aprobadas_audio` según corresponda) ya registrado en `Lexico_Base`. Los pesos se normalizan como probabilidades antes de seleccionar. *(DP-3: confirmar α. Propuesta: α = 1.)* Esta selección ponderada probabilística es P1 y se activa solo cuando el MVP esté estable. |
| F9.3 | Un elemento deja de asignarse cuando su conteo de respuestas aprobadas alcanza `N_máx`. |
| F9.4 | La suma de `reservas_activas` más `aprobadas` de un elemento no puede superar `N_máx`. Esta restricción se verifica durante la creación del lote en la fase de escrituras condicionales. |

**Relación con P0:** las reglas de cobertura (N_obj, N_máx, condición de elegibilidad) forman parte de F2 y son P0. La selección ponderada probabilística (F9.2) es P1. Durante el MVP, la selección de elementos elige entre los elegibles priorizando menor cobertura y resolviendo empates de forma aleatoria.

---

### F10. Colaborador verificado

**Entrega:** 4  
**Criterio de aceptación:** Tras completar y revisar las primeras 20 respuestas, si al menos 18 son aprobadas, el colaborador pasa a `estado_verificacion = "verificado"` y solo 1 de cada 10 respuestas nuevas entra a la cola manual. Suspender la cuenta no altera el `estado_verificacion`.

| ID | Requisito |
|----|-----------|
| F10.1 | Las primeras 20 respuestas de cada colaborador nuevo entran a la cola de auditoría manual para ser revisadas. La tabla `Usuarios` mantiene dos contadores específicos: `primeras_revisiones_completadas` (cuántas de las primeras 20 han sido revisadas) y `primeras_aprobadas` (cuántas fueron aprobadas). Estos contadores se incrementan solo para las primeras 20 respuestas y nunca se decrementan por revisiones posteriores. |
| F10.2 | Cuando `primeras_revisiones_completadas == 20`, el sistema evalúa la verificación. Si `primeras_aprobadas >= 18` (≥ 90%), el colaborador pasa a `estado_verificacion = 'verificado'`. Si no alcanza el umbral, permanece en `'nuevo'` y continúa con revisión manual completa. *(DP-5: confirmar umbral 18/20.)* |
| F10.3 | Para colaboradores verificados, 1 de cada 10 respuestas nuevas se marca para revisión manual. Las 9 restantes se aprueban automáticamente estableciendo `estado_revision = "aprobada"` directamente en la Lambda `responses`. *(DP-8: confirmar el mecanismo de aprobación automática con el equipo.)* Si se activa la aprobación automática (DP-8 confirmado), cada respuesta aprobada automáticamente crea un registro en `Revisiones` con `tipo_revision: 'automatica'` y `revisor_id: 'SYSTEM'`. Las exportaciones pueden filtrar por `tipo_revision`. |
| F10.4 | Un administrador puede revertir manualmente el `estado_verificacion` de `'verificado'` a `'nuevo'` para cualquier colaborador. |
| F10.5 | El campo `estado_cuenta` (`'activo'` | `'suspendido'`) es independiente de `estado_verificacion`. Suspender una cuenta no modifica su estado de verificación. Al reactivar una cuenta suspendida, conserva el `estado_verificacion` que tenía antes. |

---

### F11. Dashboard de monitoreo

**Entrega:** 3  
**Criterio de aceptación:** Los totales del dashboard coinciden con un conteo directo en DynamoDB sobre los mismos filtros.

| ID | Requisito |
|----|-----------|
| F11.1 | Indicador de progreso global: muestras aprobadas sobre la meta de 100.000. |
| F11.2 | Métricas visibles: colaboradores con al menos una respuesta en las últimas 24 horas, duración total acumulada de audios aprobados (campo `duracion_audio_seg` de `Respuestas`), muestras aprobadas y muestras pendientes de revisión. |
| F11.3 | Desglose del avance por variante dialectal (campo `variante_dialectal` desnormalizado en `Respuestas`), por categoría (campo `categoria` en `Respuestas`) y por tipo (campo `tipo` desnormalizado en `Respuestas`). |

---

## 3. Requisitos funcionales P2 — Baja prioridad

Los requisitos P2 no forman parte del MVP ni de las cuatro entregas comprometidas. Se abordan solo si P0 y P1 están completamente estables y hay tiempo disponible.

| ID | Funcionalidad | Descripción |
|----|---------------|-------------|
| F12 | Métricas de distribución | Histograma de respuestas aprobadas por elemento, coeficiente de variación y porcentaje de elementos que alcanzaron N_objetivo. |
| F13 | Descarte de audios | Mover archivos de audio con respuestas rechazadas a un prefijo `descartados/` con regla de expiración en S3. |
| F14 | Modo sin conexión | Cola local de tarjetas con sincronización al recuperar la conexión. |
| F15 | Notificaciones | Correo al colaborador cuando queda verificado (requiere Amazon SES, fuera del alcance actual). |

---

## 4. Requisitos no funcionales

| ID | Categoría | Requisito |
|----|-----------|-----------|
| NF1 | Mobile-first | La interfaz funciona en Chrome para Android y Safari para iOS desde 360 px de ancho. Los botones táctiles tienen mínimo 48 px de alto. |
| NF2 | Audio | Se aceptan `audio/webm` (Chrome/Android) y `audio/mp4` (Safari/iOS). La duración máxima por grabación es 30 segundos. El tamaño máximo del archivo es 10 MB, impuesto mediante la condición `content-length-range` de la presigned POST de S3 (no presigned PUT, que no soporta esta condición). La duración del audio se guarda como campo numérico en segundos en la respuesta para calcular métricas. La conversión a WAV 16 kHz se hace al exportar, no en tiempo real. |
| NF3 | Conectividad | Una tarjeta debe poder guardarse correctamente en conexión 3G. Los reintentos son automáticos y visibles para el usuario. |
| NF4 | Rendimiento | Carga inicial < 3 s en 4G. Avance entre tarjetas (sin contar subida de audio) < 1 s. |
| NF5 | Seguridad | HTTPS en todo el sitio. Bucket S3 privado. Las presigned URLs de subida de audio y reproducción en auditoría tienen TTL ≤ 15 minutos. Validación de grupo en cada Lambda. Ninguna clave de acceso AWS en el repositorio. Excepción: las presigned GET URLs para descarga de exportaciones tienen TTL de 1 hora. |
| NF6 | Costos | Alerta en AWS Budgets al alcanzar USD 15 (temprana) y USD 19 (crítica). Tablas DynamoDB en modo bajo demanda. Todos los recursos en us-east-2. |
| NF7 | Idioma y codificación | Interfaz en español. Textos guardados en UTF-8 con normalización NFC para preservar ä, ï, ü y apóstrofos glotalizados. |
| NF8 | Accesibilidad | Contraste de texto nivel AA. Etiquetas ARIA en todos los controles de audio. |
| NF9 | Infraestructura | Toda la infraestructura AWS definida como código con AWS SAM y desplegada en la cuenta «Paper A Dev». El frontend se despliega por separado en Amplify Hosting (DP-12). Los outputs del stack SAM (`ApiBaseUrl`, `UserPoolId`, `UserPoolClientId`, `CognitoHostedUIDomain`) se cargan como variables de entorno en Amplify. |

---

## 5. Requisitos de privacidad y ética

| ID | Requisito |
|----|-----------|
| PV1 | El consentimiento informado es obligatorio, versionado y se registra con fecha exacta (ISO 8601, UTC). |
| PV2 | La tabla `Usuarios` es privada. Las Lambdas con acceso IAM son: `me` (lectura/escritura completa), `reviews` (lectura y actualización de contadores de verificación), `users` (lectura y actualización de estado), `export` (lectura de variante_dialectal, aunque este dato está desnormalizado en Respuestas), `responses` (solo GetItem para leer `variante_dialectal` y copiarla a la Respuesta), `batches` (solo GetItem para verificar `estado_cuenta` antes de asignar). Ninguna otra Lambda tiene acceso. Los colaboradores no tienen ningún endpoint para leer registros de otros usuarios. |
| PV3 | Respuestas, audios y exportaciones usan únicamente el `Speaker_UUID`. Los campos `email`, `nombre` y `cognito_sub` nunca aparecen en ninguna respuesta de API ni en ningún archivo exportado. |
| PV4 | Los nombres de los archivos de audio en S3 se construyen solo con el `Speaker_UUID` y el `respuesta_id`, sin datos personales. |
| PV5 | Los datos recolectados se publicarán con licencia académica abierta para investigación en NMT y ASR. *(DP-9: confirmar si la licencia es CC-BY 4.0 o CC0 con el docente y el equipo legal de Amta.)* |
| PV6 | El colaborador puede pedir que se retiren sus aportes. El procedimiento está descrito en la pantalla de privacidad (pantalla 06). La plataforma no ejecuta la eliminación automáticamente; el equipo administrador la procesa manualmente. *(Decisión pendiente: definir el SLA de respuesta.)* |
| PV7 | Los textos de consentimiento deben reflejar que los hablantes son remunerados por su participación. El texto debe validarse con el docente antes de la Entrega 2. *(DP-2: pendiente.)* |

---

## 6. Restricciones de alcance

### Incluye

- Plataforma web responsive (móvil y escritorio), frontend y backend serverless en AWS.
- Ingreso con Google, consentimiento informado y seudonimización completa.
- Tarjetas de traducción con texto, audio principal, variantes y comentario, con guardado incremental y reanudación.
- Asignación de lotes sin repeticiones por usuario y liberación automática de reservas vencidas.
- Panel de administración: banco de frases, auditoría de muestras, historial de revisiones, dashboard y exportación del dataset.
- Infraestructura reproducible con AWS SAM desplegada en la cuenta del proyecto.

### No incluye

- Entrenamiento o evaluación de modelos de traducción o de voz.
- Generación del idioma o dataset sintético (tarea de otro equipo del proyecto).
- Transcripción automática de audios ni validación automática de traducciones.
- Aplicación nativa Android/iOS.
- Gestión de pagos ni contratos con colaboradores.
- Eliminación automática de datos ante solicitudes de retiro (proceso manual por el equipo admin).

---

## 7. Criterios de éxito globales

1. Un colaborador completa un lote de 20 tarjetas desde un celular sin perder datos, incluso cerrando el navegador a mitad del lote.
2. Ninguna exportación contiene nombres, correos ni identificadores de Cognito.
3. Cada muestra en la exportación tiene al menos una revisión aprobada registrada con revisor (UUID) y fecha.
4. Ningún colaborador recibe un elemento que ya tuvo asignado; ningún elemento supera N_máx respuestas aprobadas.
5. El historial permite responder quién revisó una muestra, qué decidió, por qué y cuándo.
6. El gasto de AWS se mantiene dentro del crédito asignado con alertas activas.
7. El código está versionado en el repositorio, revisado de forma cruzada antes de integrar y desplegado con AWS SAM.

---

## 8. Decisiones pendientes

| ID | Tema | Situación | Propuesta |
|----|------|-----------|-----------|
| DP-1 | Runtime Node.js | Adoptar `nodejs26.x` (Active LTS a diciembre de 2026). Requiere validación de compatibilidad de herramientas y dependencias durante Entrega 1. SC confirma. | Propuesta adoptada técnicamente; pendiente validación práctica de compatibilidad. |
| DP-2 | Texto del consentimiento | Debe reflejar que los hablantes son remunerados. Pendiente validación con el docente. | Validar antes de la Entrega 2. |
| DP-3 | Valores N_objetivo, N_máx y α | No confirmados formalmente. | N_objetivo = 3, N_máx = 5, α = 1. Ajustar según cobertura real. |
| DP-4 | Plazo de liberación de reservas | No confirmado. | 72 horas sin actividad en el lote. |
| DP-5 | Umbral para estado «verificado» | No confirmado. | ≥ 18 de las primeras 20 respuestas revisadas aprobadas (90 %). |
| DP-6 | Tiempo de reserva en auditoría | Sin definir. Evita que dos revisores procesen la misma muestra. | 10 minutos. Revisar con el equipo. |
| DP-7 | Validación de existencia del audio en S3 al guardar respuesta | RESUELTO documentalmente. La Lambda `responses` realiza `HeadObject` antes de guardar la respuesta. | Se utilizará HeadObject. |
| DP-8 | Mecanismo de aprobación automática para colaboradores verificados | Sin definir. | La Lambda `responses` establece `estado_revision = "aprobada"` directamente para las 9 de cada 10 tarjetas no muestreadas. Las aprobaciones automáticas se distinguen mediante `tipo_revision: 'automatica'` y `revisor_id: 'SYSTEM'`. Confirmar con el equipo. |
| DP-9 | Licencia de los datos publicados | No confirmada. | CC-BY 4.0 o CC0. Requiere aprobación de Amta. |
| DP-10 | Nombre definitivo de la app | «Aru» es provisional. | Confirmar con Amta y con un hablante de aymara. |
| DP-11 | Fecha de la Entrega 4 | Coincide con fiestas de fin de año. | Jueves 7 de enero de 2027, por confirmar. |
| DP-12 | Alojamiento del frontend | Amplify Hosting vs S3+CloudFront. | Amplify Hosting por simplicidad. SC debe confirmar. |
| DP-13 | Framework CSS del frontend | No decidido. | Tailwind CSS por velocidad. JB debe confirmar. |

---

*Todos los requisitos F1–F11 tienen cobertura técnica en `specs/design.md` y tareas asignadas en `specs/tasks.md`.*
