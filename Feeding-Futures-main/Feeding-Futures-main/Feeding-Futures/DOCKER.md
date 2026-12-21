# Feeding Futures Docker Guide

Docker Compose is the primary self-hosted runtime. MongoDB Atlas and Cloudinary remain managed external services.

## Architecture

```mermaid
flowchart LR
  Browser --> User[User UI :8081]
  Browser --> Admin[Admin UI :8082]
  Browser --> Delivery[Delivery UI :8083]
  User --> FrontNginx[Frontend Nginx /api proxy]
  Admin --> FrontNginx
  Delivery --> FrontNginx
  FrontNginx --> API1[API1 :5000]
  FrontNginx --> API2[API2 :5000]
  Gateway[Nginx API gateway :8080] --> API1
  Gateway --> API2
  API1 --> Redis[(Redis 7.4 persistent)]
  API2 --> Redis
  Worker[BullMQ email worker] --> Redis
  API1 --> Mongo[(MongoDB Atlas)]
  API2 --> Mongo
  Worker --> Mongo
  Worker --> SMTP[Mailpit local / configured SMTP]
  API1 --> Cloudinary[Cloudinary]
  API2 --> Cloudinary
```

All Compose services use the private `feeding-futures` bridge. Redis, Mailpit and API containers have no published host ports in the default configuration. The named Redis volume is `feeding-futures-redis` and stores Redis AOF data. MongoDB Atlas and Cloudinary do not use local volumes.

## Version reference

| Service | Image/runtime |
|---|---|
| Node.js build and API/worker runtime | `node:24.12.0-bookworm-slim` (npm from image; frontend/backend lockfiles use lockfile v3) |
| Frontend static server and API gateway | `nginx/nginx-unprivileged:1.31.9-alpine` |
| Redis | `redis:7.4.12-alpine3.22` |
| Local SMTP capture | `axllent/mailpit:v1.35.1` |
| Frontend build tool | Vite versions pinned by each package lockfile |

Node 24 is an active LTS line, and Node 22 is at the end of its LTS window in December 2026. [Node.js release schedule](https://nodejs.org/en/about/previous-releases)

## Initial setup

1. Install Docker Desktop with Docker Compose v2.
2. Copy `backend/.env.example` to `backend/.env` and set MongoDB Atlas URI, JWT and OTP secrets, Admin credentials/hash, and Cloudinary credentials. Keep the file private; it is Git-ignored and excluded from image build contexts.
3. Optional: copy `.env.example` to root `.env` to set host ports and public frontend API URLs. Configure SMTP in `backend/.env` for a production SMTP provider; the development overlay supplies Mailpit settings for local email inspection.
4. Build and start the full stack:

```powershell
docker compose up --build -d
```

Open User at `http://localhost:8081`, Admin at `http://localhost:8082`, Delivery at `http://localhost:8083`, and the API load-balancer at `http://localhost:8080`.

The default stack keeps Redis private and does not include Mailpit. To use local host tools and inspect Mailpit, use the existing development override instead:

```powershell
docker compose -f docker-compose.yml -f docker-compose.lb.yml up --build -d
```

Mailpit UI is then at `http://localhost:8026`, SMTP at `localhost:1026`, and Redis at `localhost:6380`. This overlay does not change API replicas or Nginx load balancing.

## Environment variables

`backend/.env` is used by both API replicas and the worker:

| Variable | Purpose |
|---|---|
| `MONGO_URI` | MongoDB Atlas connection string |
| `JWT_SECRET`, `OTP_HASH_SECRET` | Independent strong signing/hash secrets (at least 32 characters) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH` | Server-side Admin login identity and bcrypt hash |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Backend-only uploads and deletion |
| `FRONTEND_URLS` | Comma-separated browser origins allowed by backend CORS |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `EMAIL_FROM_NAME` | Required production SMTP configuration (for example Brevo); Mailpit settings are supplied only by the development overlay |
| `OTP_WORKER_CONCURRENCY`, `NOTIFICATION_WORKER_CONCURRENCY` | Queue worker concurrency |

Compose overrides `REDIS_URL` to `redis://redis:6379` inside containers. It sets API instance IDs, port, trust-proxy hop count and production mode. `backend/.env.example` contains non-secret placeholders. Never put backend secrets in Vite variables or root `.env`.

Root `.env` is for public build-time frontend URLs and host ports: `VITE_API_BASE_URL`, `VITE_API_URL`, `VITE_API_ADMIN`, `VITE_API_DELIVERY`, `VITE_API_START`, `API_HTTP_PORT`, `USER_HTTP_PORT`, `ADMIN_HTTP_PORT`, `DELIVERY_HTTP_PORT`, and `APP_IMAGE_TAG`. The API base variables default to empty, so frontends call `/api` on their own origin; each frontend Nginx proxies that path to API1/API2. For remote deployments, set the app-to-app URLs to their public HTTPS origins. These Vite values are public and must not contain secrets.

## Services and ports

| Service | Container port | Published default | Health check |
|---|---:|---:|---|
| User UI | 8080 | 8081 | HTTP `/` |
| Admin UI | 8080 | 8082 | HTTP `/` |
| Delivery UI | 8080 | 8083 | HTTP `/` |
| Nginx API gateway | 8080 | 8080 | `/health/live` through upstream |
| API1/API2 | 5000 | private | `/health/ready` (MongoDB + Redis) |
| Email worker | n/a | private | Redis email-worker heartbeat |
| Redis | 6379 | private | `redis-cli ping` |
| Mailpit (development overlay only) | 1025 SMTP, 8025 UI | private unless overlay host ports are enabled | `/readyz` |

Nginx performs `least_conn` balancing across both API replicas and marks failed upstreams unavailable using the existing failover settings. Each frontend has the same API upstream group for same-origin `/api` calls. Upload bodies are limited to 6 MiB at Nginx to accommodate the existing 5 MiB image limit and multipart overhead.

## Development workflow

The existing npm workflows remain available. Run `npm run dev` in User, Admin and Delivery as before. Run the backend with `npm start` and the worker with `npm run worker` from `backend`. For local Vite, leave API URLs unset to use `http://localhost:5000`; configure CORS ports in `backend/.env`. No production cache headers are applied to Vite's dev server; HMR remains managed by Vite.

Run project checks from each folder:

```powershell
cd backend; npm run check; npm test
cd ../user; npm test; npm run lint; npm run build
cd ../admin; npm test; npm run lint; npm run build
cd ../delivery; npm run lint; npm run build
```

Delivery currently has no test script.

## Build, update and operate

```powershell
# Validate interpolation, services, dependencies and ports without changing containers
docker compose config

# Build all app images and start/update the stack
docker compose up --build -d

# Logs and state
docker compose ps
docker compose logs -f api1 api2 worker nginx user admin delivery redis

# Health through the local gateway (readiness may be 503 until Atlas and Redis are reachable)
Invoke-WebRequest http://localhost:8080/health/ready
Invoke-WebRequest http://localhost:8080/health/worker
Invoke-WebRequest http://localhost:8081/
Invoke-WebRequest http://localhost:8082/
Invoke-WebRequest http://localhost:8083/

# Rebuild one frontend
docker compose build user
docker compose up -d user

# Rebuild the shared backend image and apply it to API/worker processes
docker compose build api1
docker compose up -d api1 api2 worker

# Stop services but preserve named Redis data
docker compose stop

# Remove stopped containers/network while preserving named volumes
docker compose down
```

Do not use `docker compose down -v` if Redis data must be preserved. `docker compose down` does not remove the named Redis volume. For a source update, pull the desired Git revision, run `docker compose config`, then `docker compose up --build -d`; inspect logs and health after recreation. A service rebuild/recreate interrupts that service briefly; do not run it against a currently used stack without planning the maintenance window.

## Cache behavior

- Frontend Nginx serves hashed Vite `/assets/` files with `public, max-age=31536000, immutable` and SPA HTML with `no-cache`.
- Each Vercel project also has matching headers in its app-level `vercel.json`.
- API and health responses get backend `Cache-Control: no-store`. The Admin Redis JSON caches remain server-side and retain their existing 10-second TTL; authentication runs before cache lookup.
- Cloudinary remains direct image delivery. Current observed URL response policy is provider-controlled `private, no-transform, immutable, max-age=2592000` (30 days); Compose does not proxy or override it. Dynamic upload replacement stores new versioned Cloudinary URLs.
- Nginx does not cache API responses or add static asset policy to API locations.

## Troubleshooting

- `api1` / `api2` unhealthy: inspect logs; validate Atlas allow-list/network access, `MONGO_URI`, Redis and JWT/OTP environment values.
- Worker unhealthy: check `docker compose logs worker`, SMTP values and `/health/worker`; BullMQ uses the same Redis service as APIs.
- Images fail in profile or donations: verify backend Cloudinary variables and Atlas connectivity. Credentials never belong in frontend build args.
- CORS rejected: ensure browser origins exactly match `FRONTEND_URLS` (including local published ports or public HTTPS hostnames).
- A port is already in use: change the corresponding host port in root `.env`, then validate with `docker compose config` before applying.
- Check actual cache headers with `curl -I http://localhost:8081/` and a hashed `/assets/...` URL from the HTML. For API use `curl -i http://localhost:8080/health/ready`; authenticated API requests must also remain `no-store`.

## Deployment notes

The base Compose layout builds all three frontends, runs two API instances, one worker, Redis and Nginx. MongoDB Atlas, Cloudinary and production SMTP remain external. Configure production secrets in `backend/.env` on the host (or in a secrets manager), restrict host firewall access to required published frontend/gateway ports, use valid HTTPS termination in front of Nginx, set the public browser origins in `FRONTEND_URLS`, and configure verified SMTP sender credentials. Mailpit exists only in the development overlay; it is absent from the base Compose configuration.
