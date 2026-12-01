**Aru**

Product Requirements Document (PRD)

Plataforma web de recolección de traducciones español–aymara (texto y audio) para el proyecto de investigación de **Amta AI**.

**Versión:** 1.0 (borrador para revisión del equipo)

**Fecha:** 30 de noviembre de 2026

**Equipo de desarrollo:** Joaquin Bermejo, Sebastian Chacón, Leonardo Carrillo

**Documentos relacionados:** Planificación Plataforma Amta v2.2 (arquitectura), Plan de implementación (entregas 1–4), mockups en Figma (pantallas 01–12).

**Contenido**

1\. Descripción del Producto

2\. Objetivo

3\. Usuarios del Sistema

4\. Funcionalidades

5\. Resumen de Funcionalidades y Criterios de Aceptación

6\. Flujo del Sistema y Arquitectura

7\. Tecnologías Propuestas

8\. Requerimientos No Funcionales

9\. Privacidad y Ética

10\. Alcance

11\. Criterios de Éxito

12\. Decisiones Pendientes

# **1\. Descripción del Producto**

**Aru** (en aymara: «palabra», «voz», «lengua») es una plataforma web mobile-first donde hablantes nativos de aymara boliviano traducen palabras y frases del español al aymara, por escrito y grabando su voz. Cada aporte se guarda de inmediato en AWS y, tras una revisión del equipo, pasa a formar parte de un corpus paralelo para entrenar y evaluar modelos de traducción automática (NMT) y reconocimiento de voz (ASR).

La plataforma es el instrumento de recolección de datos de un proyecto de investigación de Amta AI que culminará en un paper sobre modelos capaces de entender el aymara. Se diseña para ser simple, específica y alcanzable en cuatro entregas semanales, priorizando el flujo del colaborador y la calidad del dato antes que funciones secundarias.

## **1.1 Contexto**

* El aymara es una lengua **aglutinante** y de bajos recursos digitales: una misma idea puede escribirse y pronunciarse de varias formas según la región y el hablante. Por eso la plataforma no busca una única traducción «correcta», sino capturar la variación de forma controlada.

* En paralelo, otro equipo del proyecto construye un idioma y un dataset **sintéticos** también aglutinantes. Aru aporta el dato real que permite contrastar y validar ese trabajo.

* El docente líder del proyecto contratará a hablantes expertos que completarán lotes de traducción desde su celular o computadora.

* La variante objetivo es el **aymara boliviano**. La plataforma registra la región de cada hablante para analizar la variación dialectal.

## **1.2 Producto de datos esperado**

Un **corpus paralelo de tres vías** en el que cada registro contiene:

1. **Entrada:** palabra o frase en español, cargada por el equipo.

2. **Salida de texto:** traducción escrita en aymara por un hablante nativo, más variantes opcionales.

3. **Salida de audio:** pronunciación grabada por el mismo hablante.

Cada registro lleva además su estado de revisión, la región del hablante y un identificador seudónimo (Speaker\_UUID), sin nombres ni correos. La meta es de **100.000 muestras**.

# **2\. Objetivo**

Desarrollar una plataforma web que permita:

1. **Autenticación simple y consentimiento:** ingreso con Google y aceptación obligatoria del consentimiento informado antes de aportar.

2. **Traducción por tarjetas:** mostrar una palabra o frase a la vez y capturar la traducción escrita, el audio, variantes opcionales y un comentario.

3. **Guardado incremental:** confirmar cada tarjeta en AWS al pasar a la siguiente y retomar el lote exactamente donde quedó.

4. **Asignación equilibrada:** repartir lotes sin repeticiones por usuario, priorizando los elementos con menos traducciones.

5. **Auditoría de calidad:** que el equipo apruebe o rechace cada muestra con motivo y comentario, y que quede un historial de quién decidió qué y por qué.

6. **Administración y exportación:** cargar el banco de frases, monitorear el avance y exportar el dataset seudonimizado con solo las muestras aprobadas.

# **3\. Usuarios del Sistema**

Los permisos se implementan con grupos de AWS Cognito y se verifican tanto en el frontend como en cada función Lambda.

## **3.1 Administrador (equipo del proyecto)**

* Acceso total al panel de administración.

* Carga el banco de palabras y frases (CSV/Excel o individualmente).

* Consulta el dashboard de avance y cobertura.

* Gestiona colaboradores: estado de verificación, reasignación y desactivación.

* Exporta el dataset y puede hacer todo lo que hace un revisor.

## **3.2 Revisor**

* Accede a la pantalla de auditoría y al historial de revisiones.

* Aprueba o rechaza muestras. Al rechazar, debe indicar un motivo y escribir un comentario.

* Puede cambiar una decisión previa; el cambio queda registrado sin borrar la anterior.

* No carga frases, no gestiona usuarios y no exporta el dataset.

## **3.3 Colaborador (hablante nativo)**

* Ingresa con Google, acepta el consentimiento e indica opcionalmente su región o variante.

* Elige el tamaño de su lote y traduce tarjeta por tarjeta.

* Solo ve sus propios aportes y su progreso. No accede a datos de otros usuarios ni al panel.

*Nota: el documento de arquitectura define dos grupos (Admins y Collaborators). Este PRD añade el grupo Reviewers para que el historial de revisiones identifique a cada miembro del equipo y para que los revisores no necesiten permisos de exportación.*

# **4\. Funcionalidades**

Las funcionalidades se priorizan para asegurar un MVP estable. La columna «Entrega» remite al plan de implementación.

## **4.1 P0 — Obligatorio (MVP)**

### **F1. Autenticación, consentimiento y perfil**

* Inicio de sesión con Google mediante AWS Cognito (OAuth 2.0); cierre de sesión.

* Pantalla de consentimiento informado obligatoria la primera vez; se guarda la versión aceptada y la fecha.

* Al registrarse se genera un **UUID seudónimo**. Ese es el único identificador que aparece en respuestas, audios y exportaciones.

* Perfil opcional: región o variante del aymara (La Paz/Altiplano, Oruro, Potosí, Cochabamba, otra) y forma de aprendizaje.

* Control de acceso por grupo (Admins, Reviewers, Collaborators) en rutas y pantallas.

### **F2. Selección de lote y asignación sin repeticiones**

* El colaborador elige 10, 20, 50, 100 o 500 elementos.

* Si tiene un lote activo, se le ofrece continuar en la tarjeta exacta donde quedó.

* Un usuario nunca recibe dos veces el mismo elemento.

* Las reservas de lotes abandonados se liberan tras un plazo configurable (propuesta: 72 horas sin actividad).

* Las actualizaciones de contadores son atómicas: si dos usuarios piden el último cupo, solo uno lo obtiene.

### **F3. Tarjeta de traducción**

* Muestra el progreso («Frase 3 de 20»), la categoría, el tipo (palabra o frase) y la palabra o frase en español.

* Campo de traducción en aymara con botones para insertar caracteres especiales: ä, ï, ü y el apóstrofo de las consonantes glotalizadas (k’, t’, p’, ch’, q’).

* Grabador de audio (API MediaRecorder): grabar, detener, escuchar y volver a grabar antes de enviar.

* **Otra traducción o variante** (requisito del docente): sección plegable para agregar otras formas de escribir o pronunciar lo mismo. Cada variante tiene texto, región opcional y audio opcional.

* **Comentario o sugerencia** opcional del colaborador, por ejemplo sobre el contexto de uso o la naturalidad de la frase.

* Opción «No conozco esta frase / Saltar», que registra el salto sin contarlo como aporte.

* Validación: la traducción principal y su audio son obligatorios para «Guardar y siguiente».

### **F4. Guardado incremental y reanudación**

* Al pulsar «Guardar y siguiente», el texto y el audio se confirman en AWS antes de avanzar.

* El audio se sube directamente a S3 mediante una URL firmada (presigned URL); el servidor web nunca recibe el archivo.

* Si el envío falla, la tarjeta conserva el texto y el audio y ofrece reintentar. Los reintentos usan una clave de idempotencia para no duplicar registros.

* Al volver a entrar, el sistema retoma el lote en la siguiente tarjeta pendiente.

* Al terminar el lote se muestra la pantalla de felicitación, con el total aportado y la opción de pedir otro lote o salir.

### **F5. Banco de palabras y frases**

* Carga masiva por CSV o Excel, con columnas texto\_es, tipo (palabra o frase) y categoría.

* Validación por fila, con un resumen de filas importadas y rechazadas y el motivo de cada rechazo.

* Formulario para añadir una palabra o frase individual.

* Tabla con estado (pendiente, asignada, completada, rechazada) y contadores de textos y audios recibidos.

### **F6. Auditoría de muestras**

* Muestra una muestra a la vez: frase en español, traducción, variantes, comentario del colaborador, reproductor de audio e identificador seudónimo.

* Botones «Aprobar» y «Rechazar», con atajos de teclado (A, R y Espacio para reproducir).

* Motivos de rechazo: audio inaudible o con ruido, error en el texto, no corresponde a la frase, otro.

* **Comentario del revisor:** opcional al aprobar, obligatorio al rechazar.

* Cada decisión se guarda como un registro nuevo en la tabla Revisiones, con el revisor, la decisión, el motivo, el comentario y la fecha. Nunca se sobrescribe una decisión anterior.

* Una muestra rechazada descuenta su aporte de la cobertura del elemento, que vuelve a la cola de asignación.

### **F7. Exportación del dataset**

* Exporta en CSV o JSONL: id, texto en español, traducción, variantes, ruta del audio, región, Speaker\_UUID y fecha.

* Por defecto incluye solo las muestras aprobadas; opcionalmente, todas, con su estado.

* Nunca incluye nombres, correos ni identificadores de Cognito.

* Solo los administradores pueden exportar.

## **4.2 P1 — Importante (si el MVP está estable)**

### **F8. Historial de revisiones**

* Lista de todas las decisiones, con filtros por revisor, decisión, motivo, categoría y fecha, y búsqueda por frase.

* Resumen por revisor: aprobadas, rechazadas y tasa de aprobación.

* Panel de detalle con la línea de tiempo de decisiones de una muestra (por ejemplo: «Lucía rechazó · Audio con ruido» → «Fernando aprobó · Nueva grabación clara»).

* Exportación del historial a CSV.

### **F9. Asignación ponderada por cobertura**

* Cada elemento tiene una meta de traducciones (N\_objetivo, propuesta: 3\) y un tope (N\_máx, propuesta: 5), contadas por separado para texto y audio.

* Peso de selección: peso \= 1 / (1 \+ veces\_recolectada)^α. Los pesos se normalizan como probabilidades.

* Un elemento deja de asignarse al alcanzar N\_máx, y las reservas concurrentes no pueden superar las traducciones que le faltan.

### **F10. Muestreo y colaborador verificado**

* Se revisan las primeras 20 respuestas de cada colaborador nuevo.

* Si la calidad es suficiente (propuesta: al menos 90 % aprobadas), el colaborador pasa a «Verificado» y solo se revisa una de cada diez tarjetas.

* Un administrador puede revertir la verificación.

### **F11. Dashboard de monitoreo**

* Progreso global hacia las 100.000 muestras.

* Colaboradores activos, horas de audio, muestras aprobadas y pendientes de revisión.

* Avance por variante dialectal, por categoría y por tipo (palabra o frase).

## **4.3 P2 — Baja prioridad (nice to have)**

* **F12. Métricas de distribución:** histograma de traducciones por elemento, coeficiente de variación y porcentaje de elementos que alcanzaron N\_objetivo.

* **F13. Descarte de audios:** mover los audios rechazados a un bucket de descartados con regla de expiración.

* **F14. Modo sin conexión:** cola local de tarjetas, que se sincroniza al recuperar la conexión, para zonas rurales con señal intermitente.

* **F15. Notificaciones:** aviso por correo al colaborador cuando se le asignan revisiones o cuando queda verificado.

# **5\. Resumen de Funcionalidades y Criterios de Aceptación**

| Funcionalidad | Prioridad | Entrega | Criterio de aceptación |
| :---- | :---- | :---- | :---- |
| F1. Autenticación, consentimiento y perfil | P0 | 2 | Sin aceptar el consentimiento no se accede a las tarjetas. Las respuestas y los audios se guardan solo con el UUID seudónimo. Un colaborador no puede abrir rutas de administración (la API responde 403). |
| F2. Selección de lote | P0 | 1–3 | El usuario recibe exactamente N elementos que no ha respondido antes. Si dos usuarios piden el último cupo, solo uno lo obtiene. Las reservas vencidas vuelven a estar disponibles. |
| F3. Tarjeta de traducción | P0 | 1–2 | No se puede guardar sin traducción y audio. Las variantes y el comentario se guardan cuando se completan. Los botones de caracteres especiales insertan el carácter en la posición del cursor. |
| F4. Guardado y reanudación | P0 | 1–2 | Al cerrar el navegador en la tarjeta 45 de 100 y volver a entrar, se continúa en la 45\. Si falla el envío, el texto y el audio no se pierden y el reintento no duplica el registro. |
| F5. Banco de frases | P0 | 3 | Un CSV con una fila inválida importa las válidas y muestra el error de la inválida. |
| F6. Auditoría | P0 | 4 | No se puede rechazar sin motivo ni comentario. Cada decisión registra revisor, motivo, comentario y fecha. Una muestra rechazada vuelve a la cola. |
| F7. Exportación | P0 | 3–4 | El archivo no contiene nombres ni correos. Por defecto solo incluye muestras aprobadas. En tres filas tomadas al azar, el español, la traducción y el audio coinciden. |
| F8. Historial de revisiones | P1 | 4 | Filtrar por revisor y decisión devuelve las filas correctas. Cambiar una decisión conserva la anterior en la línea de tiempo. |
| F9. Asignación ponderada | P1 | 3 | En una simulación con 1.000 lotes, ningún elemento supera N\_máx y la cobertura es más uniforme que con una selección al azar. |
| F10. Colaborador verificado | P1 | 4 | Tras 20 muestras aprobadas, solo una de cada diez nuevas entra a la cola de auditoría. |
| F11. Dashboard | P1 | 3 | Los totales del dashboard coinciden con un conteo directo en DynamoDB. |

# **6\. Flujo del Sistema y Arquitectura**

## **6.1 Flujo del colaborador**

1. Entra a la web desde el celular o la computadora e inicia sesión con Google.

2. La primera vez acepta el consentimiento informado y, si quiere, indica su región.

3. Si tiene un lote activo, lo retoma. Si no, elige cuántas frases traducirá.

4. En cada tarjeta lee la frase en español, escribe la traducción, graba el audio y, si quiere, agrega variantes y un comentario.

5. Pulsa «Guardar y siguiente»: el audio se sube a S3, la respuesta se guarda en DynamoDB y la tarjeta avanza.

6. Al terminar el lote ve su resumen y elige otro lote o salir.

## **6.2 Flujo de auditoría**

1. El revisor abre «Auditoría». El sistema le entrega la siguiente muestra pendiente; las de colaboradores en muestreo tienen prioridad.

2. Escucha el audio, compara el texto y las variantes y lee el comentario del colaborador.

3. Aprueba, o rechaza indicando motivo y comentario.

4. El sistema registra la revisión, actualiza contadores y estados y, si corresponde, marca al colaborador como verificado.

5. La decisión aparece en el historial de revisiones.

## **6.3 Pantallas (mockups en Figma)**

| \# | Pantalla | Usuario | Formatos |
| :---- | :---- | :---- | :---- |
| 01 | Ingreso con Google | Colaborador | Móvil y escritorio |
| 02 / 06 | Consentimiento informado y privacidad | Colaborador | Móvil y escritorio |
| 03 | Elegir lote / continuar lote | Colaborador | Móvil y escritorio |
| 04 | Tarjeta de traducción (con variantes y comentario) | Colaborador | Móvil y escritorio |
| 05 | Fin de lote | Colaborador | Móvil y escritorio |
| 07 | Dashboard | Administrador | Móvil y escritorio |
| 08 | Auditoría | Revisor / Administrador | Móvil y escritorio |
| 09 | Banco de frases | Administrador | Móvil y escritorio |
| 10 | Colaboradores | Administrador | Móvil y escritorio |
| 11 | Exportar dataset | Administrador | Móvil y escritorio |
| 12 | Historial de revisiones | Revisor / Administrador | Móvil y escritorio |

Identidad visual: granate aguayo \#9E1B32 (primario), azul Titicaca \#1F4E79 (secundario), amarillo quinua \#E8A33D (acento), verde puna \#3C7A4A (éxito), fondo arena \#F7F1E8, franja geométrica inspirada en el aguayo y logo con chakana. Tipografía Inter.

## **6.4 Arquitectura del Sistema**

Aru sigue una **arquitectura serverless en AWS**, desplegada en la cuenta del proyecto «Paper A Dev» en la región **us-east-2 (Ohio)**. Se eligió porque escala con el número de colaboradores, no requiere mantener servidores y cuesta casi nada mientras no hay uso.

### **6.4.1 Componentes**

| Componente | Servicio AWS | Responsabilidad |
| :---- | :---- | :---- |
| Frontend | AWS Amplify Hosting (o S3 \+ CloudFront) | Aloja la aplicación React con HTTPS, que el micrófono necesita. |
| Autenticación | Amazon Cognito \+ Google OAuth | Inicio de sesión y grupos Admins, Reviewers y Collaborators. |
| API | Amazon API Gateway (HTTP API) \+ autorizador JWT de Cognito | Expone las rutas REST y valida el token en cada solicitud. |
| Lógica | AWS Lambda (Node.js 20 \+ TypeScript) | Lotes, respuestas, URLs firmadas, importación, auditoría, métricas y exportación. |
| Datos | Amazon DynamoDB (bajo demanda) | Banco de frases, usuarios, lotes, respuestas y revisiones. |
| Audios | Amazon S3 (bucket privado, cifrado) | Archivos de audio subidos con URLs firmadas. |
| Infraestructura como código | AWS SAM | Define y despliega toda la infraestructura desde el repositorio. |
| Costos y monitoreo | AWS Budgets \+ CloudWatch | Alerta al acercarse a los USD 20 de crédito y registra los errores de las funciones Lambda. |

### **6.4.2 Modelo de datos (DynamoDB)**

| Tabla | Clave | Campos principales |
| :---- | :---- | :---- |
| Lexico\_Base | palabra\_id | texto\_es, tipo (palabra \| frase), categoria, estado, veces\_texto, veces\_audio, reservas\_activas, creado\_en |
| Usuarios (privada) | user\_id (UUID seudónimo) | cognito\_sub, email, nombre, grupo, variante\_dialectal, consentimiento\_version, consentimiento\_fecha, estado\_verificacion, total\_aportes, total\_aprobados |
| Lotes | lote\_id (GSI por user\_id) | user\_id, palabra\_ids\[\], indice\_actual, estado (activo \| completado \| vencido), ultima\_actividad |
| Respuestas | respuesta\_id (GSI por palabra\_id y por estado\_revision) | palabra\_id, speaker\_uuid, texto\_es, traduccion\_aymara, audio\_key, variantes\[{texto, region, audio\_key}\], comentario, saltada, estado\_revision, timestamp |
| Revisiones (solo inserción) | revision\_id (GSI por respuesta\_id y por revisor\_id) | respuesta\_id, revisor\_id, decision (aprobada \| rechazada), motivo, comentario, fecha |

*Cambios respecto al documento de arquitectura: se agregan las tablas Lotes (para la reanudación exacta) y Revisiones (para el historial), y los campos variantes, comentario y estado\_revision en Respuestas.*

### **6.4.3 API (rutas principales)**

| Método y ruta | Grupo | Descripción |
| :---- | :---- | :---- |
| GET /me | Todos | Perfil, estado del consentimiento y lote activo. |
| POST /consent | Collaborators | Registra la aceptación del consentimiento. |
| PUT /me/profile | Collaborators | Guarda la región o variante. |
| POST /batches | Collaborators | Crea un lote de N elementos. |
| GET /batches/current | Collaborators | Devuelve el lote activo y la tarjeta pendiente. |
| POST /audio-upload-url | Collaborators | Emite una URL firmada de subida a S3. |
| POST /responses | Collaborators | Guarda una tarjeta; requiere clave de idempotencia. |
| POST /admin/lexicon/import | Admins | Importa un CSV o Excel y devuelve el resumen por fila. |
| POST /admin/lexicon | Admins | Añade una palabra o frase individual. |
| GET /review/next | Reviewers, Admins | Entrega la siguiente muestra por revisar. |
| POST /reviews | Reviewers, Admins | Registra una decisión con motivo y comentario. |
| GET /reviews | Reviewers, Admins | Historial con filtros y paginación. |
| GET /admin/metrics | Admins | Datos del dashboard. |
| POST /admin/export | Admins | Genera la exportación y devuelve una URL de descarga. |

### **6.4.4 Estructura de carpetas propuesta**

aru/  
├── frontend/                  \# React \+ Vite \+ TypeScript  
│   └── src/  
│       ├── components/        \# ui/, layout/, common/  
│       ├── features/  
│       │   ├── auth/          \# login, consentimiento, perfil  
│       │   ├── batch/         \# elegir y retomar lote, fin de lote  
│       │   ├── card/          \# tarjeta, variantes, comentario  
│       │   ├── recorder/      \# MediaRecorder, reproducción  
│       │   └── admin/         \# dashboard, auditoría, historial,  
│       │                      \# banco de frases, exportación  
│       ├── services/          \# cliente de la API, subida a S3  
│       ├── hooks/  routes/  styles/  utils/  
│       └── main.tsx  
├── backend/                   \# AWS SAM  
│   ├── template.yaml  
│   └── src/  
│       ├── functions/         \# una carpeta por Lambda:  
│       │                      \# batches, responses, upload-url,  
│       │                      \# lexicon, reviews, metrics, export  
│       └── lib/               \# dynamo, auth, validation, errors  
├── docs/                      \# PRD, specs, tareas  
├── .env.example  
└── README.md

Cada función Lambda separa el **handler** (recibe la solicitud), la **validación** de entrada, el **servicio** (lógica de negocio) y el **repositorio** (acceso a DynamoDB y S3), siguiendo la misma organización por módulos que se usó en SkyNet.

# **7\. Tecnologías Propuestas**

| Capa | Tecnología | Justificación |
| :---- | :---- | :---- |
| Frontend | React \+ Vite \+ TypeScript | La interfaz es un flujo de tarjetas y un panel con tablas y formularios. React permite componentes reutilizables para móvil y escritorio, y Vite agiliza el desarrollo en entregas semanales. |
| Backend | AWS Lambda (Node.js 20 \+ TypeScript) con AWS SAM | Funciones pequeñas para cada ruta; SAM permite probarlas en local (Entrega 1\) y desplegarlas con el mismo código. TypeScript comparte tipos con el frontend. |
| Base de datos | Amazon DynamoDB | Acceso por clave muy rápido, escrituras condicionales para evitar asignaciones duplicadas y cobro por uso. |
| Archivos | Amazon S3 \+ URLs firmadas | Más de 100.000 audios sin pasar por el servidor; un bucket privado con cifrado y control de acceso. |
| Autenticación | Cognito \+ Google OAuth | Los colaboradores ya tienen cuenta de Google; los grupos de Cognito resuelven los roles sin contraseñas propias. |

# **8\. Requerimientos No Funcionales**

* **Mobile-first:** debe funcionar en Chrome para Android y Safari para iOS desde 360 px de ancho, con botones táctiles de 48 px como mínimo.

* **Audio:** Chrome y Android graban en WebM/Opus y Safari en MP4/AAC; se aceptan ambos formatos y la conversión a WAV de 16 kHz para el entrenamiento se hace al exportar. Duración máxima por grabación: 30 segundos.

* **Conectividad:** una tarjeta debe guardarse correctamente con conexión 3G; los reintentos son automáticos y visibles para el usuario.

* **Rendimiento:** la carga inicial debe tomar menos de 3 segundos en 4G, y el avance entre tarjetas menos de 1 segundo, sin contar la subida del audio.

* **Seguridad:** HTTPS en todo el sitio, bucket privado, URLs firmadas con vencimiento de 15 minutos o menos y validación de grupo en cada función Lambda. Ninguna clave de acceso en el repositorio.

* **Costos:** alerta de presupuesto en AWS Budgets antes de alcanzar los USD 20 de crédito, tablas en modo bajo demanda y región us-east-2 para todos los recursos.

* **Idioma:** la interfaz está en español y admite saludos en aymara. Los textos se guardan en UTF-8 (normalización NFC) para conservar ä, ï, ü y apóstrofos.

* **Accesibilidad:** contraste AA y etiquetas en los controles de audio.

# **9\. Privacidad y Ética**

* **Consentimiento informado** obligatorio, versionado y registrado con fecha.

* **Seudonimización por diseño:** la tabla Usuarios es privada y solo los administradores pueden leerla. Respuestas, audios y exportaciones usan únicamente el Speaker\_UUID.

* Los nombres de los archivos de audio en S3 usan el UUID y el id de la respuesta, nunca datos personales.

* Los datos se publicarán con licencia académica abierta (CC-BY 4.0 o CC0) y solo para investigación en NMT y ASR.

* El colaborador puede pedir que se retiren sus aportes; el procedimiento se describe en la pantalla de privacidad.

# **10\. Alcance**

## **10.1 Incluye**

* Plataforma web responsive (móvil y escritorio) con frontend y backend serverless en AWS.

* Ingreso con Google, consentimiento informado y seudonimización.

* Tarjetas de traducción con texto, audio, variantes y comentario, y guardado incremental.

* Asignación de lotes sin repeticiones y liberación de reservas vencidas.

* Panel de administración: banco de frases, auditoría, historial de revisiones, dashboard y exportación.

* Infraestructura reproducible con AWS SAM, desplegada en la cuenta del proyecto.

## **10.2 NO incluye**

* Entrenamiento o evaluación de los modelos de traducción o de voz.

* Generación del idioma o del dataset sintético, que hace otro equipo.

* Transcripción automática de audios o validación automática de la traducción.

* Aplicación nativa para Android o iOS; se usa la web desde el navegador del celular.

* Pagos a los colaboradores o gestión de contratos.

# **11\. Criterios de Éxito**

* Un colaborador completa un lote de 20 tarjetas desde el celular sin perder datos, incluso cerrando el navegador a mitad del lote.

* Ninguna exportación contiene nombres, correos ni identificadores de Cognito.

* Cada muestra exportada tiene una revisión aprobada registrada, con revisor y fecha.

* Ningún usuario recibe dos veces el mismo elemento y ningún elemento supera N\_máx.

* El historial permite responder quién aprobó o rechazó una muestra, por qué y cuándo.

* El gasto de AWS se mantiene dentro del crédito asignado, con alertas activas.

* El código está versionado, se revisa de forma cruzada antes de integrar y se despliega con AWS SAM.

# **12\. Decisiones Pendientes**

| Tema | Situación | Propuesta |
| :---- | :---- | :---- |
| Remuneración | Los hablantes serán contratados. La arquitectura v2.3 ya lo refleja: participación voluntaria, con compensación y derecho a retirarse. | Ajustar el texto de las pantallas de consentimiento en Figma y validarlo con el docente antes de la Entrega 2\. |
| Valores de N\_objetivo, N\_máx y α | Aún no están definidos. | N\_objetivo \= 3, N\_máx \= 5, α \= 1; ajustar según la cobertura real. |
| Plazo de liberación de reservas | La arquitectura dice «varios días». | 72 horas sin actividad. |
| Umbral para «verificado» | La arquitectura habla de 100 % de calidad. | 90 % de aprobación en las primeras 20 muestras, para no bloquear por un solo error de audio. |
| Nombre de la app | «Aru» es provisional. | Confirmarlo con Amta y con un hablante de aymara. |
| Fecha de la Entrega 4 | Coincide con las fiestas de fin de año. | Jueves 7 de enero de 2027, por confirmar. |

