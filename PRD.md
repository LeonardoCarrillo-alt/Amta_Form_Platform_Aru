# Aru — Product Requirements Document

**Versión:** 1.4  
**Versiones anteriores:** v1.0 (`PRD_Aru_Amta.docx.md`), v1.1, v1.2, v1.3  
**Fecha:** diciembre de 2026  
**Equipo de desarrollo:** Joaquin Bermejo · Sebastián Chacón · Leonardo Carrillo  
**Documentos relacionados:** `specs/requirements.md` v1.4 · `specs/design.md` v1.4 · `specs/tasks.md` v1.4 · mockups en Figma (pantallas 01–12) · Planificación Plataforma Amta v2.2

---

## Contenido

1. Descripción del producto
2. Contexto de investigación
3. Problema que resuelve
4. Objetivos
5. Producto de datos esperado
6. Roles de usuario y permisos
7. Funcionalidades P0 — MVP
8. Funcionalidades P1 — Importantes
9. Funcionalidades P2 — Baja prioridad
10. Criterios de aceptación
11. Flujos principales
12. Pantallas y mockups
13. Arquitectura general
14. Modelo de datos resumido
15. Tecnologías propuestas
16. Requisitos no funcionales
17. Privacidad y ética
18. Alcance incluido
19. Alcance excluido
20. Entregas semanales
21. Criterios de éxito
22. Decisiones pendientes
23. Historial de versiones

---

## 1. Descripción del producto

**Aru** (en aymara: «palabra», «voz», «lengua») es una plataforma web mobile-first donde hablantes nativos de aymara boliviano traducen palabras y frases del español al aymara, por escrito y grabando su voz. Cada aporte se guarda de inmediato en AWS y, tras una revisión del equipo, pasa a formar parte de un corpus paralelo para entrenar y evaluar modelos de traducción automática (NMT) y reconocimiento de voz (ASR).

La plataforma es el instrumento principal de recolección de datos del proyecto de investigación de Amta AI, que culminará en un paper sobre modelos capaces de entender y procesar el aymara. Se diseña para ser simple, específica y alcanzable en cuatro entregas semanales, priorizando el flujo del colaborador y la calidad del dato por encima de funciones secundarias.

---

## 2. Contexto de investigación

El aymara es una lengua **aglutinante** de bajos recursos digitales: una misma idea puede escribirse y pronunciarse de varias formas según la región y el hablante. Por esta razón, la plataforma no impone una única traducción «correcta», sino que captura la variación de forma controlada.

La variante objetivo es el **aymara boliviano**. El sistema registra la región de cada hablante para permitir análisis de diferencias dialectales.

En paralelo, otro equipo del proyecto construye un idioma y un dataset **sintéticos** también aglutinantes. Aru aporta el dato real que permite contrastar y validar ese trabajo.

El docente líder del proyecto contratará a hablantes expertos que completarán lotes de traducción desde su celular o computadora. La participación es voluntaria y remunerada, con derecho a retirar los aportes en cualquier momento.

---

## 3. Problema que resuelve

No existen herramientas especializadas para recolectar corpus paralelos de aymara boliviano a escala, con control dialectal, calidad auditada y privacidad de los colaboradores. Las herramientas genéricas de crowdsourcing no soportan el flujo específico de texto+audio+variantes, ni la seudonimización requerida, ni el control de cobertura por elemento.

Aru resuelve esto con una plataforma diseñada desde cero para las necesidades del proyecto: flujo de tarjetas, grabación directa en el navegador, asignación sin repeticiones y auditoría estructurada.

---

## 4. Objetivos

1. **Autenticación y consentimiento:** ingreso con Cognito (correo/contraseña o Google opcional) y aceptación obligatoria del consentimiento informado antes de aportar.
2. **Traducción por tarjetas:** mostrar una palabra o frase a la vez y capturar traducción escrita, audio, variantes opcionales y comentario.
3. **Guardado incremental:** confirmar cada tarjeta en AWS al pasar a la siguiente y retomar el lote exactamente donde quedó.
4. **Asignación equilibrada:** repartir lotes sin repeticiones por usuario, priorizando los elementos con menos traducciones aprobadas.
5. **Auditoría de calidad:** que el equipo apruebe o rechace cada muestra con motivo y comentario, y que quede un historial inmutable de decisiones.
6. **Administración y exportación:** cargar el banco de frases, monitorear el avance y exportar el dataset seudonimizado con solo las muestras aprobadas.

---

## 5. Producto de datos esperado

Un **corpus paralelo de tres vías** donde cada registro contiene:

1. **Entrada:** palabra o frase en español, cargada por el equipo de investigación.
2. **Salida textual:** traducción escrita en aymara por un hablante nativo, más variantes opcionales con región.
3. **Salida de audio:** pronunciación grabada por el mismo hablante.

Cada registro también contiene: estado de revisión, región del hablante, fecha y un identificador seudónimo `Speaker_UUID`. Nunca contiene nombre, correo electrónico ni identificador interno de Cognito.

**Meta:** 100.000 muestras aprobadas.

---

## 6. Roles de usuario y permisos

Los permisos se implementan con grupos de AWS Cognito y se verifican tanto en el frontend como en cada función Lambda.

### 6.1 Administrador (`Admins`)

- Acceso total al panel de administración.
- Carga el banco de palabras y frases (CSV, Excel o individual).
- Consulta el dashboard de avance y cobertura.
- Gestiona colaboradores: estado de verificación, estado de cuenta, reasignación y desactivación.
- Exporta el dataset.
- Puede hacer todo lo que hace un revisor.

### 6.2 Revisor (`Reviewers`)

- Accede a la pantalla de auditoría y al historial de revisiones.
- Aprueba o rechaza muestras. Al rechazar, indica un motivo y escribe un comentario obligatorio.
- Puede emitir una nueva decisión sobre una muestra ya revisada; la decisión anterior se conserva en el historial.
- No carga frases, no gestiona usuarios y no exporta el dataset.

### 6.3 Colaborador (`Collaborators`)

- Ingresa con Cognito (correo/contraseña o Google opcional), acepta el consentimiento e indica opcionalmente su región o variante dialectal.
- Elige el tamaño de su lote y traduce tarjeta por tarjeta.
- Solo ve sus propios aportes y su progreso.
- No accede a datos de otros usuarios ni al panel de administración.

> **Nota sobre grupos:** el documento de arquitectura v2.2 define solo Admins y Collaborators. Este PRD añade Reviewers para que el historial identifique a cada revisor individualmente y para que los revisores no necesiten permisos de exportación.

---

## 7. Funcionalidades P0 — MVP

### F1. Autenticación, consentimiento y perfil
*Entrega: 2*

- Inicio de sesión mediante Cognito Hosted UI: correo/contraseña verificado y Google OAuth opcional (Authorization Code Flow con PKCE). Cierre de sesión explícito.
- Pantalla de consentimiento informado obligatoria la primera vez. No se puede continuar sin aceptarlo. Se guarda la versión del texto y la fecha de aceptación.
- Al registrarse se genera un `Speaker_UUID`. Es el único identificador que aparece en respuestas, audios y exportaciones.
- Perfil opcional: región/variante del aymara (La Paz/Altiplano, Oruro, Potosí, Cochabamba, otra) y forma de aprendizaje del idioma.
- Control de acceso por grupo (`Admins`, `Reviewers`, `Collaborators`) en rutas del frontend y en cada Lambda del backend.

### F2. Selección de lote y asignación sin repeticiones
*Entrega: 1–3*

- El colaborador elige el tamaño de su lote: 10, 20, 50, 100 o 500 elementos.
- Si tiene un lote activo, se le ofrece continuar en la tarjeta exacta donde quedó. No puede crear un segundo lote mientras tenga uno activo.
- Un colaborador nunca recibe un elemento que ya haya tenido asignado previamente, ni respondido ni saltado.
- Si hay menos elementos disponibles que los solicitados, el sistema crea un **lote parcial** con todos los disponibles e informa al usuario (`partial: true`). No se crea ningún lote si el banco tiene cero elementos disponibles.
- Las reservas de lotes abandonados se liberan automáticamente tras 72 horas de inactividad (plazo por confirmar).
- Las asignaciones concurrentes usan escrituras condicionales y bloqueo atómico por usuario para garantizar que dos colaboradores no reciban el mismo cupo simultáneamente.
- Los lotes que no completaron su creación quedan en estado `fallido` y son compensados por el proceso de limpieza.

### F3. Tarjeta de traducción
*Entrega: 1–2*

- Muestra: indicador de progreso («Frase X de N»), categoría, tipo (palabra o frase) y texto en español.
- Campo de traducción al aymara con botones para insertar `ä`, `ï`, `ü` y el apóstrofo de consonantes glotalizadas (`k'`, `t'`, `p'`, `ch'`, `q'`) en la posición exacta del cursor.
- Grabador de audio con la API MediaRecorder del navegador: grabar, detener, escuchar y volver a grabar antes de enviar.
- Sección plegable «Otra traducción o variante» para agregar variantes adicionales: texto obligatorio, región y audio opcionales.
- Campo de comentario opcional del colaborador (contexto de uso, naturalidad de la frase, etc.).
- Botón «Saltar» que registra el salto sin exigir traducción ni audio y sin incrementar contadores de cobertura.
- La traducción principal y el audio principal son obligatorios para habilitar «Guardar y siguiente».

### F4. Guardado incremental y reanudación
*Entrega: 1–2*

- El frontend genera un UUID (`respuesta_id`) antes de solicitar la URL de subida de audio. El mismo UUID se usa en la subida y en el guardado de la respuesta.
- El audio se sube directamente a S3 mediante presigned POST. El servidor web nunca recibe el archivo.
- Si el envío falla, el texto y el audio se conservan localmente y se ofrece reintentar. Los reintentos usan la misma clave de idempotencia para no duplicar registros.
- Al volver a entrar, el sistema retoma el lote activo en la tarjeta exacta donde quedó.
- Al terminar el lote, se muestra la pantalla de felicitación con el total aportado y las opciones «Pedir otro lote» y «Salir».

### F5. Banco de palabras y frases
*Entrega: 3*

- Carga masiva por CSV o Excel con columnas `texto_es`, `tipo` (palabra o frase) y `categoria`.
- Validación independiente por fila: las filas válidas se importan aunque existan inválidas. El resultado muestra total importado, total rechazado y el motivo de cada rechazo.
- Formulario para añadir una palabra o frase individual.
- Tabla del banco con estado (pendiente, asignada, completada, rechazada) y contadores de respuestas de texto y audio recibidas.

### F6. Auditoría de muestras
*Entrega: 4*

- Muestra una muestra a la vez: frase en español, traducción principal, variantes, comentario del colaborador, reproductor de audio y `Speaker_UUID` (nunca nombre ni email).
- Botones Aprobar y Rechazar con atajos de teclado (A, R y Espacio para reproducir).
- Motivos de rechazo predefinidos: «audio inaudible o con ruido», «error en el texto», «no corresponde a la frase», «otro».
- Comentario del revisor: obligatorio al rechazar, opcional al aprobar.
- Cada decisión se guarda como registro inmutable en la tabla `Revisiones`. El estado de la muestra refleja la última decisión registrada.
- El sistema reserva temporalmente la muestra para el revisor que la solicita durante un período fijo (propuesta: 10 minutos), guardando tanto la fecha de expiración como el `Speaker_UUID` del revisor. Solo ese revisor puede emitir la decisión.
- Una muestra rechazada no incrementa los contadores de cobertura del elemento.
- Un revisor puede emitir una nueva decisión sobre una muestra ya revisada mediante un flujo de re-reserva explícito. Los contadores se ajustan según la transición de estado.

### F7. Exportación del dataset
*Entrega: 3–4*

- Formato CSV o JSONL con campos: `respuesta_id`, `texto_es`, `traduccion_aymara`, `variantes`, `audio_key`, `region`, `speaker_uuid`, `timestamp`.
- Por defecto incluye solo muestras aprobadas. Opcionalmente todas con su estado.
- El archivo nunca contiene `email`, `nombre`, `cognito_sub` ni ningún identificador interno.
- Solo los administradores pueden iniciar la exportación.
- Para datasets grandes, el proceso es asíncrono: `POST /admin/export` inicia un trabajo, que se procesa por partes. El estado del trabajo se consulta con `GET /admin/export/{job_id}`.

---

## 8. Funcionalidades P1 — Importantes

*Se implementan cuando el MVP esté estable.*

### F8. Historial de revisiones
*Entrega: 4*

- Lista paginada de todas las decisiones, con filtros por: revisor (`Speaker_UUID`), decisión, motivo, categoría, rango de fechas y búsqueda por texto de la frase.
- Resumen por revisor: aprobadas, rechazadas y tasa de aprobación.
- Panel de detalle con la línea de tiempo cronológica de decisiones de una muestra.
- Exportación del historial filtrado a CSV.

> **Nota técnica:** la búsqueda por texto de frase no tiene soporte eficiente en DynamoDB con los índices actuales. Se implementará con FilterExpression después de la Query del GSI, con paginación completa. Para datasets grandes puede ser lenta. Se documenta como limitación conocida. Una búsqueda full-text requeriría Amazon OpenSearch, que está fuera del presupuesto de USD 20.

### F9. Asignación ponderada por cobertura
*Entrega: 3*

Las **reglas de cobertura** (N_objetivo, N_máx, exclusión de elementos saturados) forman parte del flujo P0 de creación de lotes. Lo que es P1 es la **selección probabilística ponderada**:

- Peso de selección: `peso = 1 / (1 + aprobadas)^α`, con α por confirmar (propuesta: α = 1).
- Los pesos se normalizan como probabilidades antes de seleccionar.
- Durante el MVP, la selección elige entre elementos elegibles priorizando menor cobertura (`aprobadas_texto + aprobadas_audio`) con desempate aleatorio.
- N_objetivo y N_máx son configurables. Propuesta: N_objetivo = 3, N_máx = 5 (por confirmar).

### F10. Colaborador verificado
*Entrega: 4*

- Las primeras 20 respuestas de cada colaborador nuevo se revisan manualmente (el conteo es de respuestas *revisadas*, no enviadas).
- La tabla `Usuarios` mantiene contadores específicos: `primeras_revisiones_completadas` y `primeras_aprobadas`.
- Cuando `primeras_revisiones_completadas == 20` y `primeras_aprobadas >= 18` (≥ 90%), el colaborador pasa a `estado_verificacion: "verificado"`. Si no alcanza el umbral, permanece en `"nuevo"` con revisión manual completa.
- Para colaboradores verificados, 1 de cada 10 respuestas nuevas entra a la cola manual; las 9 restantes se aprueban según lo defina el equipo (DP-8 pendiente).
- Si se activa la aprobación automática, cada aprobación automática crea un registro en `Revisiones` con `tipo_revision: "automatica"` y `revisor_id: "SYSTEM"`, distinguible de revisiones humanas.
- El campo `estado_cuenta` (`"activo"` | `"suspendido"`) es independiente de `estado_verificacion`. Suspender una cuenta no modifica ni elimina su estado de verificación.
- Un administrador puede revertir la verificación, lo que reinicia los contadores de las primeras 20.

### F11. Dashboard de monitoreo
*Entrega: 3*

- Progreso global hacia las 100.000 muestras aprobadas.
- Colaboradores que registraron al menos una respuesta en las **últimas 24 horas** (ventana deslizante, no inicio del día).
- Duración total acumulada de audios aprobados (campo `duracion_audio_seg`).
- Muestras aprobadas y muestras pendientes de revisión.
- Desglose por variante dialectal, categoría y tipo.

---

## 9. Funcionalidades P2 — Baja prioridad

*Fuera del alcance de las cuatro entregas comprometidas. Se abordan solo si P0 y P1 están completamente estables.*

### F12. Métricas de distribución
Histograma de respuestas aprobadas por elemento, coeficiente de variación y porcentaje de elementos que alcanzaron N_objetivo.

### F13. Descarte de audios rechazados
Mover archivos de audio con respuestas rechazadas a un prefijo `descartados/` con regla de expiración en S3, para liberar almacenamiento sin borrar inmediatamente.

### F14. Modo sin conexión
Cola local de tarjetas con sincronización al recuperar la conexión, para zonas rurales con señal intermitente.

### F15. Notificaciones por correo
Dos casos:
1. Aviso al colaborador cuando se le asigna una revisión de sus respuestas.
2. Notificación cuando el colaborador queda verificado.

Requiere Amazon SES u otro servicio de correo. Fuera del presupuesto de USD 20 en desarrollo inicial.

---

## 10. Criterios de aceptación

| Funcionalidad | Prioridad | Entrega | Criterio de aceptación |
|---------------|-----------|---------|------------------------|
| F1. Autenticación, consentimiento y perfil | P0 | 2 | Sin consentimiento no se accede a las tarjetas. Respuestas y audios usan solo `Speaker_UUID`. Un colaborador recibe 403 en rutas de administración. |
| F2. Selección de lote | P0 | 1–3 | El usuario recibe todos los elementos disponibles hasta el máximo. Si hay lote parcial, la respuesta incluye `partial: true`. Si no hay elementos, el sistema retorna error sin crear lote. Dos usuarios compitiendo por el último cupo: solo uno obtiene el lote. |
| F3. Tarjeta de traducción | P0 | 1–2 | No se puede guardar sin traducción principal y audio. Las variantes y el comentario se guardan cuando están completos. Los botones de caracteres insertan en la posición del cursor. |
| F4. Guardado y reanudación | P0 | 1–2 | Al cerrar en la tarjeta 45 de 100 y volver a entrar, se continúa en la 45 con el borrador conservado. Si falla el envío, el reintento no duplica el registro. La tarjeta no avanza si el guardado falló. |
| F5. Banco de frases | P0 | 3 | Un CSV con una fila inválida importa las válidas e informa el error de cada inválida. |
| F6. Auditoría | P0 | 4 | No se puede rechazar sin motivo ni comentario. Cada decisión registra revisor, motivo, comentario y fecha. Una muestra rechazada no incrementa contadores. Dos revisores no pueden procesar la misma muestra simultáneamente. |
| F7. Exportación | P0 | 3–4 | El archivo no contiene PII. Por defecto solo muestras aprobadas. En tres filas aleatorias, el texto, la traducción y la ruta del audio coinciden con DynamoDB. |
| F8. Historial de revisiones | P1 | 4 | Filtrar por revisor y decisión retorna filas correctas. Después de registrar una nueva decisión, la anterior sigue visible en la línea de tiempo. |
| F9. Asignación ponderada | P1 | 3 | En simulación con 1.000 lotes sobre 100 elementos, ningún elemento supera N_máx y la distribución es más uniforme que con selección aleatoria. |
| F10. Colaborador verificado | P1 | 4 | Tras completar y revisar 20 respuestas con ≥ 18 aprobadas, el colaborador pasa a verificado y solo 1 de cada 10 nuevas entra a la cola manual. |
| F11. Dashboard | P1 | 3 | Los totales coinciden con un conteo directo en DynamoDB sobre los mismos filtros. |

---

## 11. Flujos principales

### 11.1 Flujo del colaborador

1. Entra a la web desde su celular o computadora e inicia sesión con Cognito (correo/contraseña o Google opcional).
2. La primera vez acepta el consentimiento informado y, si quiere, indica su región y forma de aprendizaje.
3. Si tiene un lote activo, lo retoma. Si no, elige cuántas frases quiere traducir.
4. En cada tarjeta: lee la frase en español, escribe la traducción, graba el audio y, opcionalmente, agrega variantes y un comentario.
5. Pulsa «Guardar y siguiente»: el audio se sube a S3, la respuesta se guarda en DynamoDB y la tarjeta avanza. Si algo falla, ofrece reintentar conservando todo lo ingresado.
6. Al terminar el lote, ve su resumen y elige otro lote o sale.

### 11.2 Flujo de auditoría

1. El revisor abre «Auditoría». El sistema entrega la siguiente muestra pendiente, priorizando muestras de colaboradores en muestreo inicial.
2. El sistema reserva la muestra para ese revisor durante el período configurado (propuesta: 10 minutos).
3. El revisor escucha el audio, compara la traducción con las variantes y lee el comentario del colaborador.
4. Aprueba, o rechaza indicando motivo y comentario.
5. El sistema registra la decisión de forma inmutable y actualiza contadores y estados.
6. La decisión aparece en el historial de revisiones.

### 11.3 Flujo de administración

1. El administrador carga el banco de palabras y frases (CSV, Excel o individual).
2. Monitorea el avance en el dashboard: cobertura por elemento, colaboradores activos, muestras pendientes.
3. Gestiona colaboradores: revisa el estado de verificación, puede suspender cuentas o revertir verificaciones.
4. Cuando el dataset tiene suficientes muestras aprobadas, exporta el corpus en CSV o JSONL.

---

## 12. Pantallas y mockups

| # | Pantalla | Usuario | Formatos |
|---|----------|---------|----------|
| 01 | Ingreso con Cognito | Colaborador | Móvil y escritorio |
| 02 | Consentimiento informado | Colaborador | Móvil y escritorio |
| 03 | Elegir lote / continuar lote | Colaborador | Móvil y escritorio |
| 04 | Tarjeta de traducción (con variantes y comentario) | Colaborador | Móvil y escritorio |
| 05 | Fin de lote | Colaborador | Móvil y escritorio |
| 06 | Privacidad y retiro de aportes | Colaborador | Móvil y escritorio |
| 07 | Dashboard | Administrador | Móvil y escritorio |
| 08 | Auditoría | Revisor / Administrador | Móvil y escritorio |
| 09 | Banco de frases | Administrador | Móvil y escritorio |
| 10 | Colaboradores | Administrador | Móvil y escritorio |
| 11 | Exportar dataset | Administrador | Móvil y escritorio |
| 12 | Historial de revisiones | Revisor / Administrador | Móvil y escritorio |

**Identidad visual:** granate aguayo `#9E1B32` (primario), azul Titicaca `#1F4E79` (secundario), amarillo quinua `#E8A33D` (acento), verde puna `#3C7A4A` (éxito), fondo arena `#F7F1E8`. Tipografía Inter. Franja geométrica inspirada en el aguayo y logo con referencia a la chakana. La interfaz debe ser amigable, clara y especialmente usable en teléfonos Android e iOS.

---

## 13. Arquitectura general

Aru sigue una arquitectura serverless en AWS, desplegada en la cuenta «Paper A Dev» (Amta AI) en la región **us-east-2 (Ohio)**: la organización de la cuenta bloquea `us-east-1` con una política (SCP). La escala es automática, no hay servidores que administrar y el costo sigue el uso real.

| Componente | Servicio AWS | Responsabilidad |
|------------|-------------|-----------------|
| Frontend | Cloudflare Pages (DP-12) | Aloja la SPA React con HTTPS, en la cuenta de Cloudflare de Amta AI. Configurado separadamente del stack SAM. |
| Autenticación | Amazon Cognito (correo/contraseña + Google opcional) | Login, grupos `Admins`, `Reviewers`, `Collaborators`. Hosted UI. |
| API | Amazon API Gateway (HTTP API) + autorizador JWT | Expone las rutas REST y valida el token en cada solicitud. |
| Lógica | AWS Lambda (Node.js 26.x + TypeScript) | 10 funciones: me, batches, responses, upload-url, lexicon, reviews, metrics, export, users, batch-cleanup. |
| Datos | Amazon DynamoDB (bajo demanda) | 7 tablas: Lexico_Base, Usuarios, Lotes, Asignaciones, Respuestas, Revisiones, Idempotency. |
| Archivos | Amazon S3 (bucket privado, SSE-S3) | Audios y exportaciones. Subida mediante presigned POST. |
| Exportación asíncrona | Amazon SQS + DLQ | Cola de trabajos de exportación con dead-letter queue. |
| Limpieza | Amazon EventBridge + Lambda | Libera lotes vencidos o fallidos cada hora. |
| Infraestructura | AWS SAM | Define y despliega todos los recursos del backend desde el repositorio. |
| Monitoreo y costos | AWS Budgets + CloudWatch | Alertas de presupuesto y de errores en Lambdas. |

> **Runtime:** Node.js 26.x (`nodejs26.x`). Lanzado en mayo de 2026 y Active LTS desde octubre de 2026. Disponible en AWS Lambda. El repositorio ya usa `nodejs26.x`; DP-1 está resuelto y validado en `us-east-2`.

---

## 14. Modelo de datos resumido

| Tabla | Clave primaria | Propósito |
|-------|---------------|-----------|
| `Lexico_Base` | `palabra_id` | Banco de palabras y frases con contadores de cobertura |
| `Usuarios` | `user_id` (Speaker_UUID) | Perfiles, privacidad y estado de verificación |
| `Lotes` | `lote_id` | Seguimiento de lotes activos, vencidos y fallidos |
| `Asignaciones` | `user_id` + `palabra_id` | Historial de asignaciones por usuario (evita repeticiones) |
| `Respuestas` | `respuesta_id` | Traducciones, audios, variantes y estado de revisión |
| `Revisiones` | `revision_id` | Historial inmutable de decisiones de auditoría |
| `Idempotency` | `idempotency_key` | Garantiza atomicidad en el guardado de respuestas |

Ver `specs/design.md` para definición completa de campos, índices y patrones de acceso.

---

## 15. Tecnologías propuestas

| Capa | Tecnología | Justificación |
|------|-----------|---------------|
| Frontend | React + Vite + TypeScript | Componentes reutilizables para móvil y escritorio. Vite agiliza el desarrollo. |
| Estilo | Tailwind CSS (DP-13) | Velocidad de desarrollo, mobile-first. Pendiente confirmación de JB. |
| Backend | AWS Lambda (Node.js 26.x + TypeScript) + AWS SAM | Funciones pequeñas por ruta. Pruebas locales con `sam local`. TypeScript comparte tipos con el frontend. |
| Base de datos | Amazon DynamoDB | Escrituras condicionales para concurrencia. Cobro por uso. Acceso por clave muy rápido. |
| Archivos | Amazon S3 + presigned POST | Más de 100.000 audios sin pasar por el servidor. Bucket privado con cifrado y límite de tamaño. |
| Autenticación | Amazon Cognito (correo/contraseña + Google opcional) | Cognito gestiona las credenciales; Google es opcional. Los grupos resuelven los roles. |
| Exportación | Amazon SQS | Procesamiento asíncrono para datasets grandes sin agotar el timeout de Lambda. |
| Hosting | Cloudflare Pages (DP-12) | HTTPS nativo, compila desde el repositorio de GitHub en cada push a la rama configurada. La librería `aws-amplify` del frontend se usa solo para el login con Cognito, no para el alojamiento. |

---

## 16. Requisitos no funcionales

- **Mobile-first:** funciona en Chrome para Android y Safari para iOS desde 360 px de ancho. Botones táctiles mínimo 48 px.
- **Audio:** WebM/Opus (Chrome) y MP4/AAC (Safari). Duración máxima 30 s. Tamaño máximo 10 MB, impuesto mediante condición `content-length-range` en la presigned POST. La duración se guarda en segundos para métricas. La conversión a WAV 16 kHz para entrenamiento se hace al exportar, no en tiempo real.
- **Conectividad:** guardado correcto en conexión 3G. Reintentos automáticos y visibles para el usuario.
- **Rendimiento:** carga inicial < 3 s en 4G. Avance entre tarjetas (sin contar subida de audio) < 1 s.
- **Seguridad:** HTTPS en todo el sitio. Bucket S3 privado. Presigned URLs de audio con TTL ≤ 15 minutos. Presigned URL de descarga de exportaciones: excepción de TTL de 1 hora. Validación de grupo en cada Lambda. Ninguna clave de acceso AWS en el repositorio.
- **Costos:** alertas en AWS Budgets a USD 15 (temprana) y USD 19 (crítica). DynamoDB en modo bajo demanda. Todos los recursos en us-east-2.
- **Idioma y codificación:** interfaz en español. Textos en UTF-8 NFC para preservar ä, ï, ü y apóstrofos.
- **Accesibilidad:** contraste nivel AA. Etiquetas ARIA en todos los controles de audio.
- **Infraestructura:** toda la infraestructura del backend definida con AWS SAM. El frontend se despliega por separado en Cloudflare Pages (guía: `docs/despliegue.md`).

---

## 17. Privacidad y ética

- **Consentimiento informado** obligatorio, versionado y registrado con fecha exacta (UTC). El texto debe reflejar participación voluntaria, remuneración y derecho de retiro. Pendiente validación del docente (DP-2).
- **Seudonimización por diseño:** la tabla `Usuarios` es privada. Las respuestas, audios y exportaciones usan únicamente el `Speaker_UUID`. Nombre, email y `cognito_sub` nunca salen de la tabla `Usuarios`.
- **Distinción entre seudonimización y anonimización:** el corpus no es completamente anónimo porque existe una tabla privada (`Usuarios`) que relaciona el `Speaker_UUID` con el `cognito_sub` y el email del colaborador. La seudonimización garantiza que el corpus publicado no contenga PII, pero el equipo de investigación puede relacionar anonimizadores con personas si accede a esa tabla.
- Los nombres de los archivos de audio en S3 se construyen solo con el `Speaker_UUID` y el `respuesta_id`.
- Los datos se publicarán con licencia académica abierta para investigación en NMT y ASR. Licencia por confirmar (DP-9).
- El colaborador puede pedir que se retiren sus aportes. El procedimiento está descrito en la pantalla 06 de privacidad. La ejecución es manual por el equipo administrador. Plazo de respuesta por definir.
- Los criterios de aprobación humana y automática deben distinguirse en los registros. Las aprobaciones automáticas se marcan con `tipo_revision: "automatica"`.

---

## 18. Alcance incluido

- Plataforma web responsive (móvil y escritorio), frontend y backend serverless en AWS.
- Ingreso con Cognito (correo/contraseña o Google opcional), consentimiento, seudonimización y perfiles de usuario.
- Tarjetas de traducción con texto, audio, variantes, comentario y guardado incremental con reanudación.
- Asignación de lotes sin repeticiones y liberación automática de reservas.
- Panel de administración: banco de frases, auditoría, historial de revisiones, dashboard y exportación.
- Infraestructura reproducible con AWS SAM desplegada en la cuenta del proyecto.

---

## 19. Alcance excluido

- Entrenamiento o evaluación de modelos de traducción o de voz.
- Generación del idioma o dataset sintético (tarea de otro equipo del proyecto).
- Transcripción automática de audios ni validación automática de traducciones.
- Aplicación nativa Android/iOS.
- Gestión de pagos o contratos con colaboradores (la plataforma no procesa pagos).
- Eliminación automática de datos ante solicitudes de retiro (proceso manual).
- Búsqueda full-text escalable (requeriría Amazon OpenSearch, fuera del presupuesto).

---

## 20. Entregas semanales

| Entrega | Semana | Contenido principal |
|---------|--------|---------------------|
| 1 | 1 | Infraestructura base, Cognito, tablas DynamoDB, S3, API Gateway, librería backend, flujo mínimo local |
| 2 | 2 | Autenticación completa, consentimiento, tarjeta de traducción con audio, guardado incremental, reanudación |
| 3 | 3 | Banco de frases, exportación básica, dashboard, selección ponderada (P1) |
| 4 | 4 | Auditoría completa, historial de revisiones, gestión de colaboradores verificados, despliegue de producción |

> La fecha de la Entrega 4 coincide con las fiestas de fin de año. Propuesta: jueves 7 de enero de 2027. Por confirmar (DP-11).

---

## 21. Criterios de éxito

1. Un colaborador completa un lote de 20 tarjetas desde el celular sin perder datos, incluso cerrando el navegador a mitad del lote.
2. Ninguna exportación contiene nombres, correos ni identificadores de Cognito.
3. Cada muestra exportada tiene al menos una revisión aprobada registrada con revisor y fecha.
4. Ningún colaborador recibe un elemento que ya tuvo asignado; ningún elemento supera N_máx respuestas aprobadas.
5. El historial permite responder quién revisó una muestra, qué decidió, por qué y cuándo.
6. El gasto de AWS se mantiene dentro del crédito asignado con alertas activas.
7. El código está versionado en el repositorio, revisado de forma cruzada antes de integrar y desplegado con AWS SAM.

---

## 22. Decisiones pendientes

| ID | Tema | Responsable de confirmar | Propuesta |
|----|------|--------------------------|-----------|
| DP-1 | Runtime Node.js | SC | **RESUELTO:** `nodejs26.x` actualizado y validado en local y en el despliegue de prueba. |
| DP-2 | Texto del consentimiento con remuneración voluntaria | Docente + equipo | Validar antes de la Entrega 2. |
| DP-3 | Valores N_objetivo = 3, N_máx = 5, α = 1 | Equipo (SC, LC, JB) | Valores propuestos. Ajustar según cobertura real. |
| DP-4 | Plazo de liberación de reservas | Equipo | 72 horas sin actividad. |
| DP-5 | Umbral de verificación = 18 de 20 (90 %) | Equipo | 90 % de las primeras 20 respuestas revisadas. |
| DP-6 | Duración de reserva en auditoría | Equipo | 10 minutos. |
| DP-7 | HeadObject antes de guardar respuesta | — | **RESUELTO:** se usa HeadObject. |
| DP-8 | Aprobación automática para colaboradores verificados | Equipo (antes de activar en producción) | La Lambda `responses` establece `estado_revision = "aprobada"` directamente para las 9 de cada 10 no muestreadas. |
| DP-9 | Licencia de publicación del corpus | Amta + equipo legal | CC-BY 4.0 o CC0. |
| DP-10 | Nombre definitivo de la app | Amta + hablante aymara | «Aru» es provisional. |
| DP-11 | Fecha de la Entrega 4 | Equipo + docente | Jueves 7 de enero de 2027. |
| DP-12 | Alojamiento del frontend | Equipo + Amta AI | **RESUELTO (11-dic-2026):** Cloudflare Pages, en la cuenta de la empresa. Reemplaza a Amplify Hosting, que era la opción preferida inicial. |
| DP-13 | Framework CSS | JB | Tailwind CSS (preferido). JB confirma formalmente. |

---

## 23. Historial de versiones

| Versión | Fecha | Cambios principales |
|---------|-------|---------------------|
| 1.0 | 30 nov 2026 | PRD original. Documento fundacional del equipo. |
| 1.1 | dic 2026 | Agregado grupo Reviewers. Tablas Lotes y Revisiones. Campo variantes en Respuestas. |
| 1.2 | dic 2026 | Separación de contadores recibidas vs aprobadas. Tabla Asignaciones. Campo `en_revision_por`. Tabla Idempotency atómica. Desnormalización en Respuestas. |
| 1.3 | dic 2026 | Lote parcial. `respuesta_id` generado por frontend. Exportación asíncrona con SQS. Separación `estado_verificacion` / `estado_cuenta`. Contadores específicos para primeras 20 respuestas. |
| 1.4 | dic 2026 | **Versión actual.** Restaurado PRD completo según documento original. Runtime corregido a Node.js 26.x (Active LTS). Recuperadas F8 búsqueda por frase y F15 notificaciones completas. Separada cobertura P0 de selección ponderada P1. Aclarada excepción TTL para exportaciones. Tarea explícita de inicialización SAM. |
