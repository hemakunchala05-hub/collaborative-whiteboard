# Collaborative Whiteboard

## Run locally

1. Copy `server/.env.example` to `server/.env` and set `MONGO_URI` and a
   `JWT_SECRET` with at least 32 bytes.
2. In one terminal, run `cd server && npm ci && npm run dev`.
3. In another terminal, run `cd client && npm ci && npm run dev`.

The client uses `http://localhost:3000` by default. To override it, set
`VITE_SERVER_URL` in `client/.env`.

## Deploy

The frontend is configured for Vercel (`vercel.json`). The Express and
Socket.IO backend needs a persistent Node web service; the included
`render.yaml` configures one on Render.

1. Create a production MongoDB database and database user. Set its network
   access to permit connections from the backend host.
2. In Render, create a Blueprint from this repository and deploy the
   `render.yaml` service. Set `MONGO_URI` to the production connection string
   and `CLIENT_ORIGINS` to the exact frontend origin, such as
   `https://your-project.vercel.app` (no trailing slash). Render generates
   `JWT_SECRET` from the Blueprint configuration. Set `LIVEKIT_URL`,
   `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` if you want to enable voice.
3. Wait for the Render deployment to become healthy, then verify
   `https://<your-render-service>.onrender.com/health` returns
   `{"status":"ok"}`. Use the service origin (without `/health`) in the next
   step.
4. In Vercel, import the repository with the repository root as the project
   root. Set `VITE_SERVER_URL` to the Render service origin, for example
   `https://collaborative-whiteboard-api.onrender.com`, and deploy. The
   included Vercel configuration installs and builds the client under `client/`
   and serves `client/dist`.
5. Add the final Vercel production origin to Render's `CLIENT_ORIGINS` if it
   changed, then redeploy the backend. Test registration/login, board
   save/reload, room joining, and live updates using two browser sessions.

`CLIENT_ORIGINS` accepts a comma-separated list of exact origins if you also
need to allow local development or Vercel preview deployments. Do not commit
production secrets. Keep the Render backend at one instance unless you add a
shared Socket.IO adapter; room presence and socket membership currently use
the in-memory adapter.

The interface supports current desktop and mobile browsers. Use HTTPS in
production for secure browser APIs and voice; on touch devices, use one finger
to draw and two fingers to pan/zoom the canvas.

## Checks

Run the backend and client checks from their respective directories:

```sh
cd server && npm test
cd ../client && npm test && npm run build
```