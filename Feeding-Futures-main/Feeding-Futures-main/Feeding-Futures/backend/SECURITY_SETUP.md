# Backend security configuration

The backend now requires server-side secrets for signed sessions and admin login. Do not use `VITE_*` for secrets; Vite embeds those values in frontend assets.

## Required environment variables

- `MONGO_URI`: production MongoDB connection string.
- `JWT_SECRET`: a random secret with at least 32 characters. Generate one with `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`.
- `ADMIN_EMAIL`: admin login email.
- `ADMIN_PASSWORD_HASH`: bcrypt hash for the admin password. Generate it locally with `node --input-type=module -e "import bcrypt from 'bcryptjs'; console.log(await bcrypt.hash(process.argv[1], 12))" "your-new-password"` and configure the resulting hash as a server environment variable. Do not commit the hash or password.
- `FRONTEND_URLS`: comma-separated exact origins for all three deployed frontends.
- `ALLOW_VERCEL_PREVIEWS`: leave unset/false in production; set true only if preview deployments should call the API.
- `TRUST_PROXY_HOPS`: set to the number of trusted reverse proxies in front of the API (Render's standard proxy setup uses `1`).

Set these values in Render's backend service environment and locally in `backend/.env`. The Render blueprint marks secrets as manual values. For the university demo, the admin frontend intentionally uses `VITE_ADMIN_EMAIL` and `VITE_ADMIN_PASSWORD` with an auto-fill button, and the admin dashboard read endpoints are publicly accessible. These demo values are visible to anyone who can load the frontend, and dashboard API data is not private. Do not put sensitive real user data in the demo database. If these values were ever published, treat them as public demo credentials.

## Session behavior

User and delivery login return eight-hour signed bearer tokens, held in `sessionStorage` for the current separate frontend/API hosting arrangement. The admin demo uses the original browser-side credential check and browser storage flags for its UI route guard; backend admin read endpoints are open for demonstration. Browser-side credentials and flags do not provide security.

## Rate limits

- All `/api` routes: 300 requests per IP per 15 minutes.
- Signup/login routes: 10 requests per IP per 15 minutes.
- Donation creation: 10 requests per IP per hour.
- Feedback submission: 10 requests per IP per 15 minutes.

The current limiter uses its in-process memory store, which is suitable for the current single-instance deployment. If the API is run across multiple instances, use a shared store such as Redis so clients cannot get a separate quota on each instance.

## Monitoring and CI

`/health/live` checks that the process can respond, and `/health/ready` checks the MongoDB connection for Render readiness. The API emits one JSON request log per response with a request ID, method, path, status, and duration; it does not log request bodies or credentials. GitHub Actions runs frontend lint/build checks and backend syntax/dependency checks on pushes to `main` and pull requests. Vercel and Render deployments still need to be connected to the repository and configured in their provider dashboards.

## Request and data validation

New account passwords must be at least 8 characters and no more than 72 UTF-8 bytes (bcrypt's effective input limit). Existing account login continues to accept existing password lengths. Donation creation takes donor name and email from the authenticated account, and status/rating changes are validated and authorized server-side.

## Donation workflow reliability

Donation creation accepts an optional `Idempotency-Key`; the user app reuses the key for retries so a timed-out response does not create a second donation. Before rollout, run `npm run ensure:indexes` from the backend directory so MongoDB has the indexes used for idempotency, donor history, role dashboards, and account lookup. Delivery status updates use atomic compare-and-update behavior, record each status change in `statusHistory`, and return the existing record for a retry of an already completed transition.

## MongoDB query behavior

Donation, admin, and donor-history list endpoints accept `page` and `limit` query parameters and return arrays as before. Pagination metadata is exposed through `X-Total-Count`, `X-Page`, and `X-Page-Size` response headers. Limits are capped per endpoint to keep large reads bounded.

## Rollout notes

Deploy the backend with all required environment variables before deploying frontends that expect token-protected routes. Existing API requests that previously worked without login now correctly return `401` or `403`. Verify user signup/login, delivery signup/login and status changes, admin login/dashboard, feedback submission, and donor profile before promoting the deployment. Keep a verified database backup and a previous deployment available for rollback.
