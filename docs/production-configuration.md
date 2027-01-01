# Production and first-admin configuration

This guide applies to the current FastAPI application. It does not configure or create an administrator by itself.

## JWT signing secret

`SECRET_KEY` is required. The API refuses to start, JWT issuance/validation refuses to proceed, and the admin bootstrap CLI refuses to run with known placeholder values or secrets shorter than 32 UTF-8 bytes. Never commit the secret, put it in React/Vite variables, or paste it into logs or support messages.

Generate a fresh random value locally using Python's cryptographic random generator:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

For local development, put the generated output in the ignored `backend/.env` as `SECRET_KEY=...`. For production, store it in the deployment platform's secret manager and inject it as the `SECRET_KEY` environment variable; do not bake it into an image or source. `backend/.env.example` intentionally leaves it blank.

When `SECRET_KEY` changes, tokens signed by the old value fail signature verification and are not accepted. Existing users must sign in again. There is no fallback to previous secrets.

## MongoDB

`MONGODB_URL` and `MONGODB_DB_NAME` are environment settings. Use a managed MongoDB URI only in the actual deployment environment and keep it in secret storage. Local seed/init utilities require an explicit opt-in flag and refuse non-local MongoDB hosts. Never run demo utilities against production.

## CORS

Set `CORS_ALLOWED_ORIGINS` to a comma-separated list of exact origins, including scheme and optional port, with no path. Localhost HTTP is accepted for development. Non-local origins must use HTTPS. Wildcard (`*`) and `null` origins are rejected. Example shape (replace with your own web origins):

```dotenv
CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000,https://scorely.example.org
```

The API uses credentialed CORS with explicit methods and `Authorization`/`Content-Type` headers. Do not configure wildcard origins.

## One-time initial administrator

No administrator is created at application startup. After a strong `SECRET_KEY` and the intended database are configured, an operator may run the CLI from `backend/`:

```powershell
python -m app.scripts.bootstrap_admin
```

The CLI refuses placeholder/weak JWT secrets, prompts for email and a hidden password if environment variables are absent, requires a strong password, normalizes email, hashes the password, and uses an atomic MongoDB lock to prevent concurrent bootstrap attempts. It refuses when an admin already exists or the email is already registered. It is not exposed as an HTTP route. Optional `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` variables are supported only for this one-time command; remove them immediately afterwards. The password is never printed. This preparation phase does not run the command.

## EmailJS server-side mail

Email delivery uses EmailJS's REST API from FastAPI. In the EmailJS dashboard, create the templates and configure Account > Security to allow **Hybrid** or **Server-side** API requests. The server sends `POST https://api.emailjs.com/api/v1.0/email/send` with the service ID, template ID, public key (`user_id`), and private key (`accessToken`). The private key remains backend-only. See [EmailJS REST `/send`](https://www.emailjs.com/docs/rest-api/send/) and [EmailJS Node.js/server-side access](https://www.emailjs.com/docs/examples/nodejs/).

Configure these backend environment variables; never prefix them with `VITE_`:

- `EMAILJS_SERVICE_ID`
- `EMAILJS_PUBLIC_KEY`
- `EMAILJS_PRIVATE_KEY`
- `EMAILJS_TEMPLATE_PASSWORD_RESET_OTP`
- `EMAILJS_TEMPLATE_EMAIL_VERIFICATION`
- `EMAILJS_TEMPLATE_TEACHER_INVITATION`
- `EMAILJS_TEMPLATE_INSTITUTIONAL_NOTIFICATION`
- `EMAILJS_TEMPLATE_CONTACT`
- `EMAILJS_TIMEOUT_SECONDS` (default 10)

Templates must accept the relevant parameters. Password reset expects `to_email`, `email`, `otp`, `expires_in_minutes`, and `app_name`. Contact expects `to_email`, `email`, `name`, `subject`, and `message`. Other template helpers pass `to_email`, `email`, `app_name`, and their named verification/invitation/notification fields. Incomplete configuration and non-200/timeout errors fail delivery safely; OTPs are invalidated when delivery fails. Tests mock HTTP responses and do not send email.

The Node.js API sends password-reset mail through FastAPI's `POST /api/internal/email`. This internal endpoint reuses `email_service.py`, allows only the `password_reset_otp` template type, and never accepts EmailJS credentials or caller-supplied service/template IDs. Both `/api/internal/email` and `/api/internal/evaluate` require the same `INTERNAL_SERVICE_SECRET` (at least 32 characters, configured in both `backend/.env` and `backend-node/.env`) via the `X-Internal-Service-Secret` header; requests fail closed with 503 when the secret is unset and 401 when it does not match. Never expose this secret to the frontend.

## Demo data tools

`backend/scripts/init_db.py` requires `--allow-local-init` and refuses non-local MongoDB hosts; it initializes database models only and creates no account. `backend/scripts/seed_demo.py` requires `--allow-demo-data` and a local-only MongoDB URI. It creates disposable demo records with randomly generated, undisclosed passwords. Do not run these commands against production.
