# Aru — Product Requirements Document

**Versión:** 1.3  
**Versiones anteriores:** v1.0 (`PRD_Aru_Amta.docx.md`), v1.1, v1.2  
**Fecha:** diciembre de 2026  
**Equipo:** Joaquin Bermejo, Sebastián Chacón, Leonardo Carrillo  
**Documentos relacionados:** `specs/requirements.md` v1.3 · `specs/design.md` v1.3 · mockups en Figma (pantallas 01–12)

---

## 1. Descripción del producto

Aru (en aymara: «palabra», «voz», «lengua») es una plataforma web mobile-first donde hablantes nativos de aymara boliviano traducen palabras y frases del español al aymara, por escrito y en audio. Cada aporte se guarda inmediatamente en AWS y, tras revisión del equipo, pasa a formar parte de un corpus paralelo para entrenar y evaluar modelos de traducción automática (NMT) y reconocimiento de voz (ASR). La meta es 100.000 muestras aprobadas.

---

## 2. Objetivos

1. Ofrecer un ingreso simple con Google y un consentimiento informado obligatorio antes de cualquier aporte.
2. Presentar palabras y frases en español una por una y capturar la traducción escrita, el audio de pronunciación, variantes dialectales opcionales y un comentario.
3. Confirmar cada tarjeta en AWS antes de avanzar y permitir reanudar el lote exactamente donde quedó.
4. Repartir lotes sin repeticiones por usuario, priorizando los elementos con menos traducciones aprobadas.
5. Permitir que el equipo apruebe o rechace cada muestra con motivo y comentario, y mantener un historial inmutable de decisiones.
6. Proveer al equipo administrador las herramientas para cargar el banco de frases, monitorear el avance y exportar el dataset seudonimizado.

---

## 3. Roles de usuario

### 3.1 Administrador

Acceso total al panel de administración.

- Carga el banco de palabras y frases (CSV, Excel o entrada individual).
- Consulta el dashboard de avance y cobertura.
- Gestiona colaboradores: `estado_verificacion`, `estado_cuenta`, suspensión y reversión.
- Exporta el dataset.
- Puede realizar todo lo que hace un Revisor.

### 3.2 Revisor

- Accede a la pantalla de auditoría y al historial de revisiones.
- Aprueba o rechaza muestras. Al rechazar indica un motivo y escribe un comentario obligatorio.
- Puede emitir una nueva decisión sobre una muestra ya revisada; la decisión anterior se conserva en el historial.
- No carga frases, no gestiona usuarios y no exporta el dataset.

### 3.3 Colaborador (hablante nativo)

- Ingresa con Google, acepta el consentimiento e indica opcionalmente su región o variante.
- Elige el tamaño de su lote y traduce tarjeta por tarjeta.
- Solo ve sus propios aportes y su progreso. No accede a datos de otros usuarios ni al panel de administración.
- Tiene dos campos de estado independientes: `estado_verificacion` (`"nuevo"` | `"verificado"`) y `estado_cuenta` (`"activo"` | `"suspendido"`).

---

## 4. Funcionalidades

### P0 — Obligatorio (MVP)

| ID | Funcionalidad | Qué hace |
|----|--------------|----------|
| F1 | Autenticación, consentimiento y perfil | Inicio de sesión con Google (Cognito OAuth 2.0), cierre de sesión, pantalla de consentimiento informado obligatoria la primera vez, generación de Speaker_UUID seudónimo, perfil opcional con región y forma de aprendizaje, control de acceso por grupo en rutas y en cada Lambda. |
| F2 | Selección de lote y asignación sin repeticiones | Lotes de 10, 20, 50, 100 o 500 elementos. Un colaborador nunca recibe un elemento que ya haya tenido asignado. Si hay menos elementos disponibles que los solicitados, el sistema crea un lote parcial con todos los disponibles e informa al usuario. Si no hay ningún elemento disponible, no se crea el lote. Reanudación del lote activo. Escrituras condicionales en DynamoDB para concurrencia. Liberación automática de reservas tras 72 h sin actividad. Recuperación de lotes con estado `fallido`. |
| F3 | Tarjeta de traducción | Muestra progreso, categoría, tipo y texto en español. Campo de traducción con botones de caracteres especiales. Grabador de audio (MediaRecorder). Sección plegable de variantes. Campo de comentario. Botón «Saltar». |
| F4 | Guardado incremental y reanudación | El frontend genera un `respuesta_id` como UUID v4 antes de solicitar la presigned POST URL. El mismo UUID se usa en `POST /audio-upload-url` y en `POST /responses`. Subida de audio a S3 y guardado en DynamoDB antes de avanzar. Presigned POST para audio con límite de 10 MB. Reintentos con clave de idempotencia. Reanudación exacta al volver a entrar. Pantalla de fin de lote. |
| F5 | Banco de palabras y frases | Carga masiva por CSV o Excel con validación por fila. Formulario de entrada individual. Tabla con estado y contadores. |
| F6 | Auditoría de muestras | Una muestra a la vez con reproductor de audio. Aprobar / Rechazar con atajos de teclado. Motivos de rechazo predefinidos. Comentario obligatorio al rechazar. Reserva temporal para evitar revisiones simultáneas, con verificación de que el revisor correcto emite la decisión. Historial inmutable. Un revisor puede emitir una nueva decisión sobre una muestra ya revisada mediante `POST /reviews/{respuesta_id}/reserve` seguido de `POST /reviews`. Cada nueva decisión es un registro inmutable. |
| F7 | Exportación del dataset | CSV o JSONL con Speaker_UUID, sin nombres ni correos. Solo muestras aprobadas por defecto. Generación en S3 con presigned GET URL. Solo Admins. |

### P1 — Importante (si el MVP está estable)

| ID | Funcionalidad | Qué hace |
|----|--------------|----------|
| F8 | Historial de revisiones | Lista paginada con filtros por revisor, decisión, motivo y fecha. Resumen por revisor. Línea de tiempo cronológica por muestra. Exportación a CSV. Un revisor puede emitir una nueva decisión sobre una muestra ya revisada mediante `POST /reviews/{respuesta_id}/reserve` seguido de `POST /reviews`; cada nueva decisión es un registro inmutable. |
| F9 | Asignación ponderada por cobertura | Las reglas de cobertura (N_obj, N_máx, exclusión de elementos saturados) forman parte del flujo P0. La selección probabilística ponderada de F9.2 es P1 y se activa solo cuando el MVP esté estable. Durante el MVP se usa selección priorizando menor cobertura con desempate aleatorio. Peso de selección inversamente proporcional a las respuestas aprobadas. Tope N_máx por elemento. Escritura condicional para no superar el tope con reservas activas. |
| F10 | Colaborador verificado | Las primeras 20 respuestas de cada colaborador se revisan manualmente. Con ≥ 90 % de aprobación pasa a `estado_verificacion = "verificado"`. Para verificados, 1 de cada 10 respuestas entra a revisión manual; las demás se aprueban automáticamente. Un admin puede revertir la verificación. El campo `estado_cuenta` (`"activo"` | `"suspendido"`) es independiente del `estado_verificacion`; suspender una cuenta no modifica su verificación. Si se aprueba DP-8, las aprobaciones automáticas se distinguen de las revisiones humanas mediante `tipo_revision: 'manual' | 'automatica'`; las exportaciones pueden incluir o excluir aprobaciones automáticas según configuración. |
| F11 | Dashboard de monitoreo | Progreso global hacia 100.000 muestras. Métricas de colaboradores activos, duración de audio, aprobadas y pendientes. Desglose por variante dialectal, categoría y tipo. |

### P2 — Baja prioridad (solo si P0 y P1 están completamente estables)

- **F12. Métricas de distribución:** histograma de respuestas aprobadas por elemento, coeficiente de variación, porcentaje que alcanzó N_objetivo.
- **F13. Descarte de audios:** mover archivos de audio rechazados a un prefijo `descartados/` con regla de expiración en S3.
- **F14. Modo sin conexión:** cola local de tarjetas con sincronización al recuperar la conexión.
- **F15. Notificaciones:** correo al colaborador cuando queda verificado (requiere Amazon SES).

---

## 5. Criterios de aceptación por funcionalidad

| Funcionalidad | Prioridad | Entrega | Criterio de aceptación |
|---------------|-----------|---------|------------------------|
| F1. Autenticación, consentimiento y perfil | P0 | 2 | Sin consentimiento no se accede a las tarjetas. Respuestas y audios usan solo el Speaker_UUID. Un colaborador recibe 403 en rutas de administración. |
| F2. Selección de lote | P0 | 1–3 | El colaborador recibe todos los elementos disponibles hasta el máximo solicitado. Si se crea un lote parcial, la respuesta incluye `partial: true`. Si no hay elementos disponibles, el sistema retorna un error explicativo sin crear lote. Si dos usuarios compiten por el último cupo, solo uno obtiene el lote. Las reservas vencidas vuelven a la cola. Los elementos saltados no se reasignan al mismo usuario. Los lotes con estado `fallido` son recuperados por el cleanup. |
| F3. Tarjeta de traducción | P0 | 1–2 | No se puede guardar sin traducción principal y audio. Las variantes y el comentario se guardan cuando están completos. Los botones insertan el carácter en la posición exacta del cursor. |
| F4. Guardado y reanudación | P0 | 1–2 | Al cerrar en la tarjeta 45 de 100 y volver, se continúa en la 45. Si falla el envío, el texto y el audio no se pierden y el reintento no duplica el registro. La tarjeta no avanza si el guardado en DynamoDB falló. El `respuesta_id` generado por el frontend es el mismo en la presigned POST y en `POST /responses`. |
| F5. Banco de frases | P0 | 3 | Un CSV con una fila inválida importa todas las válidas e informa el motivo de cada rechazo con número de fila. |
| F6. Auditoría | P0 | 4 | No se puede rechazar sin motivo ni comentario. Cada decisión registra revisor, decisión, motivo, comentario y fecha. Una muestra rechazada no incrementa contadores de cobertura. Dos revisores no pueden procesar la misma muestra simultáneamente. Solo el revisor que reservó la muestra puede emitir la decisión. |
| F7. Exportación | P0 | 3–4 | El archivo no contiene nombres, correos ni identificadores de Cognito. Por defecto incluye solo muestras aprobadas. En tres filas aleatorias, el español, la traducción y la ruta del audio coinciden con DynamoDB. |
| F8. Historial de revisiones | P1 | 4 | Filtrar por revisor y decisión retorna las filas correctas. Después de registrar una nueva decisión, la anterior sigue visible en la línea de tiempo. |
| F9. Asignación ponderada | P1 | 3 | En simulación con 1.000 lotes sobre 100 elementos, ninguno supera N_máx aprobadas y la cobertura es más uniforme que con selección aleatoria pura. |
| F10. Colaborador verificado | P1 | 4 | Tras completar y revisar 20 respuestas con ≥ 18 aprobadas, el colaborador pasa a `estado_verificacion = "verificado"` y solo 1 de cada 10 nuevas entra a la cola manual. Suspender la cuenta no altera el `estado_verificacion`. |
| F11. Dashboard | P1 | 3 | Los totales coinciden con un conteo directo en DynamoDB sobre los mismos filtros. |

---

## 6. Flujos principales

### 6.1 Flujo del colaborador

El colaborador entra a la web, inicia sesión con Google y, en su primera visita, acepta el consentimiento informado. Si tiene un lote activo lo retoma desde la tarjeta pendiente; si no, elige cuántos elementos traducirá. En cada tarjeta lee la frase en español, escribe la traducción aymara usando el teclado y los botones de caracteres especiales, graba su pronunciación y opcionalmente agrega variantes y un comentario. Al pulsar «Guardar y siguiente», el audio se sube a S3 y la respuesta se guarda en DynamoDB antes de que la tarjeta avance; si algo falla, puede reintentar sin perder lo escrito ni lo grabado. Al terminar el lote ve su resumen y puede pedir otro lote o salir.

### 6.2 Flujo de auditoría

El revisor abre la pantalla de auditoría. El sistema entrega la siguiente muestra pendiente, priorizando colaboradores nuevos en muestreo, y la reserva a nombre del revisor durante 10 minutos (DP-6). El revisor escucha el audio, lee la traducción y las variantes, y aprueba o rechaza. Al rechazar selecciona un motivo y escribe un comentario. El sistema verifica que quien emite la decisión es el revisor que tiene la reserva activa, registra la decisión de forma inmutable y actualiza el estado de la muestra. Si el revisor necesita emitir una nueva decisión sobre una muestra ya revisada, utiliza `POST /reviews/{respuesta_id}/reserve` para reservarla y luego `POST /reviews` para registrar la nueva decisión; la decisión anterior se conserva en el historial.

### 6.3 Flujo de administración

El administrador carga el banco de frases en CSV o de forma individual desde la pantalla de banco. Monitorea el avance en el dashboard. Cuando necesita el dataset, genera la exportación eligiendo formato y filtro, descarga el archivo por presigned URL durante 1 hora y verifica que no contiene datos personales. Desde la pantalla de colaboradores puede revertir verificaciones (`estado_verificacion`) o suspender cuentas (`estado_cuenta`), de forma independiente.

---

## 7. Arquitectura del sistema

| Componente | Servicio AWS | Responsabilidad |
|------------|-------------|-----------------|
| Frontend | AWS Amplify Hosting (DP-12) | SPA React servida con HTTPS. Configurado por separado del stack SAM. |
| Autenticación | Amazon Cognito + Google OAuth | Inicio de sesión y grupos Admins, Reviewers, Collaborators. |
| API | Amazon API Gateway HTTP API + autorizador JWT | Expone las rutas REST. Valida el token en cada solicitud. |
| Lógica | AWS Lambda Node.js 26.x + TypeScript | 10 funciones: me, batches, responses, upload-url, lexicon, reviews, metrics, export, users, batch-cleanup. A diciembre de 2026, Node.js 26.x es Active LTS en AWS Lambda. |
| Datos | Amazon DynamoDB (modo bajo demanda) | 7 tablas: Lexico_Base, Usuarios, Lotes, Asignaciones, Respuestas, Revisiones, Idempotency. |
| Audios | Amazon S3 (bucket privado, SSE-S3) | Archivos de audio subidos mediante presigned POST. Exportaciones en prefijo `exports/`. |
| Infraestructura | AWS SAM | Define y despliega todos los recursos del backend desde el repositorio. |
| Monitoreo | AWS Budgets + CloudWatch | Alertas de presupuesto (USD 15 y USD 19) y de errores en Lambdas. |

> **Amplify Hosting no es un recurso SAM.** Se configura una sola vez apuntando al repositorio. Los outputs SAM (`ApiBaseUrl`, `UserPoolId`, `UserPoolClientId`, `CognitoHostedUIDomain`) se cargan como variables de entorno en Amplify. Ver DP-12.

---

## 8. Pantallas (mockups en Figma)

| # | Pantalla | Rol | Formatos |
|---|----------|-----|----------|
| 01 | Ingreso con Google | Colaborador | Móvil y escritorio |
| 02 | Consentimiento informado | Colaborador | Móvil y escritorio |
| 03 | Elegir lote / continuar lote | Colaborador | Móvil y escritorio |
| 04 | Tarjeta de traducción | Colaborador | Móvil y escritorio |
| 05 | Fin de lote | Colaborador | Móvil y escritorio |
| 06 | Privacidad y retiro de aportes | Colaborador | Móvil y escritorio |
| 07 | Dashboard | Administrador | Móvil y escritorio |
| 08 | Auditoría | Revisor, Administrador | Móvil y escritorio |
| 09 | Banco de frases | Administrador | Móvil y escritorio |
| 10 | Colaboradores | Administrador | Móvil y escritorio |
| 11 | Exportar dataset | Administrador | Móvil y escritorio |
| 12 | Historial de revisiones | Revisor, Administrador | Móvil y escritorio |

**Identidad visual:** granate `#9E1B32` (primario), azul Titicaca `#1F4E79` (secundario), amarillo quinua `#E8A33D` (acento), verde puna `#3C7A4A` (éxito), fondo arena `#F7F1E8`. Tipografía Inter.

---

## 9. Requisitos no funcionales

- **Mobile-first (NF1):** funciona en Chrome para Android y Safari para iOS desde 360 px de ancho. Botones táctiles mínimo 48 px de alto.
- **Audio (NF2):** acepta `audio/webm` (Chrome/Android) y `audio/mp4` (Safari/iOS). Duración máxima 30 s. Tamaño máximo 10 MB, aplicado mediante condición `content-length-range` en presigned POST. La duración se guarda en segundos en la respuesta. La conversión a WAV 16 kHz ocurre al exportar, no en tiempo real.
- **Conectividad (NF3):** una tarjeta debe poder guardarse correctamente en conexión 3G. Los reintentos son automáticos y visibles para el usuario.
- **Rendimiento (NF4):** carga inicial < 3 s en 4G. Avance entre tarjetas (sin contar subida de audio) < 1 s.
- **Seguridad (NF5):** HTTPS en todo el sitio. Bucket S3 privado con Block Public Access. Las presigned URLs de subida de audio y reproducción en auditoría tienen TTL ≤ 15 minutos. Las URLs de descarga de exportaciones tienen TTL de 1 hora (excepción explícita). Validación de grupo en cada Lambda. Ninguna clave de acceso AWS en el repositorio.
- **Costos (NF6):** alertas en AWS Budgets a USD 15 (temprana) y USD 19 (crítica). DynamoDB en modo bajo demanda. Todos los recursos en us-east-2.
- **Idioma y codificación (NF7):** interfaz en español. Textos en UTF-8 con normalización NFC para preservar ä, ï, ü y apóstrofos glotalizados.
- **Accesibilidad (NF8):** contraste de texto nivel AA. Etiquetas ARIA en todos los controles de audio.
- **Infraestructura (NF9):** toda la infraestructura del backend definida con AWS SAM y desplegada en la cuenta «Paper A Dev». Amplify Hosting se configura por separado.

---

## 10. Privacidad y ética

- El consentimiento informado es obligatorio, versionado y se registra con fecha exacta (ISO 8601, UTC). El texto debe reflejar que los hablantes son remunerados y validarse con el docente antes de la Entrega 2 (DP-2).
- La tabla `Usuarios` es privada. Solo las Lambdas `me`, `reviews`, `export`, `users`, `responses` y `batches` tienen permiso IAM para acceder a ella, con el alcance mínimo necesario en cada caso.
- Respuestas, audios y exportaciones usan únicamente el Speaker_UUID. Los campos `email`, `nombre` y `cognito_sub` nunca aparecen en ninguna respuesta de API ni en ningún archivo exportado.
- Los nombres de los archivos de audio en S3 se construyen solo con el Speaker_UUID y el respuesta_id.
- El colaborador puede pedir el retiro de sus aportes. El procedimiento está en la pantalla 06. La ejecución es manual por el equipo administrador (DP-SLA pendiente).
- Los datos se publicarán con licencia académica abierta para investigación en NMT y ASR (DP-9: CC-BY 4.0 o CC0, pendiente de aprobación de Amta).

---

## 11. Alcance

### Incluye

- Plataforma web responsive, frontend y backend serverless en AWS.
- Ingreso con Google, consentimiento informado y seudonimización completa.
- Tarjetas de traducción con texto, audio, variantes y comentario, con guardado incremental y reanudación.
- Asignación de lotes sin repeticiones y liberación automática de reservas vencidas.
- Panel de administración: banco de frases, auditoría, historial de revisiones, dashboard y exportación.
- Infraestructura reproducible con AWS SAM desplegada en la cuenta del proyecto.

### No incluye

- Entrenamiento o evaluación de modelos de traducción o de voz.
- Generación del idioma o dataset sintético (tarea de otro equipo del proyecto).
- Transcripción automática de audios ni validación automática de traducciones.
- Aplicación nativa Android/iOS.
- Gestión de pagos o contratos con colaboradores.
- Eliminación automática de datos ante solicitudes de retiro (proceso manual).

---

## 12. Criterios de éxito

1. Un colaborador completa un lote de 20 tarjetas desde un celular sin perder datos, incluso cerrando el navegador a mitad del lote.
2. Ninguna exportación contiene nombres, correos ni identificadores de Cognito.
3. Cada muestra exportada tiene al menos una revisión aprobada registrada con revisor (UUID) y fecha.
4. Ningún colaborador recibe un elemento que ya tuvo asignado; ningún elemento supera N_máx respuestas aprobadas.
5. El historial permite responder quién revisó una muestra, qué decidió, por qué y cuándo.
6. El gasto de AWS se mantiene dentro del crédito asignado con alertas activas.
7. El código está versionado en el repositorio, revisado de forma cruzada antes de integrar y desplegado con AWS SAM.

---

## 13. Decisiones pendientes

| ID | Tema | Propuesta | Estado |
|----|------|-----------|--------|
| DP-1 | Runtime Node.js | Adoptar `nodejs26.x` (Active LTS a diciembre de 2026). | Propuesta adoptada técnicamente; pendiente validación práctica de compatibilidad durante implementación. |
| DP-2 | Texto del consentimiento con remuneración | Debe reflejar que los hablantes son remunerados. | Pendiente: validar con docente antes de Entrega 2. |
| DP-3 | Valores N_objetivo, N_máx y α | N_objetivo = 3, N_máx = 5, α = 1. | Propuestos; pendientes de confirmación del equipo. |
| DP-4 | Plazo liberación reservas | 72 horas sin actividad en el lote. | Propuesto; pendiente confirmación del equipo. |
| DP-5 | Umbral verificación | ≥ 18 de las primeras 20 respuestas revisadas aprobadas (90 %). | Propuesto; pendiente confirmación del equipo. |
| DP-6 | Duración reserva auditoría | 10 minutos. | Propuesto; pendiente confirmación del equipo. |
| DP-7 | HeadObject antes de guardar respuesta | La Lambda `responses` realiza `HeadObject` antes de guardar la respuesta. | RESUELTO documentalmente: se utilizará HeadObject. |
| DP-8 | Aprobación automática para colaboradores verificados | Lambda `responses` establece `estado_revision = "aprobada"` directamente para las 9 de cada 10 tarjetas no muestreadas. Las aprobaciones automáticas se distinguen mediante `tipo_revision: 'automatica'`. | Pendiente de aprobación del equipo. |
| DP-9 | Licencia CC-BY 4.0 o CC0 | CC-BY 4.0 o CC0 para publicación académica. | Pendiente de aprobación de Amta. |
| DP-10 | Nombre definitivo «Aru» | «Aru» es provisional. | Pendiente de confirmación con Amta. |
| DP-11 | Fecha Entrega 4 | Jueves 7 de enero de 2027. | Pendiente confirmación. |
| DP-12 | Amplify Hosting vs S3+CloudFront | Amplify Hosting por simplicidad. | Amplify preferido; SC confirma formalmente. |
| DP-13 | Framework CSS | Tailwind CSS. | Tailwind preferido; JB confirma formalmente. |
