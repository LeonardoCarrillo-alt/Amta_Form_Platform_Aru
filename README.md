# Amta · Plataforma de formularios español–aymara

Amta busca construir un corpus que vincule cada palabra o frase en español con su traducción escrita en aymara y una grabación de su pronunciación. El equipo prepara las frases en español. Los hablantes de aymara aportan la traducción y el audio mediante un formulario pensado para celulares.

## Estado del proyecto

Estamos inicializando el repositorio. La base elegida para `frontend/` es React con Vite y TypeScript. Para `backend/` usamos AWS SAM con la plantilla **Hello World Example TypeScript**, Node.js 22.x y empaquetado ZIP. Ambas carpetas van directamente en la raíz del repositorio.

En la configuración inicial de SAM elegimos dejar desactivados X-Ray y CloudWatch Application Insights, y conservar el formato de registro predeterminado. El primer objetivo es abrir la pantalla inicial de React y obtener una respuesta del endpoint de ejemplo `GET /hello`.

## Desarrollo local

Una vez que las plantillas estén en el repositorio, cada integrante puede clonar el proyecto y seguir estos pasos desde su raíz. Se necesita Node.js 22.12 o posterior de la rama 22, npm y AWS SAM CLI. Para ejecutar la API local también se necesita Docker en ejecución.

En macOS, para instalar SAM con Homebrew y verificar la instalación:

```bash
brew install aws-sam-cli
sam --version
```

### Frontend · terminal 1

```bash
cd frontend
npm ci
npm run dev
```

Abrir la dirección que imprima Vite, normalmente `http://localhost:5173`. El comando `npm ci` utiliza el archivo `package-lock.json`. Quien inicialice el frontend debe ejecutar `npm install` una vez y subir ese archivo junto con el código.

### Backend · terminal 2

Con Docker abierto, compilar la plantilla TypeScript usando el contenedor de compilación de SAM y levantar la API:

```bash
cd backend
sam build --use-container
sam local start-api
```

La primera compilación puede tardar mientras Docker descarga la imagen. Abrir `http://127.0.0.1:3000/hello` en el navegador. La respuesta esperada es un JSON con el mensaje `hello world`. Esta prueba verifica la función de ejemplo. La conexión del formulario de React con la API queda para la etapa de desarrollo.

## Funcionalidades planificadas

| Componente | Función prevista |
| --- | --- |
| Frontend | Mostrar una frase por tarjeta, recibir la traducción escrita y grabar la pronunciación. |
| Cognito | Permitir el acceso con Google y distinguir administradores de colaboradores. |
| API Gateway y Lambda | Recibir el banco de frases en CSV, asignar lotes y guardar el avance de cada colaborador. |
| DynamoDB | Registrar frases, traducciones y progreso. |
| S3 | Recibir las grabaciones directamente desde el navegador mediante URLs firmadas por el backend. |

## Presupuesto

El equipo dispone de USD 20 en créditos de AWS. Los pasos de esta guía se ejecutan en local. El despliegue de la plataforma en AWS queda pendiente.
