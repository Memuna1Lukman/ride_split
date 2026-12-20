# Ride Split Architecture

## Overview

Ride Split is a Ghana-focused ride-sharing MVP built as a **modular monolith**
with a separately developed frontend.

It is not currently a collection of independently deployed microservices. The
backend is one FastAPI application, but its business logic is organized into
domain-oriented modules. This keeps deployment simple while giving the code a
clear path for future growth.

```text
React/Vite frontend
        |
        | HTTP requests with an HTTP-only session cookie
        v
Single FastAPI backend
  ├── authentication and users
  ├── rides and invitations
  ├── driver applications and matching
  ├── administrator actions
  └── fare finalization and splitting
        |
        ├── PostgreSQL + PostGIS
        └── Redis
```

## Main components

### Frontend

The frontend is a React application built with Vite. It provides passenger,
driver, and administrator-facing screens and calls the backend over HTTP.

Driver offers and ride status currently use authenticated polling. WebSockets,
live trip tracking, and live ETAs are not implemented.

### Backend

The backend is a single FastAPI process. Its main boundaries are:

- `routes/auth.py` and `oauth.py` — login, logout, and authenticated sessions.
- `routes/user.py` — passenger registration and user operations.
- `routes/rides.py` — ride creation, invitations, participants, matching, and
  fare finalization endpoints.
- `routes/drivers.py` — driver profiles, availability, offers, and ride
  lifecycle actions.
- `routes/admin.py` — administrator-only driver approval operations.
- `services/` — domain rules and transaction-oriented business logic.
- `models.py` and `schemas.py` — database models and API validation models.

The services share the same application database and SQLAlchemy session. Ride
and invitation operations use PostgreSQL row locks where concurrent requests
could otherwise change capacity, membership, or assignment decisions.

### Data and infrastructure

- PostgreSQL stores users, rides, invitations, driver profiles, offers, fare
  obligations, and payment-attempt records.
- PostGIS stores and queries geographic locations.
- Redis provides distributed login rate limiting across API instances.
- Alembic manages database migrations.
- Docker Compose runs the API, PostgreSQL/PostGIS, and Redis for local
  development.

Payment-provider processing is deliberately not part of the current system.
The database can represent fare obligations and separate payment attempts, but
the application does not process cards, collect money, or accept unverified
provider callbacks.

## Typical request flow

1. A passenger uses the React frontend to create a ride.
2. The FastAPI ride service stores the ride and creator participant in one
   transaction.
3. The creator sends invitations through the API.
4. Invitees accept invitations while the ride is gathering passengers.
5. When matching begins, the ride row is locked, pending invitations expire,
   and the participant list becomes frozen.
6. Matching offers an approved, available driver.
7. Competing driver responses are serialized through database locks and
   database constraints so only one active assignment can succeed.
8. After completion, an authorized driver or administrator finalizes the fare.
   Equal passenger shares are calculated in integer pesewas, including exact
   remainder handling.

## Why this is a modular monolith

The system has meaningful internal modules, but they are deployed together and
share process and database boundaries. This provides several useful MVP
properties:

- simple local development and deployment;
- straightforward transactions across ride, participant, and assignment data;
- fewer network calls between related domain operations;
- one place to enforce authentication and authorization.

The trade-off is that the backend cannot independently deploy or scale one
business module without deploying the application. Shared models and database
access also mean that internal boundaries must be maintained by convention and
tests unless they are made stricter over time.

## Scaling approach

The API can be scaled horizontally by running multiple FastAPI instances
behind a load balancer. This requires shared PostgreSQL and Redis, which is why
login rate limiting is Redis-backed rather than process-local.

The first likely scaling constraints are:

- PostgreSQL query load and transaction contention;
- geospatial driver matching queries;
- polling frequency from driver clients;
- operational work that runs inside API requests.

Before extracting services, the project should measure these bottlenecks and
add indexes, query improvements, caching, or background jobs where appropriate.

## Possible future extraction candidates

Extraction should follow a demonstrated need rather than happen solely because
the code has modules. If the system grows, these are possible candidates:

- driver matching, if matching becomes compute-heavy or needs independent
  workers;
- notifications, if email, SMS, push, or real-time delivery is introduced;
- payment integration, once a provider and webhook/refund/settlement design
  are approved;
- analytics or reporting, if those workloads compete with transactional rides.

Each extraction would need an explicit API or event contract, ownership of its
data, authentication between services, observability, retry behavior, and a
plan for consistency with the ride system.

## Current architectural decisions

- Keep the backend as a modular monolith for the MVP.
- Use PostgreSQL transactions and constraints for important ride invariants.
- Use Redis for shared rate-limiting state.
- Keep frontend and backend as separately buildable projects.
- Describe real-time behavior honestly as HTTP polling until WebSockets or a
  comparable transport is implemented.
- Do not describe payments as supported until provider-dependent security and
  regulatory requirements are designed and verified.
