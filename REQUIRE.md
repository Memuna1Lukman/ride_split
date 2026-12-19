# Ride Split MVP implementation status

Ride Split is a Ghana-focused group-ride prototype. Passengers create a ride,
invite registered passengers, and split a completed fare. Registered drivers
submit vehicle details and can receive offers only after administrator approval.

This document describes the current repository, not a promise of future
features.

## Implemented

- FastAPI API with SQLAlchemy, Alembic, PostgreSQL/PostGIS, and Redis available
  in Docker Compose.
- Cookie-based JWT sessions. Development may use HTTP with `COOKIE_SECURE=false`;
  production requires `APP_ENV=production`, a non-default `SECRET_KEY`,
  `COOKIE_SECURE=true`, and HTTPS. If TLS terminates at a reverse proxy, that
  proxy must forward HTTPS to the application or terminate redirects correctly.
- Passenger registration, login/logout, ride creation, invitations, participant
  capacity checks, driver offers, and database-protected single-driver
  acceptance.
- Driver applications with `PENDING`, `APPROVED`, and `REJECTED` states.
  Admin-only endpoints review and decide applications.
- Approved-driver and vehicle-seat checks occur inside the locked acceptance
  transaction. Ride transitions are validated and terminal rides cannot reopen.
- Final fare recording in integer pesewas with deterministic equal splitting.
  Each passenger receives one immutable payment obligation; payment attempts
  are modeled separately.
- Focused pytest coverage for fare rounding, auth permissions, approval rules,
  invitation responses, and ride transitions.

## Deliberately not implemented

- Driver offer and ride updates are authenticated HTTP polling. There is no
  WebSocket transport, Redis pub/sub dispatch, live ETA, or live trip sharing.
- No payment provider is selected or integrated. There are no card details,
  provider callbacks, or claims that money has been collected. A future
  provider integration must add signed, idempotent webhook handling and Ghana
  regulatory review before real-money use.
- Ratings, surge pricing, scheduled rides, unrelated-group pooling, payouts,
  refunds, and advanced administration remain outside this MVP slice.

## Local setup

```bash
cd Backend
cp .env.example .env
# Replace SECRET_KEY with a random value of at least 32 characters.
python3 -m venv venv
./venv/bin/pip install -r requirements.txt
docker compose up -d --build

cd ../Frontend
npm ci
cp .env.example .env
npm run dev
```

Compose starts PostGIS and Redis in the background, retries Alembic migrations briefly during
database startup, and serves the API on `http://localhost:8000`. For host-side
backend work, create `Backend/.env` from `Backend/.env.example`; never commit
that file or real credentials. Redis is required for login rate limiting; if it
is unavailable, login fails closed with a temporary-service error rather than
silently disabling the limiter.

Apply migrations and replace all API replicas together. Do not run an older API
binary against this schema after provisioning administrators: older binaries do
not understand the `ADMIN` role or the driver-approval workflow.

Administrator provisioning is intentionally not a public API operation. After
the database is running, provision an administrator interactively from the
backend directory; the command prompts for the password and never stores it in
the command line or repository:

```bash
cd Backend
./venv/bin/python -m scripts.create_admin \
  --email admin@example.invalid \
  --full-name "Ride Split Admin" \
  --phone 0200000000
```

Use a real operational email and phone in a deployment, and protect the
terminal/session used for provisioning.

## Checks

```bash
cd Backend && TEST_DATABASE_URL=postgresql+psycopg://dispatch:dispatch@localhost:15432/dispatch_test ./venv/bin/python -m pytest
cd ../Frontend && npm run lint && npm run build
```

CI runs those backend tests and frontend checks on pushes and pull requests.

## Decisions still required

The PRD in `REQUIREMENTS.md` remains the authority for unresolved product
choices. Before expanding the affected behavior, decide whether vehicle
capacity uses ride maximum or confirmed passengers,
cancellation rules, payment timing/provider, and whether fare splitting is
post-trip only or estimated and reconciled. The participant list freezes when
matching begins: pending invitations expire and confirmed non-creators cannot
leave after that point. Vehicle checks use confirmed passengers at acceptance
as a conservative interim rule and should be confirmed before launch.
