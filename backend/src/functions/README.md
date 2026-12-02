# `src/functions` — una carpeta por Lambda

Cada función replica el mismo patrón (design.md §7 lista las carpetas; la separación interna es convención del equipo):

```
functions/<nombre>/
├── handler.ts      ← recibe el evento, delega, traduce errores a HTTP
├── validator.ts    ← esquemas zod y parseo de entrada
├── service.ts      ← lógica de negocio pura (sin AWS SDK)
└── repository.ts   ← acceso a DynamoDB / S3
```

Las 10 funciones previstas por el diseño son:

| Carpeta | Rutas |
|---|---|
| `me` | `GET /me`, `POST /consent`, `PUT /me/profile` |
| `batches` | `POST /batches`, `GET /batches/current` |
| `responses` | `POST /responses` |
| `upload-url` | `POST /audio-upload-url` |
| `lexicon` | `GET/POST /admin/lexicon`, `POST /admin/lexicon/import`, `PUT /admin/lexicon/{id}` |
| `reviews` | `GET /review/next`, `POST /reviews/{id}/reserve`, `POST /reviews`, `GET /reviews` |
| `metrics` | `GET /admin/metrics` |
| `export` | `POST /admin/export`, `GET /admin/export/{job_id}` (HTTP + SQS) |
| `users` | `GET /admin/users`, `PUT /admin/users/{id}` |
| `batch-cleanup` | EventBridge `rate(1 hour)` |

La lógica compartida vive en `src/lib/` (tipos, DynamoDB, S3, auth, validación,
idempotencia, verificación y errores).
