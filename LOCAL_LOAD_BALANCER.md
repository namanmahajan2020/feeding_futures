# Local API load-balancing phase

This optional local setup runs two stateless Express API instances behind Nginx. Redis is shared for rate limits, cache entries, and BullMQ. MongoDB remains the existing configured database. The email worker stays separate so this setup cannot unexpectedly process existing database queues; OTP and notification emails require a separately configured worker to be running. The normal `docker-compose.yml` workflow is unchanged.

## Start

The setup reads the existing ignored `backend/.env` for MongoDB and JWT/OTP secrets. It overrides only container-local Redis, SMTP, frontend origins, and proxy settings. The backend Docker build excludes `.env` files from the image.

```powershell
docker compose -f docker-compose.yml -f docker-compose.lb.yml up --build
```

Nginx listens on `http://localhost:8080`. The API replicas are not published directly to the host. Mailpit remains at `http://localhost:8025`.

## Verify

```powershell
curl.exe -i http://localhost:8080/health/live
curl.exe -i "http://localhost:8080/api/admin/donations?limit=1"
```

The `X-API-Instance` response header identifies the replica that handled a request (`api1` or `api2`). Repeat the health request to observe balancing:

```powershell
1..8 | ForEach-Object { curl.exe -sSI http://localhost:8080/health/live | Select-String "X-API-Instance" }
```

API JSON request logs include a per-process request ID and instance ID. To inspect both replicas, read the container logs:

```powershell
docker compose -f docker-compose.yml -f docker-compose.lb.yml logs api1 api2 nginx
```

For the user Vite app to call the local Nginx entry point without editing `.env`:

```powershell
$env:VITE_API_BASE_URL = "http://localhost:8080"
npm run dev -- --port 5176 --strictPort
```

## Design notes

- JWT authentication is stateless, so API requests do not require sticky sessions.
- Redis-backed rate limiting and BullMQ are shared by both API containers.
- Nginx uses least-connections balancing and passive failure handling. Docker health checks use `/health/live`; readiness still checks MongoDB and Redis.
- Vercel already serves the static user, delivery, and admin apps through its CDN. This setup does not change their deployment configuration.
- This is a local scaling exercise, not production deployment configuration. The sample Nginx image and two local instances are for development verification only.
