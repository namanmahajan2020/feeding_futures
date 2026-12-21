# Redis read-cache phase

## Scope

The API uses cache-aside Redis caching for the four public, read-only admin demo lists:

- `GET /api/admin/users`
- `GET /api/admin/delivery-partners`
- `GET /api/admin/feedback`
- `GET /api/admin/donations`

Each exact URL, including pagination query parameters, has a separate namespaced cache key and a 10-second expiry. Only successful JSON responses are stored. Pagination headers are restored on cache hits. Responses identify `X-Data-Cache: HIT` or `MISS` for diagnostics.

## Failure behavior and freshness

The cache is an optimization. Redis read or write failures do not change the endpoint response; reads go to MongoDB. Entries expire after 10 seconds, so dashboard lists can be at most 10 seconds stale after a write. No authenticated user-specific endpoints, OTP routes, login responses, or mutation responses are cached.

## Verification

Backend tests cover cache hits, query separation, pagination headers, and Redis failure bypass. A local read-only request to the admin donations endpoint returned `MISS` then `HIT` with HTTP 200. The existing Docker Redis service and environment configuration are reused; no new secrets or production settings are required.
