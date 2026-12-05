# Amta · Plataforma de formularios español–aymara

Amta busca construir un corpus que vincule cada palabra o frase en español con su traducción escrita en aymara y una grabación de su pronunciación. El equipo prepara las frases en español. Los hablantes de aymara aportan la traducción y el audio mediante un formulario pensado para celulares.

## Estado del proyecto

Estamos inicializando el repositorio con la base de las tareas T0.1–T0.5:

- **Frontend:** React 18, TypeScript 5 y Vite 5 en `plataforma_Amta/frontend/`.
- **Backend:** AWS SAM con runtime Node.js 26.x (`nodejs26.x`) y empaquetado ZIP mediante esbuild en `backend/`.
- La carpeta `hello-world/` se conserva temporalmente como función de humo para validar el runtime. Se eliminará cuando exista la primera función real de Aru.

La ruta canónica del frontend es `plataforma_Amta/frontend/` (decisión de T0.1). Los scripts y la documentación deben usar esa ruta.

## Requisitos locales

- Node.js 26.x (misma línea LTS que el runtime de Lambda) y npm.
- AWS SAM CLI.
- Docker en ejecución para `sam local` y para builds con contenedor.

En macOS, para instalar SAM con Homebrew y verificar la instalación:

```bash
brew install aws-sam-cli
sam --version
```

## Desarrollo local

Cada integrante puede clonar el proyecto y ejecutar los pasos desde la raíz del repositorio.

### Frontend · terminal 1

```bash
cd plataforma_Amta/frontend
npm ci
npm run dev
```

Abrir la dirección que imprima Vite, normalmente `http://localhost:5173`. Si cambia `package.json`, ejecutar `npm install` y subir el `package-lock.json` actualizado.

### Backend · terminal 2

```bash
cd backend
sam validate --lint
sam build
sam local start-api
```

Abrir `http://127.0.0.1:3000/hello` en el navegador. La respuesta esperada es un JSON con el mensaje `hello world`. Esta prueba verifica la función de humo y el runtime del esqueleto SAM; las rutas reales de Aru se añaden en las siguientes tareas.

## Configuración del entorno del frontend

El frontend usa variables `VITE_*`. El archivo `.env.local` no se commitea.

1. Copiar la plantilla de variables:

   ```bash
   cp plataforma_Amta/frontend/.env.example plataforma_Amta/frontend/.env.local
   ```

2. Completar los valores con los outputs del stack SAM:

   | Variable | Output SAM |
   | --- | --- |
   | `VITE_API_BASE_URL` | `ApiBaseUrl` |
   | `VITE_COGNITO_USER_POOL_ID` | `UserPoolId` |
   | `VITE_COGNITO_USER_POOL_CLIENT_ID` | `UserPoolClientId` |
   | `VITE_COGNITO_HOSTED_UI_DOMAIN` | `CognitoHostedUIDomain` |
   | `VITE_USE_MOCK_API` | `true` para usar la API simulada |

3. También se puede generar el archivo directamente desde los outputs del stack con `scripts/load-env.sh`. El script solo imprime el contenido en stdout y no sobrescribe archivos por sí mismo:

   ```bash
   ./scripts/load-env.sh aru-dev > plataforma_Amta/frontend/.env.local
   ```

   Requiere AWS CLI y permisos de solo lectura sobre CloudFormation. Si el stack no existe, falta un output o fallan las credenciales, el script termina con error y no imprime contenido parcial.

Mientras no haya backend desplegado, el frontend usa la API simulada si falta `VITE_API_BASE_URL` o si `VITE_USE_MOCK_API=true`.

## Validaciones rápidas

```bash
# Frontend
cd plataforma_Amta/frontend
npm run lint
npm test
npm run build

# Backend
cd backend
npm install
npm test
npm run typecheck
sam validate --lint
```

## Funcionalidades planificadas

| Componente | Función prevista |
| --- | --- |
| Frontend | Mostrar una frase por tarjeta, recibir la traducción escrita y grabar la pronunciación. |
| Cognito | Permitir el acceso con Google y distinguir administradores de colaboradores. |
| API Gateway y Lambda | Recibir el banco de frases en CSV, asignar lotes y guardar el avance de cada colaborador. |
| DynamoDB | Registrar frases, traducciones y progreso. |
| S3 | Recibir las grabaciones directamente desde el navegador mediante URLs firmadas por el backend. |

## Presupuesto

El equipo dispone de USD 20 en créditos de AWS. El despliegue de la plataforma en AWS queda pendiente; por ahora todas las validaciones se ejecutan en local.
