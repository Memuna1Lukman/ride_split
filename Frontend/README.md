# Ride Split frontend

React/Vite client for the Ride Split Ghana MVP. The current driver experience
uses authenticated HTTP polling for offers and ride status; WebSockets and live
driver tracking are not implemented.

## Local development

1. Start the backend services from `Backend/`:

   ```bash
   cp .env.example .env
   docker compose up -d --build
   ```

2. In this directory, install dependencies and configure the API URL:

   ```bash
   npm ci
   cp .env.example .env
   npm run dev
   ```

`VITE_API_URL` defaults to `http://localhost:8000` and is the supported API
configuration used by all clients. Ride creation requires a valid
`VITE_MAPBOX_ACCESS_TOKEN`: place search and route calculation must succeed. See
`src/pages/RideRequestPage.jsx` for this behavior.

## Verification

```bash
npm run lint
npm run build
```

The browser stores only a cached profile for display. Authentication is held in
an HTTP-only backend cookie, and the frontend does not store payment details.
