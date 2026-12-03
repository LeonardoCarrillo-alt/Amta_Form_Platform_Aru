# Aru · Frontend

React + Vite + TypeScript. Interfaz del colaborador y, más adelante, del panel de administración.

## Comandos

```bash
npm install        # instalar dependencias (después de cada git pull que cambie package.json)
npm run dev        # servidor de desarrollo en http://localhost:5173
npm test           # pruebas con Vitest
npm run build      # build de producción
npm run lint       # oxlint
```

## API real o simulada

Mientras el backend no esté desplegado, la app usa una **API simulada** (`src/services/mockApi.ts`) que respeta los contratos de `specs/design.md` y guarda los datos en el navegador.

- Se usa la API simulada si **no** hay `VITE_API_BASE_URL` o si `VITE_USE_MOCK_API=true`.
- Para usar el backend real, definir `VITE_API_BASE_URL` en `.env.local` (se genera con `scripts/load-env.sh`, T1.8).

Con la API simulada aparece arriba a la derecha el botón **«API simulada»**. Al abrirlo se puede:

- activar **«Simular API caída»**: todas las llamadas fallan como sin conexión, para comprobar que la tarjeta conserva el texto y el audio y permite reintentar;
- **reiniciar los datos de prueba**.

## Pantallas disponibles

| Ruta | Pantalla |
|------|----------|
| `/batch` | 03 · Elegir o continuar lote |
| `/batch/card` | 04 · Tarjeta de traducción |
| `/batch/end` | 05 · Fin de lote |
| `/recorder-demo.html` | Demo aislada del grabador (solo desarrollo) |

Login, consentimiento y rutas protegidas llegan con T3.4.
