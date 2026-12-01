# Aru — Requisitos

**Versión:** 1.0  
**Fuente:** PRD Aru v1.0 (30 nov 2026)  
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
**Criterio de aceptación:** Sin aceptar el consentimiento no se puede acceder a las tarjetas. Las respuestas y audios se guardan solo con el UUID seudónimo. Un colaborador recibe 403 en rutas de administración.

| ID | Requisito |
|----|-----------|
| F1.1 | El sistema permite inicio de sesión exclusivamente con Google mediante AWS Cognito (OAuth 2.0). |
| F1.2 | El sistema permite cierre de sesión explícito. |
| F1.3 | La primera vez que un usuario accede, se muestra la pantalla de consentimiento informado; no puede continuar sin aceptarlo. |
| F1.4 | El sistema guarda la versión del consentimiento aceptada y la fecha/hora de aceptación. |
| F1.5 | Al registrarse se genera un UUID seudónimo que es el único identificador visible en respuestas, audios y exportaciones. |
| F1.6 | El perfil del colaborador incluye campos opcionales: región/variante del aymara (La Paz/Altiplano, Oruro, Potosí, Cochabamba, otra) y forma de aprendizaje. |
| F1.7 | El sistema implementa tres grupos de Cognito: Admins, Reviewers y Collaborators. |
| F1.8 | El control de acceso se verifica en el frontend (rutas protegidas) y en cada función Lambda (validación del token + grupo). |

### F2. Selección de lote y asignación sin repeticiones
**Entrega:** 1–3  
**Criterio de aceptación:** El usuario recibe exactamente N elementos no respondidos. Ante competencia por el último cupo, solo uno obtiene el lote. Las reservas vencidas vuelven a estar disponibles.

| ID | Requisito |
|----|-----------|
| F2.1 | El colaborador elige el tamaño de su lote: 10, 20, 50, 100 o 500 elementos. |
| F2.2 | Si el colaborador tiene un lote activo, el sistema le ofrece continuar en la tarjeta exacta donde quedó. |
| F2.3 | Un usuario nunca recibe dos veces el mismo elemento dentro de la plataforma. |
| F2.4 | Las reservas de lotes que llevan más de 72 horas sin actividad se liberan automáticamente y los elementos vuelven a la cola. *(Decisión pendiente: confirmar el plazo exacto.)* |
| F2.5 | Las asignaciones concurrentes usan escrituras condicionales en DynamoDB para garantizar atomicidad; si dos usuarios piden el último cupo, solo uno lo obtiene. |

### F3. Tarjeta de traducción
**Entrega:** 1–2  
**Criterio de aceptación:** No se puede guardar sin traducción principal y audio. Las variantes y el comentario se guardan cuando se completan. Los botones de caracteres especiales insertan el carácter en la posición del cursor.

| ID | Requisito |
|----|-----------|
| F3.1 | Cada tarjeta muestra: indicador de progreso («Frase X de N»), categoría, tipo (palabra o frase) y texto en español. |
| F3.2 | Campo de texto para la traducción al aymara con botones que insertan ä, ï, ü y el apóstrofo de consonantes glotalizadas (k', t', p', ch', q') en la posición del cursor. |
| F3.3 | Grabador de audio usando la API MediaRecorder del navegador, con acciones: grabar, detener, escuchar y volver a grabar antes de enviar. |
| F3.4 | Sección plegable «Otra traducción o variante» que permite agregar una o más variantes; cada variante tiene texto, región opcional y audio opcional. |
| F3.5 | Campo de comentario opcional para el colaborador (contexto de uso, naturalidad de la frase, etc.). |
| F3.6 | Botón «No conozco esta frase / Saltar» que registra el salto sin contarlo como aporte y sin exigir traducción ni audio. |
| F3.7 | La traducción principal y su audio son obligatorios para activar «Guardar y siguiente». |

### F4. Guardado incremental y reanudación
**Entrega:** 1–2  
**Criterio de aceptación:** Al cerrar en la tarjeta 45 de 100 y volver a entrar, se continúa en la 45. Si falla el envío, el texto y el audio no se pierden. El reintento no duplica el registro.

| ID | Requisito |
|----|-----------|
| F4.1 | Al pulsar «Guardar y siguiente», el texto y el audio se persisten en AWS antes de avanzar a la siguiente tarjeta. |
| F4.2 | El audio se sube directamente a S3 mediante presigned URL; el servidor web nunca recibe el archivo de audio. |
| F4.3 | Si el envío falla, la tarjeta conserva el texto y el audio ingresados y muestra la opción de reintentar. |
| F4.4 | Cada envío incluye una clave de idempotencia para evitar registros duplicados en caso de reintento. |
| F4.5 | Al volver a entrar, el sistema retoma el lote activo en la siguiente tarjeta pendiente. |
| F4.6 | Al terminar el lote se muestra una pantalla de felicitación con el total aportado y las opciones «Pedir otro lote» y «Salir». |

### F5. Banco de palabras y frases
**Entrega:** 3  
**Criterio de aceptación:** Un CSV con una fila inválida importa las filas válidas y muestra el error de la inválida.

| ID | Requisito |
|----|-----------|
| F5.1 | Carga masiva por CSV o Excel con columnas `texto_es`, `tipo` (palabra o frase) y `categoría`. |
| F5.2 | La importación valida cada fila y devuelve un resumen con el total importado, el total rechazado y el motivo de cada rechazo. |
| F5.3 | Formulario para añadir una palabra o frase individual. |
| F5.4 | Tabla del banco con columnas: estado (pendiente, asignada, completada, rechazada), contador de textos recibidos y contador de audios recibidos. |

### F6. Auditoría de muestras
**Entrega:** 4  
**Criterio de aceptación:** No se puede rechazar sin motivo ni comentario. Cada decisión registra revisor, motivo, comentario y fecha. Una muestra rechazada vuelve a la cola.

| ID | Requisito |
|----|-----------|
| F6.1 | La pantalla de auditoría muestra una muestra a la vez: frase en español, traducción, variantes, comentario del colaborador, reproductor de audio e identificador seudónimo. |
| F6.2 | Botones «Aprobar» y «Rechazar» con atajos de teclado (A para aprobar, R para rechazar, Espacio para reproducir audio). |
| F6.3 | Los motivos de rechazo disponibles son: audio inaudible o con ruido, error en el texto, no corresponde a la frase, otro. |
| F6.4 | El comentario del revisor es opcional al aprobar y obligatorio al rechazar. |
| F6.5 | Cada decisión se guarda como un registro nuevo en la tabla Revisiones (nunca se sobrescribe la anterior) con: revisor, decisión, motivo, comentario y fecha. |
| F6.6 | Una muestra rechazada descuenta su aporte de la cobertura del elemento y el elemento vuelve a la cola de asignación. |

### F7. Exportación del dataset
**Entrega:** 3–4  
**Criterio de aceptación:** El archivo no contiene nombres ni correos. Por defecto incluye solo muestras aprobadas. En tres filas aleatorias, el español, la traducción y el audio coinciden.

| ID | Requisito |
|----|-----------|
| F7.1 | El formato de exportación es CSV o JSONL con campos: id, texto en español, traducción, variantes, ruta del audio en S3, región, Speaker_UUID y fecha. |
| F7.2 | Por defecto la exportación incluye solo muestras aprobadas; opcionalmente incluye todas con su estado. |
| F7.3 | La exportación nunca incluye nombres, correos ni identificadores de Cognito. |
| F7.4 | Solo los administradores pueden iniciar la exportación. |
| F7.5 | El endpoint genera el archivo y devuelve una URL de descarga (presigned URL de S3). |

---

## 2. Requisitos funcionales P1 — Importantes

### F8. Historial de revisiones
**Entrega:** 4  
**Criterio de aceptación:** Filtrar por revisor y decisión devuelve las filas correctas. Cambiar una decisión conserva la anterior en la línea de tiempo.

| ID | Requisito |
|----|-----------|
| F8.1 | Lista paginada de todas las decisiones con filtros por: revisor, decisión, motivo, categoría y fecha; y búsqueda por frase. |
| F8.2 | Resumen por revisor: cantidad de aprobadas, rechazadas y tasa de aprobación. |
| F8.3 | Panel de detalle con la línea de tiempo de decisiones de una muestra (cada entrada muestra revisor, decisión, motivo y fecha en orden cronológico). |
| F8.4 | Exportación del historial a CSV. |

### F9. Asignación ponderada por cobertura
**Entrega:** 3  
**Criterio de aceptación:** En simulación con 1.000 lotes, ningún elemento supera N_máx y la cobertura es más uniforme que con selección aleatoria.

| ID | Requisito |
|----|-----------|
| F9.1 | Cada elemento tiene una meta de traducciones N_objetivo y un tope N_máx (propuesta: 3 y 5 respectivamente). *(Decisión pendiente: confirmar valores.)* |
| F9.2 | El peso de selección es `peso = 1 / (1 + veces_recolectada)^α` con α propuesto = 1; los pesos se normalizan como probabilidades. *(Decisión pendiente: confirmar α.)* |
| F9.3 | Un elemento deja de asignarse al alcanzar N_máx. |
| F9.4 | Las reservas concurrentes activas de un elemento no pueden superar las traducciones que le faltan para alcanzar N_máx. |

### F10. Colaborador verificado
**Entrega:** 4  
**Criterio de aceptación:** Tras 20 muestras aprobadas, solo una de cada diez nuevas entra a la cola de auditoría.

| ID | Requisito |
|----|-----------|
| F10.1 | Se revisan las primeras 20 respuestas de cada colaborador nuevo. |
| F10.2 | Si al menos el 90 % de esas 20 muestras son aprobadas, el colaborador pasa a estado «Verificado» y solo una de cada diez nuevas tarjetas entra a la cola de auditoría. *(Decisión pendiente: confirmar umbral.)* |
| F10.3 | Un administrador puede revertir manualmente el estado verificado de un colaborador. |

### F11. Dashboard de monitoreo
**Entrega:** 3  
**Criterio de aceptación:** Los totales del dashboard coinciden con un conteo directo en DynamoDB.

| ID | Requisito |
|----|-----------|
| F11.1 | Indicador de progreso global hacia las 100.000 muestras. |
| F11.2 | Métricas visibles: colaboradores activos, horas de audio acumuladas, muestras aprobadas y muestras pendientes de revisión. |
| F11.3 | Desglose del avance por variante dialectal, por categoría y por tipo (palabra o frase). |

---

## 3. Requisitos funcionales P2 — Baja prioridad

| ID | Funcionalidad | Descripción |
|----|---------------|-------------|
| F12 | Métricas de distribución | Histograma de traducciones por elemento, coeficiente de variación y porcentaje de elementos que alcanzaron N_objetivo. |
| F13 | Descarte de audios | Mover audios rechazados a un prefijo/bucket de descartados con regla de expiración en S3. |
| F14 | Modo sin conexión | Cola local de tarjetas que se sincroniza al recuperar la conexión (Service Worker o localStorage). |
| F15 | Notificaciones | Correo al colaborador cuando se le asignan revisiones o cuando queda verificado (SES o similar). |

*Los requisitos P2 no forman parte del MVP ni de las cuatro entregas semanales comprometidas. Se abordan solo si las entregas P0 y P1 están completamente estables.*

---

## 4. Requisitos no funcionales

| ID | Categoría | Requisito |
|----|-----------|-----------|
| NF1 | Mobile-first | La interfaz funciona en Chrome para Android y Safari para iOS desde 360 px de ancho; los botones táctiles tienen mínimo 48 px. |
| NF2 | Audio | Se aceptan WebM/Opus (Chrome/Android) y MP4/AAC (Safari/iOS). La duración máxima por grabación es 30 segundos. La conversión a WAV 16 kHz se realiza al exportar, no en tiempo real. |
| NF3 | Conectividad | Una tarjeta debe guardarse correctamente en conexión 3G. Los reintentos son automáticos y visibles para el usuario. |
| NF4 | Rendimiento | Carga inicial < 3 s en 4G. Avance entre tarjetas < 1 s (sin contar subida de audio). |
| NF5 | Seguridad | HTTPS en todo el sitio. Bucket S3 privado. Presigned URLs con vencimiento ≤ 15 minutos. Validación de grupo en cada Lambda. Ninguna clave de acceso en el repositorio. |
| NF6 | Costos | Alerta en AWS Budgets antes de alcanzar USD 20. Tablas DynamoDB en modo bajo demanda. Todos los recursos en us-east-2. |
| NF7 | Idioma y codificación | Interfaz en español con saludos opcionales en aymara. Textos en UTF-8 NFC para preservar ä, ï, ü y apóstrofos. |
| NF8 | Accesibilidad | Contraste nivel AA. Etiquetas ARIA en todos los controles de audio. |
| NF9 | Infraestructura | Toda la infraestructura definida como código con AWS SAM. Desplegada en la cuenta «Paper A Dev». |

---

## 5. Requisitos de privacidad y ética

| ID | Requisito |
|----|-----------|
| PV1 | El consentimiento informado es obligatorio, versionado y se registra con fecha exacta. |
| PV2 | La tabla Usuarios es privada; solo los administradores tienen permiso de lectura sobre ella. |
| PV3 | Respuestas, audios y exportaciones usan únicamente el Speaker_UUID; nunca nombres, correos ni sub de Cognito. |
| PV4 | Los nombres de los archivos de audio en S3 se construyen solo con el UUID y el ID de la respuesta. |
| PV5 | Los datos se publican con licencia académica abierta (CC-BY 4.0 o CC0) solo para investigación en NMT y ASR. |
| PV6 | El colaborador puede pedir la retirada de sus aportes; el procedimiento se describe en la pantalla de privacidad (pantalla 06 del mockup). |
| PV7 | La remuneración de los hablantes ya está prevista en la arquitectura v2.3; los textos de consentimiento deben validarse con el docente antes de la Entrega 2. *(Decisión pendiente.)* |

---

## 6. Restricciones de alcance

### Incluye
- Plataforma web responsive (móvil y escritorio), frontend y backend serverless en AWS.
- Ingreso con Google, consentimiento informado y seudonimización completa.
- Tarjetas de traducción con texto, audio, variantes y comentario, y guardado incremental.
- Asignación de lotes sin repeticiones y liberación automática de reservas vencidas.
- Panel de administración: banco de frases, auditoría, historial de revisiones, dashboard y exportación.
- Infraestructura reproducible con AWS SAM desplegada en la cuenta del proyecto.

### No incluye
- Entrenamiento o evaluación de modelos de traducción o de voz.
- Generación del idioma o dataset sintético (tarea de otro equipo).
- Transcripción automática de audios o validación automática de traducción.
- Aplicación nativa Android/iOS.
- Gestión de pagos o contratos con colaboradores.

---

## 7. Criterios de éxito globales

1. Un colaborador completa un lote de 20 tarjetas desde el celular sin perder datos, incluso cerrando el navegador a mitad del lote.
2. Ninguna exportación contiene nombres, correos ni identificadores de Cognito.
3. Cada muestra exportada tiene una revisión aprobada registrada con revisor y fecha.
4. Ningún usuario recibe dos veces el mismo elemento; ningún elemento supera N_máx.
5. El historial permite responder quién aprobó o rechazó una muestra, por qué y cuándo.
6. El gasto de AWS se mantiene dentro del crédito asignado con alertas activas.
7. El código está versionado, se revisa cruzadamente antes de integrar y se despliega con AWS SAM.

---

## 8. Decisiones pendientes

| Tema | Situación | Propuesta |
|------|-----------|-----------|
| Texto del consentimiento | Debe validarse con el docente antes de la Entrega 2, reflejando que los hablantes son remunerados. | Validar en la semana previa a la Entrega 2. |
| Valores N_objetivo, N_máx y α | No confirmados formalmente. | N_objetivo = 3, N_máx = 5, α = 1; ajustar según cobertura real. |
| Plazo de liberación de reservas | No confirmado. | 72 horas sin actividad. |
| Umbral para estado «verificado» | No confirmado. | 90 % de aprobación en las primeras 20 muestras. |
| Nombre definitivo de la app | «Aru» es provisional. | Confirmar con Amta y con un hablante de aymara. |
| Fecha de la Entrega 4 | Coincide con fiestas de fin de año. | Jueves 7 de enero de 2027, por confirmar con el equipo. |

---

*Todos los requisitos F1–F11 tienen cobertura en el diseño (`design.md`) y tareas asignadas en `tasks.md`.*
