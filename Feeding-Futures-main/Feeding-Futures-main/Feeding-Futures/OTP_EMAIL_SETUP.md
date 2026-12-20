# OTP, email and background worker setup

## Local services

From this directory, start Redis and Mailpit with `docker compose up -d`. Redis is available at `redis://127.0.0.1:6379`; Mailpit SMTP is `127.0.0.1:1025` and its inbox UI is `http://localhost:8025`. This is self-hosted local software and does not require a managed Redis subscription.

Copy `backend/.env.example` to `backend/.env`, keep the existing MongoDB URI and JWT settings, and set random secrets for `JWT_SECRET` and `OTP_HASH_SECRET` (at least 32 characters each). Local Mailpit settings use no SMTP authentication. Never commit `.env`.

## Start the apps

Run these in separate terminals:

```sh
cd backend && npm install && npm start
cd backend && npm run worker
cd user && npm install && npm run dev
cd delivery && npm install && npm run dev
cd admin && npm install && npm run dev
```

The email worker is a separate process. The API queues email and returns without waiting for SMTP. OTP queue data is encrypted in Redis; MongoDB stores only its HMAC hash. OTPs expire after five minutes, permit five attempts, and have a 60-second resend cooldown. User login returns a JWT only after OTP verification. Older user accounts without the new `emailVerified` field are treated as unverified and must verify once.

## Brevo SMTP

1. Create a Brevo account and authenticate the sender/domain used for the `EMAIL_FROM` address.
2. Enable transactional email and create SMTP credentials in Brevo.
3. Configure `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, and `EMAIL_FROM_NAME` in the backend and worker environments.
4. Keep credentials in provider environment settings, not in the repository.

Brevo currently documents a Free plan allowance of 300 emails per day. Daily sends reset and do not roll over; transactional email beyond the normal daily allowance can be held in Brevo's retry queue. See [Brevo Free plan limits](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan) and [Brevo SMTP setup](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP). Provider limits and eligibility can change.

## Routes

| Method | Route | Behavior |
|---|---|---|
| POST | `/api/users/signup` | Creates an unverified user and queues an email verification OTP. |
| POST | `/api/users/login` | Checks the password, then queues a login or verification OTP. |
| POST | `/api/users/otp/resend` | Resends an eligible pending OTP subject to cooldown and limits. |
| POST | `/api/users/otp/verify` | Verifies and consumes a code, then returns the user JWT. Body: `email`, `purpose`, `otp`. |
| GET | `/health/live` | Process liveness. |
| GET | `/health/ready` | MongoDB and Redis readiness. |
| GET | `/health/worker` | Worker heartbeat and queue counts; does not include secrets. |

Donation emails cover submission, acceptance/processing, and collection/pickup states supported by the current app. Notification events are embedded in the donation document before enqueueing; the worker periodically re-enqueues pending events after restarts. SMTP delivery is at-least-once around provider/network failures, so rare duplicate emails remain possible if SMTP accepts a message but the worker loses its acknowledgement before MongoDB records success.

## Tests and deployment

`cd backend && npm test` runs OTP crypto unit tests. `npm run check` performs backend syntax checks. Frontend checks are `npm run lint` and `npm run build` from each frontend directory. Full OTP, queue and SMTP integration checks need MongoDB, Redis and Mailpit or Brevo running; measured service latency should be recorded in that environment rather than inferred from unit tests.

Deploy the API and worker as separate Node processes with the same `MONGO_URI`, Redis settings, OTP/JWT secrets, and SMTP configuration. Configure all secrets in the respective hosting provider. Vercel can continue serving the three React apps; configure `VITE_API_BASE_URL` for each. Keep Redis persistent and private. The current Render service blueprint contains the API only; create/configure the separate worker process in the hosting dashboard. No production provider settings are changed by this repository.

The current email features do not alter the existing static image storage. No Cloudinary integration was found in the repository snapshot, so Cloudinary URL transformations were not added; below-the-fold local images use native lazy loading and asynchronous decoding.
