# Isolated E2E test environment

This setup is separate from the deployed `feeding-futures` Compose project. It defines its own MongoDB database, Redis instance, BullMQ namespace, Mailpit instance, network, and named volumes. Do not combine `docker-compose.e2e.yml` with `docker-compose.yml` or `docker-compose.lb.yml`.

## Safety boundaries

- The test API and worker use only `e2e-mongo`, `e2e-redis`, and `e2e-mailpit` on the dedicated `feeding-futures-e2e` network.
- MongoDB and Redis have no published host ports. The API is available only at `127.0.0.1:5180`; Mailpit UI/SMTP are only at `127.0.0.1:8028` and `127.0.0.1:1028`.
- Compose sets the database URI, Redis URL, SMTP host, sender, and BullMQ prefix directly. They cannot be redirected by values in `.env.e2e`.
- The template contains no Cloudinary credentials. Leave these blank until a dedicated non-production Cloudinary account/cloud and test API key are available. Never enter the deployed account’s credentials. Cloudinary tests must remain skipped while these are blank.
- This isolation is operational, not a credential firewall: inspect the rendered E2E Compose configuration locally before first startup, and do not supply production credentials or production Compose files.

## One-time local setup

1. Copy `.env.e2e.example` to `.env.e2e`. `.env.e2e` is ignored by Git.
2. Generate two different random values of at least 32 characters for `E2E_JWT_SECRET` and `E2E_OTP_HASH_SECRET`. Keep these local and unrelated to deployed secrets.
3. Set a dedicated test Admin email. Generate a bcrypt hash for a test-only password using the existing `bcryptjs` dependency; put the hash in single quotes in `E2E_ADMIN_PASSWORD_HASH` so Compose preserves the `$` characters. Keep the matching password in the ignored `E2E_ADMIN_TEST_PASSWORD` field for local manual login. Do not use or copy the deployed Admin password/hash.
4. Leave `E2E_CLOUDINARY_*` blank unless a separate test Cloudinary account and restricted test API key have been provisioned.
5. Confirm the intended configuration without printing secrets:

   ```powershell
   docker compose -p feeding-futures-e2e -f docker-compose.e2e.yml --env-file .env.e2e config --quiet
   ```

   If this fails, stop. Do not add the production Compose files to make it pass.

## Start and connect the frontends

Start only the isolated dependencies/API/worker:

```powershell
docker compose -p feeding-futures-e2e -f docker-compose.e2e.yml --env-file .env.e2e up -d --build
```

Verify API readiness at `http://localhost:5180/health/ready`, worker readiness via `docker compose ... ps`, and test mail in the Mailpit UI at `http://localhost:8028`. No email leaves Mailpit.

Run each frontend from a separate PowerShell window, setting only its public API base URL:

```powershell
# User, from user/
$env:VITE_API_BASE_URL = 'http://localhost:5180'; npm run dev -- --port 5173

# Admin, from admin/
$env:VITE_API_URL = 'http://localhost:5180'; npm run dev -- --port 5174

# Delivery, from delivery/
$env:VITE_API_BASE_URL = 'http://localhost:5180'; npm run dev -- --port 5175
```

Do not set Admin credentials in a `VITE_*` variable; Vite embeds those in browser assets. Admin login uses the server-configured test account.

## Dedicated test accounts

- **Admin:** use `E2E_ADMIN_EMAIL` and `E2E_ADMIN_TEST_PASSWORD` from local `.env.e2e`; the API receives only its bcrypt hash. Create no deployed account.
- **User:** sign up from the isolated User frontend with a unique address in a controlled test mailbox. Read the OTP only from the isolated Mailpit UI.
- **Delivery Partner A and B:** sign up through the isolated Delivery frontend with two different controlled test addresses and distinct names/locations. Record their generated account IDs and tokens only in local test notes. No accounts are created by this preparation step.

Use unique test addresses/records per run. Keep bearer tokens out of logs, screenshots, and committed files.

## Cloudinary prerequisites

Image upload, replacement, and deletion need a separate Cloudinary cloud/product environment and a test-only API key with only the required upload/delete permissions. Set its values in `.env.e2e` using the `E2E_CLOUDINARY_*` names. The Compose file maps only these test values into the E2E API/worker. The application currently has no explicit Cloudinary “test mode” guard, so blank credentials are the safe default; do not run image cases until the separate account is confirmed.

## Cleanup after separately approved tests

Cleanup is not performed by this preparation:

1. Stop the three local Vite processes and remove only test-created users, delivery partners, donations, and notification records from the `feeding_futures_e2e` database. No general user/donation deletion API exists; use a reviewed, ID-scoped script or a disposable database reset. Never run cleanup against the deployed database.
2. Remove only Cloudinary public IDs recorded by the E2E run using the test account. Never use broad folder deletion.
3. Clear only messages in this isolated Mailpit instance. Queue jobs belong to the dedicated E2E Redis and `feeding-futures-e2e-` prefix; inspect counts and test job IDs before any removal.
4. Keep or remove the isolated E2E containers/volumes only with an explicit cleanup decision. Do not use `docker compose down -v`, global prune, or commands against the production Compose project.
5. Delete local `.env.e2e` securely when no longer needed. It must never be committed.

## Current prerequisites / limitations

- A dedicated test Cloudinary account/API key is not present in the template; upload cases are blocked until provisioned.
- Stripe/Razorpay integration is not present in the inspected application, so sandbox payment and webhook cases cannot run.
- E2E cleanup needs a reviewed ID-scoped script or disposable-database reset because delete endpoints for users, donations, and feedback were not found.
- This file only prepares configuration. No services, accounts, emails, images, database records, queues, or payments were created or changed.
