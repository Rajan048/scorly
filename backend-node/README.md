# Scorely Node.js backend foundation

This package is the separate Node.js API using Node.js 22, Express, TypeScript, Mongoose, Zod, JOSE/JWT, Pino, and Helmet. It runs alongside the existing FastAPI service and does not replace the Python business endpoints. Phase 2 added authentication and authorization; Phase 6A added institution-scoped academic content, answer-sheet uploads, and AI evaluation orchestration; Phase 6B adds password management, Node-owned OTP password reset, and institution/platform user administration. Grading, exams, questions, answer sheets, and evaluation of answer sheets remain in FastAPI.

## Local setup

From this directory, use Node.js 22 (the repository was inspected with Node 22.21.0 and npm 10.9.4):

```powershell
Copy-Item .env.example .env
npm install
```

Generate a new random `JWT_SECRET` locally with Python:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Put the generated value in the ignored `backend-node/.env`. Use a separate secret from FastAPI. Configure `MONGODB_URI` and `MONGODB_DB_NAME` for a local development database or the intended deployment. Do not copy secret values into source, docs, or frontend variables. `.env.example` contains placeholders only.

## Commands

```powershell
npm run dev       # TypeScript watch server, port from PORT (default 8001)
npm test          # Node test runner through tsx; MongoDB is mocked by default
npm run typecheck # TypeScript checks
npm run build     # Compile src/ to dist/
npm start         # Run compiled server
npm run bootstrap:platform-admin # CLI-only one-time bootstrap; do not run casually
```

The server connects to MongoDB and awaits the declared indexes for all ten Node models before listening, then closes the HTTP server and Mongoose connection on SIGINT/SIGTERM. Tests do not connect to Atlas and do not insert production records. Set `TEST_MONGODB_URI` to a **local replica-set** URI (for example `mongodb://127.0.0.1:27027/?replicaSet=rs_local_test`) to also run the real MongoDB transaction/index integration tests; those tests use isolated test databases and never target the configured `MONGODB_URI`. A standalone `mongod` without a replica set cannot run the transaction tests.

## API endpoints

- `GET /health` — liveness; does not depend on MongoDB.
- `GET /ready` — readiness; returns 503 until Mongoose is connected.
- `POST /api/auth/login` — generic invalid-credential response; rate-limited by IP and normalized email.
- `POST /api/auth/logout` — authenticated; increments token version to revoke issued access tokens.
- `GET /api/auth/me` — authenticated current-user profile.
- `POST /api/auth/register` — **institution-admin only**; provisions a teacher only within the authenticated institution. `role` and `institutionId` are rejected from request bodies.
- `POST /api/auth/change-password` — authenticated; requires `currentPassword` and `newPassword`, updates the bcrypt hash and increments `tokenVersion` to revoke all active tokens.
- `POST /api/auth/forgot-password` — unauthenticated, rate-limited; always returns the same generic response whether the account exists, is disabled, belongs to a suspended institution, or is unknown. Existing eligible accounts receive a single-use OTP via FastAPI's internal EmailJS endpoint.
- `POST /api/auth/verify-otp` — unauthenticated, rate-limited; validates `{ email, otp }` without consuming the code.
- `POST /api/auth/reset-password` — unauthenticated, rate-limited; atomically consumes the OTP, updates the password hash, and increments `tokenVersion` so only one concurrent reset succeeds.
- `GET /api/institution/users/:userId` — institution-admin only; query always scopes by the caller's institution.
- `GET /api/institution/teachers` — institution-admin only; paginated teacher listing scoped to the caller's institution, with `search`, `status`, `page`, and `pageSize` query parameters.
- `PATCH /api/institution/users/:userId/status` — institution-admin only; activates or disables a teacher in the caller's institution and bumps `tokenVersion` when disabled.
- `POST /api/institution/users/:userId/revoke-sessions` — institution-admin only; increments `tokenVersion` for a teacher in the caller's institution.
- `POST /api/platform/institutions` — platform-super-admin only; transactionally creates an institution and its first institution admin. MongoDB must support transactions (Atlas replica set or sharded cluster).
- `GET /api/platform/institutions` — platform-super-admin only; paginated institution listing with `search`, `status`, `page`, and `pageSize`.
- `PATCH /api/platform/institutions/:institutionId/status` — platform-super-admin only; activates or suspends an institution and transactionally bumps `tokenVersion` for every user in that institution when suspended.
- `GET /api/platform/users` — platform-super-admin only; paginated user listing with `search`, `status`, `institutionId`, `page`, and `pageSize`.
- `PATCH /api/platform/users/:userId/status` — platform-super-admin only; activates or disables any user and bumps `tokenVersion` when disabled.
- `POST /api/platform/users/:userId/revoke-sessions` — platform-super-admin only; increments `tokenVersion` for any user.

There is no public signup route and no HTTP route to register a platform super admin. `npm run bootstrap:platform-admin` is CLI-only, requires one-time `BOOTSTRAP_PLATFORM_ADMIN_EMAIL` and `BOOTSTRAP_PLATFORM_ADMIN_PASSWORD` process variables, and is guarded by a unique database lock. **Do not run it during tests or against a production database as part of this phase.**

Responses use `{ success, data, requestId }` on success and `{ success, error: { code, message }, requestId }` on failure. Internal exception text and stacks are not returned to clients. Request IDs are generated by the service; incoming client values are not trusted as IDs.

`CORS_ORIGINS` is a comma-separated list of exact origins. Wildcard/null and malformed origins are rejected; non-local origins must use HTTPS. Helmet, bounded JSON parsing, and Pino request logging are enabled. Logs record the request path rather than query strings and redact authorization/cookie headers.

## Authentication and tenant boundaries

Node auth accounts are stored separately in `node_users`; the `institutions` collection is new. This avoids mixing the existing FastAPI `users` collection and its global `admin` role with Node's institution-scoped role model. There is no account/data migration in Phase 2.

New passwords use bcrypt (12 rounds); verification supports bcrypt and Passlib `pbkdf2_sha256` hashes. Password hashes are excluded from normal queries and never returned. JWTs use the existing Node JOSE setup with subject, token version, issuer, audience, and expiry. Role and institution are loaded from the active database user on each authenticated request, not trusted from a body, header, or token claim. Logout increments `tokenVersion`; no access tokens are stored.

Tenant-owned users require an `institutionId` at the Mongoose schema boundary. Institution-admin operations derive the institution only from the authenticated user and include it in Mongo queries; cross-institution user lookups return the same not-found response as missing records. The platform-super-admin role is limited to explicit `/api/platform` routes. Login, registration, password-change, and password-reset rate limiting is in-memory/per-process; horizontally scaled deployments need a separately approved shared limiter and `trust proxy` hop configuration.

Password-reset OTPs live in the Node-owned `node_password_reset_otps` collection. Codes are 6 random digits stored only as an HMAC-SHA256 digest with a per-code random salt keyed by `JWT_SECRET`; plaintext codes are never logged or persisted. Codes expire after 10 minutes (TTL index), allow at most 5 verification attempts, at most 5 resends per 15-minute window with a 60-second minimum interval, and only one active code per normalized email (partial unique index). Resending, expiry, failed delivery, and successful reset invalidate prior codes. OTP consumption and the `tokenVersion` increment share one Mongoose transaction so concurrent resets cannot both succeed, and failed email delivery invalidates the code without disclosing account existence.


## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | No | `development`, `test`, or `production` (default `development`) |
| `PORT` | No | HTTP listen port (default `8001`) |
| `MONGODB_URI` | Yes | MongoDB URI for this service |
| `MONGODB_DB_NAME` | Yes | Database selected by Mongoose |
| `JWT_SECRET` | Yes | Signing material; at least 32 bytes, high character diversity, no known placeholder |
| `JWT_ISSUER` | No | JWT issuer (default `scorely-node-api`) |
| `JWT_AUDIENCE` | No | JWT audience (default `scorely-client`) |
| `JWT_ACCESS_TOKEN_TTL_SECONDS` | No | Token lifetime (default `3600`) |
| `CORS_ORIGINS` | No | Explicit comma-separated origins; localhost development defaults |
| `LOG_LEVEL` | No | Pino level (default `info`) |
| `MAX_UPLOAD_FILE_SIZE_BYTES` | No | Upload size limit in bytes (default `10485760`) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_FOLDER` | Uploads | Server-side Cloudinary credentials and folder; never expose to the frontend |
| `FASTAPI_INTERNAL_URL` | Email and AI evaluation | Base URL of FastAPI for `/api/internal/email` and `/api/internal/evaluate` |
| `INTERNAL_SERVICE_SECRET` | Email and AI evaluation | At least 32 characters; must match `INTERNAL_SERVICE_SECRET` in `backend/.env`; fail closed when unset |
| `EVALUATION_REQUEST_TIMEOUT_MS`, `EVALUATION_MAX_RETRIES` | No | Evaluation callback timeout (default `120000`) and retries (default `2`) |
| `PASSWORD_RESET_OTP_TTL_SECONDS` | No | OTP lifetime (default `600`, range 60–3600) |
| `PASSWORD_RESET_OTP_LENGTH` | No | OTP digit count (default `6`, range 6–8) |
| `PASSWORD_RESET_OTP_MAX_ATTEMPTS` | No | Max failed verifications per OTP (default `5`) |
| `PASSWORD_RESET_OTP_MAX_RESENDS` | No | Max resends per window (default `5`) |
| `PASSWORD_RESET_OTP_RESEND_WINDOW_SECONDS` | No | Resend window (default `900`) |
| `PASSWORD_RESET_OTP_MIN_RESEND_INTERVAL_SECONDS` | No | Minimum interval between resends (default `60`) |
| `TEST_MONGODB_URI` | Test only | Local replica-set URI to enable real MongoDB transaction tests; never point at Atlas |
| `BOOTSTRAP_PLATFORM_ADMIN_EMAIL` | CLI only | One-time bootstrap account email; provide only in the bootstrap process environment |
| `BOOTSTRAP_PLATFORM_ADMIN_PASSWORD` | CLI only | One-time bootstrap password; provide only in the bootstrap process environment |

JWT rotation changes the sole active verification key, so tokens signed with an old key fail verification. The one-time CLI bootstrap reads its email and password only from the process environment; do not persist these values in `.env`, source, or shell history. EmailJS credentials stay exclusively in FastAPI (`EMAILJS_*` in `backend/.env`), using `EMAILJS_TEMPLATE_TRANSACTIONAL` for one universal template with Hybrid/Server-side enabled; Node calls `POST /api/internal/email` with the shared internal secret and cannot choose template or service IDs.

## Institution isolation contract

After bearer-token verification, middleware reloads the active user and token version from `node_users`. It derives role and institution context from that database record, never from a client header/body or JWT role/tenant claims. Institution user lookup includes both the requested user `_id` and the authenticated `institutionId` in the same Mongo query. The platform super-admin bypass is limited to explicit `/api/platform` routes. Future tenant-owned repositories must follow the same rule.

## Boundaries

Keep this package independent of `backend/` and `frontend/` source (only the authenticated internal HTTP endpoints are called). Phase 6B adds password management, Node-owned OTP password reset, and institution/platform administration; it does not migrate grading, exams, questions, answer sheets, or evaluation of answer sheets, and makes no frontend changes. The bootstrap CLI is provided but was not run. No sample data or cross-service writes are included.
