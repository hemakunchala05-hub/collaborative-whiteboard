# Collaborative Whiteboard

## Run locally

1. Copy `server/.env.example` to `server/.env` and set `MONGO_URI` and a
   `JWT_SECRET` with at least 32 bytes.
2. In one terminal, run `cd server && npm ci && npm run dev`.
3. In another terminal, run `cd client && npm ci && npm run dev`.

The client uses `http://localhost:3000` by default. To override it, set
`VITE_SERVER_URL` in `client/.env`.

## Deploy

This setup uses free tiers for a personal/resume demo: MongoDB Atlas Free,
Render Free, and Vercel Hobby. It is not production-grade. Do not select paid
plans, add paid add-ons, or purchase a custom domain. The Render Blueprint
explicitly sets `plan: free`. If a provider asks you to upgrade or add billing
details, stop and check the selected plan before continuing.

1. Create a MongoDB Atlas Free cluster and database user. Use the free cluster
   (not Flex or a dedicated cluster), and configure network access so the
   Render backend can connect. Keep the database username and password private.
2. In Render, create a Blueprint from this repository and deploy the
   `render.yaml` service. Confirm the service plan is **Free**. Set `MONGO_URI`
   to the Atlas connection string and `CLIENT_ORIGINS` to the exact frontend
   origin, such as `https://your-project.vercel.app` (no trailing slash).
   Render generates `JWT_SECRET` from the Blueprint configuration.
3. Wait for the Render deployment to become healthy, then verify
   `https://<your-render-service>.onrender.com/health` returns
   `{"status":"ok"}`. Use the service origin (without `/health`) in the next
   step.
4. In Vercel, import the `client` Vite application as a single project using
   the personal **Hobby** plan and `client/` as the project root. Set
   `VITE_SERVER_URL` to the Render service origin, for example
   `https://collaborative-whiteboard-api.onrender.com`, and deploy. The
   included Vercel configuration uses commands relative to `client/` and
   publishes `dist`; the free `vercel.app` domain is sufficient.
5. Add the final Vercel production origin to Render's `CLIENT_ORIGINS` if it
   changed, then redeploy the backend. Test registration/login, board
   save/reload, room joining, and live updates using two browser sessions.

`CLIENT_ORIGINS` accepts a comma-separated list of exact origins if you also
need to allow local development or Vercel preview deployments. Do not commit
secrets. Free Render services can sleep after 15 minutes without traffic and
may take about a minute to wake; the free filesystem is temporary. Keep the
backend at one instance unless you add a shared Socket.IO adapter; room
presence and socket membership currently use the in-memory adapter. Treat
demo data as temporary and monitor the providers' free-tier usage limits.

### Voice and microphone

The app's room voice uses LiveKit WebRTC. To enable it, use LiveKit Cloud's
**Build** plan, currently $0/month, and add `LIVEKIT_URL`,
`LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` to the Render service's environment
settings. LiveKit's Build plan currently includes 5,000 WebRTC participant
minutes and 50 GB of downstream transfer per month. Its free-plan quotas are
hard caps: new usage fails after the allowance is reached rather than accruing
overage charges. Do not select Ship/Scale, enable paid inference, recording,
or other paid add-ons. If LiveKit asks you to enable billing or upgrade, stop
before accepting. Usage limits and prices can change; confirm them in the
[LiveKit pricing](https://livekit.com/pricing) and
[quota documentation](https://docs.livekit.io/deploy/admin/quotas-and-limits/)
before enabling the service.

The interface supports current desktop and mobile browsers. Use HTTPS in
production for secure browser APIs and voice; on touch devices, use one finger
to draw and two fingers to pan/zoom the canvas.

## Checks

Run the backend and client checks from their respective directories:

```sh
cd server && npm test
cd ../client && npm test && npm run build
```