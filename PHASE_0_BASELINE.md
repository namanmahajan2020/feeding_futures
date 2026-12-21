# Phase 0: baseline and change safety

## Current architecture

- Three independent Vite/React applications: `user`, `delivery`, and `admin`.
- One Express 5 API under `backend`, using Mongoose with MongoDB.
- Frontend deployment configuration is present for Vercel; backend configuration is present for Render and Vercel.
- Frontends call the shared API with `VITE_API_BASE_URL`.

```mermaid
flowchart LR
  U[User React app] --> API[Express API]
  D[Delivery React app] --> API
  A[Admin React app] --> API
  API --> DB[(MongoDB)]
  U --> CDN[Vercel static hosting/CDN]
  D --> CDN
  A --> CDN
```

## API and callers

| API area | Current routes | Main caller / purpose |
|---|---|---|
| Users | `POST /api/users/signup`, `POST /api/users/login` | User app account creation and login |
| Delivery partners | `POST /api/delivery/signup`, `POST /api/delivery/login` | Delivery app account creation and login |
| Donations | `POST /api/food-donation`, `POST /api/food-donation/get`, `GET /api/food-donation`, donation status/assignment/rating updates | User creates and views donations; delivery app lists and updates them |
| Admin | `GET /api/admin/users`, `/feedback`, `/donations` | Admin dashboard |
| Feedback | `POST /api/feedback` | User and delivery apps |

## Baseline security and data findings

- User and delivery login endpoints verify passwords but do not issue an authenticated session or token.
- Admin credentials are checked in the admin frontend using `VITE_ADMIN_EMAIL` and `VITE_ADMIN_PASSWORD`; the frontend then stores role/login flags in browser storage. These checks do not protect backend routes, and Vite `VITE_*` values are shipped to browsers.
- Admin list endpoints and donation list/update endpoints currently have no server-side authentication middleware.
- Donation lookup accepts an email in the request body. Donation updates accept caller-provided status/partner values; authorization and valid transition rules are not enforced in the routes.
- MongoDB schemas include unique email fields for users and delivery partners and timestamps. Donation records currently have no explicit indexes or location coordinates.
- The API connects to MongoDB before handling requests and has an Express JSON parser; no explicit request size limit, security-header middleware, or rate limiter is configured in `server.js`.

## Configuration and rollback status

- Backend `.env` exists locally and is ignored by the project `.gitignore` (`*.env`). Its contents were not read or copied into this document.
- This workspace snapshot does not contain a `.git` directory, so tracked-file status, commit history, and Git-based rollback cannot be verified here.
- Render/Vercel account settings and MongoDB Atlas backup/restore status are not accessible from this workspace. Confirm a current database backup and deployment rollback path in those provider dashboards before Phase 1 changes.
- The Render config refers to `MONGO_URI` as a database resource while leaving `fromDatabase` empty; confirm the actual production environment variable is configured in Render.

## Phase 0 completion checklist

- [x] Map apps, API, database, and deployment configuration present in the workspace.
- [x] Map current API route groups and frontend callers.
- [x] Identify authentication and data-flow concerns to address in Phase 1.
- [x] Confirm the local env file is ignored without exposing its values.
- [ ] Verify remote repository history and whether any secrets were ever committed or deployed to the client bundle.
- [ ] Verify MongoDB backup/restore and production deployment rollback from provider dashboards.
- [ ] Confirm the production API URL and configured frontend origins for all three apps.

The remaining checklist items require access to the actual Git remote and hosting/database dashboards; this workspace snapshot does not include those credentials or provider state. The initial snapshot findings above describe the pre-change baseline. The API has since been updated with signed role tokens for user and delivery routes, request validation, rate limits, security headers, bounded queries, and atomic delivery status transitions. Admin login and read-only dashboard endpoints intentionally retain public demo access for the university presentation. See `backend/SECURITY_SETUP.md` for configuration and rollout details.
