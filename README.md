# Collaborative Whiteboard

## Run locally

1. Copy `server/.env.example` to `server/.env` and set `MONGO_URI` and a
   `JWT_SECRET` with at least 32 bytes.
2. In one terminal, run `cd server && npm ci && npm run dev`.
3. In another terminal, run `cd client && npm ci && npm run dev`.

The client uses `http://localhost:3000` by default. To override it, set
`VITE_SERVER_URL` in `client/.env`.

## Deploy

The frontend is configured for Vercel (`vercel.json`); the Express and
Socket.IO backend must run as a persistent web service. Deploy the backend to
Render using `render.yaml`, then set the following:

- In Render, set `MONGO_URI` to the production MongoDB connection string and
  `CLIENT_ORIGINS` to the exact Vercel site origin (for example,
  `https://your-project.vercel.app`). Add any required LiveKit credentials.
  Render generates `JWT_SECRET` from the Blueprint configuration.
- In Vercel, set `VITE_SERVER_URL` to the Render service origin (for example,
  `https://collaborative-whiteboard-api.onrender.com`) and redeploy.

`CLIENT_ORIGINS` accepts a comma-separated list of exact origins if you also
need to allow local development or Vercel preview deployments. Do not include
trailing slashes or commit production secrets.

Keep the Render backend at one instance unless you add a shared Socket.IO
adapter; room presence and socket membership currently use the in-memory
adapter.