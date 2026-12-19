# Ride Split frontend

React/Vite client for the Ride Split Ghana MVP. The current driver experience
uses authenticated HTTP polling for offers and ride status; WebSockets and live
driver tracking are not implemented.

## Local development

1. Start the backend services from `Backend/`:

   ```bash
   cp .env.example .env
   docker compose up --build
   ```

2. In this directory, install dependencies and configure the API URL:

   ```bash
   npm ci
   cp .env.example .env
   npm run dev
   ```

`VITE_API_BASE_URL` defaults to `http://localhost:8000`. A Mapbox public token
is optional; the map falls back to its built-in preview without one.

## Verification

```bash
npm run lint
npm run build
```

The browser stores only a cached profile for display. Authentication is held in
an HTTP-only backend cookie, and the frontend does not store payment details.
