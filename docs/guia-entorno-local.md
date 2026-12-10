# Guía: levantar Aru completo en local

Esta guía deja funcionando en tu computadora **todo el proyecto**: frontend, API (SAM Local), base de datos (DynamoDB Local) y S3/SQS (LocalStack). No hace falta una cuenta de AWS ni el login con Google.

Probada en **Windows 11 (Git Bash)** y en **macOS**. En Linux los pasos son los de macOS.

---

## 1. Programas necesarios

| Programa | Versión | Para qué |
|---|---|---|
| Docker Desktop | reciente | Base de datos, S3 y las Lambdas locales |
| Node.js | **26.x** (obligatorio) | Frontend y compilación del backend |
| AWS SAM CLI | reciente (1.17x o más) | Ejecuta la API en local |
| AWS CLI | v2 | Scripts que crean tablas, bucket y colas |
| Python | 3.x | Ayudantes de los scripts |
| Git (y Git Bash en Windows) | cualquiera | Clonar y correr los scripts `.sh` |

### Comprobar lo que tienes

En **Git Bash** (Windows) o en la terminal (macOS):

```bash
docker --version; node --version; sam --version; aws --version; python --version
```

Si alguno dice `command not found`, instálalo:

- **Node 26:** <https://nodejs.org/en/download>. Elige la **v26.x** y descarga el **Windows Installer (.msi)** (o el `.pkg` en macOS). Si tenías otra versión, el instalador la reemplaza.
- **SAM CLI:** busca «Install the AWS SAM CLI» en la documentación de AWS. En Windows, descarga el instalador **64-bit** (`AWS_SAM_CLI_64_PY3.msi`); en macOS, el `.pkg`.
- **AWS CLI v2:** busca «Install AWS CLI» en la documentación de AWS.
- **Python 3:** <https://python.org>. En Windows marca **«Add Python to PATH»** al instalar.

> Después de instalar cualquier programa, **cierra todas las terminales (y VS Code) y ábrelas de nuevo** para que lo reconozcan.

---

## 2. Ajustes únicos para Windows

Los scripts del proyecto están en Bash. En Windows hay que hacer **una sola vez** estos tres ajustes en **Git Bash**.

**a) `sam` en Git Bash.** SAM se instala como `sam.cmd` y Git Bash no lo encuentra como `sam`:

```bash
mkdir -p ~/bin
printf '#!/usr/bin/env bash\nexec sam.cmd "$@"\n' > ~/bin/sam
chmod +x ~/bin/sam
```

**b) `python3`.** Los scripts llaman a `python3`, que en Windows suele no existir:

```bash
printf '#!/usr/bin/env bash\nexec python "$@"\n' > ~/bin/python3
chmod +x ~/bin/python3
```

**c) esbuild global.** En Windows, `sam build` no encuentra el esbuild del proyecto:

```bash
npm install -g esbuild@0.24
```

Cierra Git Bash, ábrelo de nuevo y comprueba:

```bash
sam --version; python3 --version; esbuild --version
```

---

## 3. Descargar el proyecto e instalar dependencias

```bash
git clone https://github.com/LeonardoCarrillo-alt/Amta_Form_Platform_Aru.git
cd Amta_Form_Platform_Aru
git checkout develop
git pull origin develop

cd backend && npm install && cd ..
cd plataforma_Amta/frontend && npm install && cd ../..
```

Los avisos `deprecated` y `vulnerabilities` de npm son normales. **No ejecutes `npm audit fix --force`**: puede romper versiones.

> Si ya tenías `node_modules` instalados con otra versión de Node, vuelve a ejecutar `npm install` en las dos carpetas.

---

## 4. Levantar el entorno (4 terminales)

1. Abre **Docker Desktop** y espera a que diga *Engine running*.
2. Abre la carpeta del proyecto en **VS Code** y abre 4 terminales de **Git Bash**: en la terminal, flecha **⌄** junto al **+** → **Git Bash**. En macOS sirve la terminal normal.
3. Ejecuta un comando en cada terminal, **en este orden**:

| Terminal | Comando | Está listo cuando… |
|---|---|---|
| 1 | `scripts/local/start-services.sh` | Termina con «Servicios locales listos» y devuelve el `$` |
| 2 | `scripts/local/run-backend.sh` | Dice `Running on http://127.0.0.1:3000` (la 1.ª vez tarda varios minutos) |
| 3 | `scripts/local/run-frontend.sh` | Muestra `Local: http://127.0.0.1:5173/` |
| 4 | `scripts/local/run-proxy.sh` | Muestra `Aru local: http://127.0.0.1:8080` |

Las terminales 2, 3 y 4 **se quedan corriendo**: no las cierres.

4. Abre en el navegador **<http://127.0.0.1:8080>**. Usa el puerto **8080** (el proxy), no el 5173.

Comprobación opcional, en otra terminal:

```bash
scripts/local/smoke-test.sh
```

---

## 5. Recorrido de la demo

En el login local aparecen los botones **Colaborador**, **Revisor** y **Administrador**: entras directo con ese rol, sin Google.

1. **Administrador → Banco de frases → Seleccionar archivo** → `datos/banco_inicial_aru_350.csv`. Debe decir **350 importadas · 0 rechazadas**.
2. **Cerrar sesión → Colaborador**: acepta el consentimiento, elige 10 frases, traduce y graba 2 o 3 tarjetas. Permite el micrófono cuando el navegador lo pida.
3. **Cerrar sesión → Administrador → Auditoría**: escucha el audio, **aprueba** una muestra y **rechaza** otra (con motivo y comentario). Atajos: `A` aprobar, `R` rechazar, `Espacio` reproducir.
4. **Historial**: haz clic en una fila para ver la traducción, las variantes, el comentario y el **audio** (solo lectura). «Cambiar decisión» abre la re-revisión.
5. **Dashboard** y **Colaboradores**: métricas y usuarios (sin datos personales).
6. **Exportar dataset → Generar y exportar**. En local la cola no se procesa sola: en una **quinta terminal** ejecuta `scripts/local/process-export.sh` (repítelo si queda «Generando…»). Luego aparece **Descargar**.

Los datos viven en memoria: se pierden al detener los servicios (paso 7).

---

## 6. Problemas frecuentes

| Síntoma | Causa | Solución |
|---|---|---|
| `bash: sam: command not found` (Windows) | Git Bash no ejecuta `sam.cmd` como `sam` | Paso 2a |
| `python3: command not found` | En Windows solo existe `python` | Paso 2b |
| `Esbuild Failed: Cannot find esbuild` | SAM en Windows no ve el esbuild del proyecto | Paso 2c y vuelve a correr `run-backend.sh` |
| `sam build` falla por la versión de Node | Node distinto de 26 | Instala Node 26 y reabre la terminal (`node --version` → `v26.x`) |
| `EADDRINUSE ... 127.0.0.1:8080` al iniciar el proxy | Otro programa usa el puerto 8080 (por ejemplo un contenedor de WordPress) | Detén ese programa o contenedor en Docker Desktop (botón ■, **no** el basurero) y vuelve a correr `run-proxy.sh`. No cambies el puerto: el CORS del bucket local solo acepta 8080 y 5173 (`backend/scripts/local-init.mjs`) |
| `Cannot find module 'handler'` | Se ejecutó `sam build` con el backend corriendo | Detén `run-backend.sh` (Ctrl+C, y `Y` si pregunta *Terminate batch job*) y vuelve a ejecutarlo |
| Un cambio del backend (ruta nueva) no aparece | SAM Local lee el template al arrancar | Reinicia `run-backend.sh` |
| El audio no se reproduce o no sube desde el celular | Las URLs firmadas apuntan a `127.0.0.1` | En `backend/env.local.json`, cambia `S3_PUBLIC_ENDPOINT` a la IP de tu PC en la red (`http://192.168.x.x:4566`) y reinicia el backend |
| La exportación se queda en «Generando…» | En local nadie consume la cola | Ejecuta `scripts/local/process-export.sh` (una o varias veces) |
| La primera acción de cada pantalla tarda | SAM arranca el contenedor de esa Lambda | Normal la primera vez |
| Los avisos `Authorizer 'AruCognitoAuthorizer' ... was not found` | En local no hay Cognito | Normal; el modo local usa las cabeceras `x-local-*` |

---

## 7. Detener todo

1. En las terminales 2, 3 y 4: **Ctrl+C** (en Windows, responde `Y` a *Terminate batch job*).
2. Detén la base de datos y LocalStack:

```bash
scripts/local/stop-services.sh
```

Para volver a empezar, repite el paso 4.

---

## Cómo funciona por dentro (resumen)

- `start-services.sh` levanta **DynamoDB Local** (:8000) y **LocalStack** (:4566) con Docker Compose, crea las 7 tablas, el bucket de audios con CORS, la cola de exportación y su DLQ, y carga 30 frases de ejemplo.
- `run-backend.sh` genera `backend/env.local.json`, compila con `sam build` y levanta la API en **:3000** con credenciales ficticias.
- `run-frontend.sh` escribe `plataforma_Amta/frontend/.env.local` apuntando a `http://127.0.0.1:8080/api` y arranca Vite en **:5173**.
- `run-proxy.sh` sirve todo en **:8080**: `/api/*` va a SAM y lo demás a Vite (mismo origen, sin CORS).
- Sin variables de Cognito y con la API en localhost, el frontend entra en **modo de sesión local** y envía `x-local-sub` y `x-local-groups`. El backend solo acepta esas cabeceras con `ENVIRONMENT=local` y `AWS_SAM_LOCAL=true`, así que en AWS no tienen efecto.

Más detalle técnico en la sección «Entorno local completo» del [README](../README.md).
