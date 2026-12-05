# Production Deployment & Operations Guide

> **Pre-Deployment Gate:** Do **not** deploy publicly, purchase paid cloud tiers, or modify OAuth settings until you choose and approve your target domains and hosting providers.

---

## 1. Recommended Simple Deployment Architecture

TatkalEngine runs cleanly as two independently managed services plus MongoDB Atlas—without Dockerfiles, Kubernetes clusters, or microservice complexity:

1. **Backend (`server/`) -> Long-Lived Node Web Service (Render Web Service or Railway)**
   - Runs persistent `node server.js` so Express REST endpoints, **Socket.io WebSockets**, `HOLD_SWEEP_INTERVAL_MS` background hold sweeps, and `queueService` batch admissions stay active inside one Node process.
   - Serverless-only platforms (e.g., pure Vercel Functions / Netlify Functions) are **not recommended** for `server/` because stateless ephemeral functions break persistent Socket.io WebSocket rooms and periodic hold-expiry intervals.
2. **Frontend (`client/`) -> Static Edge Host (Vercel or Netlify)**
   - Serves Vite's static bundle (`client/dist/`). Because the UI preserves view state in URL hash fragments (`#trains`, `#movies`, `#bookings`, `#lab`), static hosts work directly without complex server-side rewrite rules.
3. **Database -> MongoDB Atlas (M0+ Replica Set)**
   - Already supports multi-document ACID transactions (`runWithOptionalTransaction`), partial unique indexes, and TTL logs.

### Hosting Comparison for Students

| Option | Free / Student Tier | Socket.io WebSocket Support | Cold Start / Persistence | Build & Start Simplicity | Verdict |
|---|---|---|---|---|---|
| **Vercel (Frontend) + Render Free (Backend)** | Free hobby tiers for both (`$0/mo`, no billing required on basic hobby plans where available) | Full HTTP + WebSocket support while Render instance is awake | Render Free spins down after ~15 min inactivity (~30–50s first wakeup; background timers pause while asleep) | Very simple: Vercel Root `client` (`npm run build` -> `dist`); Render Root `server` (`npm start`) | **Recommended `$0` Student Option** |
| **Vercel (Frontend) + Railway (Backend)** | Usage-based trial / `$5/mo` Hobby allowance | Excellent persistent WebSockets with minimal cold starts | Stays warm cleanly while credit remains; auto-sleep optional | Native monorepo folder root (`server`), zero config | **Best Always-On Demo UX** (check credit balance) |
| **Single Render Web Service (Static + API)** | Free tier (`$0/mo`) | Full WebSocket support | Same 15 min idle sleep on free tier | Requires wiring Express static serving if combined; separate deploy stays cleaner | **Alternative Single-Vendor Setup** |

> **Important Check on Background Sweepers & Free Tiers:** Even if a free backend host sleeps overnight and wakes slowly, TatkalEngine still runs **lazy hold-expiry enforcement** inside read/checkout requests (`holdExpiryService.js`), so expired holds cannot block inventory once a user visits.

---

## 2. Production vs Development Environment Configuration

Never share real `.env` files across environments or commit them to Git.

### Backend Variables (`server/` -> Host Dashboard)

| Variable | Development Value | Production Value | Security Rule |
|---|---|---|---|
| `NODE_ENV` | `development` | `production` | Keeps production Node defaults |
| `PORT` | `5000` | Auto-injected by Render/Railway (or `5000`) | Server reads `process.env.PORT \|\| 5000` |
| `MONGODB_URI` | `mongodb+srv://...` (dev cluster/db) | Dedicated prod Atlas URI (`.../tatkal_engine_prod`) | **Private** — use least-privilege DB user, never log |
| `MONGO_MAX_POOL_SIZE` | `20` | `20` (safe well below Atlas M0 500-conn limit) | Tunable per instance |
| `JWT_SECRET` | Dev test string | Fresh `32+` byte random secret (`openssl rand -hex 32`) | **Private** — never reuse dev secret |
| `JWT_EXPIRES_IN` | `7d` | `7d` | Adjust shorter for stricter security |
| `CLIENT_URL` | `http://localhost:5173` | `https://<your-frontend-domain>` (comma-separated if needed) | Trailing slashes trimmed cleanly by Express & Socket.io CORS |
| `TMDB_API_KEY` | Your TMDB key/token | Server-side TMDB v3 key or v4 read token | **Private** — stays on Express only |
| `GOOGLE_CLIENT_ID` | Google Web Client ID | Same (or prod-specific) Web Client ID | Public ID; validated on `aud` claim |

### Frontend Variables (`client/` -> Vercel / Netlify Dashboard)

| Variable | Development Value | Production Value | Security Rule |
|---|---|---|---|
| `VITE_API_URL` | `http://localhost:5000` | `https://<your-backend-domain>` | Embedded in browser JS (`api.js` strips trailing `/`) |
| `VITE_GOOGLE_CLIENT_ID` | Google Web Client ID | Matching Google Web Client ID | **Public ID only** — NEVER put Client Secret in `VITE_*` |

### Build & Start Commands

- **Backend (`server/` on Railway or Render Web Service):**
  - Root Directory: `server`
  - Build Command: `npm install`
  - Start Command: `npm start` (`node server.js`, binds `0.0.0.0` via `process.env.HOST || "0.0.0.0"` on `process.env.PORT || 5000`)
  - Health Check Path: `/api/health`
  - Reverse Proxy Setting: Express enables `app.set("trust proxy", 1)` so `X-Forwarded-For` from Railway/Render proxies maps `req.ip` accurately for rate limiting.
  - Note on `railway.json` / `railway.toml`: Legacy Config-as-Code files were retired on December 1, 2026. Setting Root Directory `server` in Railway's service settings picks up `server/package.json` (`engines.node >= 20`, `"start": "node server.js"`) cleanly without legacy config files.
- **Frontend (`client/` on Vercel / Netlify):**
  - Root Directory: `client`
  - Build Command: `npm run build`
  - Output Directory: `dist`

### Step-by-Step Railway Backend Readiness Checklist (Do When Ready to Deploy)

1. Provision a Railway project & create a Node service from GitHub with Root Directory set to `server`.
2. Add production environment variables in Railway Variables: `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET` (new random `32+` byte string), `CLIENT_URL=https://<your-vercel-domain>,http://localhost:5173`, `GOOGLE_CLIENT_ID`, and `TMDB_API_KEY`. Do **not** set a custom `PORT` override if Railway assigns `PORT` dynamically (fallback stays `5000`).
3. Set Railway Healthcheck Path to `/api/health` and verify `status === "ok"` / `database.connected === true` in deployment logs.
4. Set Vercel frontend variables (`VITE_API_URL=https://<your-railway-domain>`, `VITE_GOOGLE_CLIENT_ID`) and redeploy frontend so `CLIENT_URL` and `VITE_API_URL` point to each other without trailing slashes.
5. In Google Cloud Console -> Credentials -> OAuth 2.0 Client ID -> Authorized JavaScript origins, add `https://<your-vercel-domain>` alongside `http://localhost:5173`.

### Authentication Session Security & Storage Trade-Off

- TatkalEngine stores the short-lived application JWT in browser `localStorage` (`tatkal_mern_jwt`) and synchronizes session state plus sign-out events cleanly across tabs via both native `storage` events and `BroadcastChannel("tatkal_auth_sync")`, rather than relying on cross-origin cookies.
- **Why this trade-off fits separate Vercel + Railway origins:** `SameSite=Lax` HttpOnly cookies do not travel automatically from `https://<app>.vercel.app` to `https://<api>.up.railway.app` without `SameSite=None; Secure` + custom domain / CSRF protection, whereas `localStorage` + `Authorization: Bearer` headers persist cleanly across page refreshes and enforce instant cross-tab logout. Never store unvalidated client profile objects as authorization proof; every privileged HTTP request and Socket.io handshake re-verifies the signed Bearer JWT on Express.

---

## 3. Google Authentication Production Readiness

TatkalEngine uses **Google Identity Services (GIS)** in [GoogleSignInButton.jsx](../client/src/components/auth/GoogleSignInButton.jsx) and verifies ID tokens server-side with `google-auth-library` in [googleAuthService.js](../server/services/googleAuthService.js). When promoting to a live frontend URL:

1. **Authorized JavaScript Origins (Google Cloud Console -> APIs & Services -> Credentials -> OAuth 2.0 Client ID):**
   - Keep `http://localhost:5173` for local dev.
   - Add your exact production origin: `https://<your-frontend-domain>` (must match `https`, hostname, and contain **no trailing slash or path**).
   - No **Authorized redirect URI** is needed unless you later migrate from GIS credential callback to an authorization-code redirect flow.
2. **OAuth Consent Screen (`Testing` vs `In Production`):**
   - **Testing Mode:** Allows login **only** for Gmail addresses explicitly listed under **Test Users** (capped at 100 test users; great for personal/recruiter-guided demos without Google review).
   - **Public User Access (`Publish App`):** Lets any external Google user sign in, requires adding your **Authorized Domain** (custom domain you own—Vercel/Render shared domains generally cannot pass domain ownership verification for unverified sensitive scopes), a privacy policy link, and application homepage link.
3. **Google Verification Triggers:**
   - TatkalEngine requests only basic sign-in identity fields (`sub`, `email`, `email_verified`, `name`, `picture` via GIS `idToken`). Avoid adding restricted Workspace/Drive/Gmail scopes so you do not trigger paid third-party CASA security assessments.

---

## 4. MongoDB Atlas Production Readiness

Inspected against [db.js](../server/config/db.js), [server.js](../server/server.js), and all 11 files in `server/models/`:

1. **Database Indexes & Uniqueness:**
   - Core unique/partial/compound constraints verified across models:
     - `User`: unique `email`, partial unique `googleId` (`$type: "string"`).
     - `DropEvent`: unique `slug`, `(category, dropOpenAt)`.
     - `InventoryUnit`: unique `(dropId, unitCode)`, `(dropId, sectionCode, status)`, `(holdExpiresAt)`.
     - `QueueTicket`: partial unique `(dropId, userId)` for active `["WAITING", "ADMITTED"]`, `(dropId, tokenNumber)`, `(status, expiresAt)`.
     - `Booking`: unique `pnr`, partial unique `(userId, idempotencyKey)`, `(dropId, sectionCode, ticketState, waitlistPosition, createdAt)`.
     - `Movie`, `Cinema`, `MovieShow`, `MovieSeat`, `MovieBooking`: unique `externalMovieId` / `slug` / `showCode` / `bookingReference`, unique `(showId, seatCode)`, partial unique `(userId, idempotencyKey)`.
     - `TelemetryLog`: 7-day TTL index on `createdAt`.
   - When deploying to a fresh Atlas database, run `npm run seed` once (or ensure `syncIndexes()` completes on first seed) without dropping or resetting existing customer records.
2. **Connection Pooling & Timeouts (`server/config/db.js`):**
   - `bufferCommands: false` fails fast (`503 DATABASE_UNAVAILABLE`) instead of hanging 10 seconds when DB is offline.
   - `serverSelectionTimeoutMS: 5000`, `connectTimeoutMS: 10000`, and `maxPoolSize: 20` prevent slow hangs and protect Atlas M0 connection limits.
3. **Graceful Server Shutdown (`server/server.js`):**
   - `SIGINT` and `SIGTERM` handlers stop `queueService` and `holdExpiryService` intervals, close `Socket.io`, invoke `server.closeAllConnections?.()`, drain HTTP connections, and call `disconnectDB()`.
4. **Network Access & Security:**
   - **Recommended:** Prefer dedicated static outbound IPs (available on paid egress add-ons) in Atlas Network Access.
   - **Free-Tier PaaS Trade-Off:** Render/Railway free tiers use shared dynamic outbound IPs. Allowing `0.0.0.0/0` in Atlas permits access from any IP on the internet—if used temporarily for a free student deployment, pair it strictly with:
     - A strong, randomly generated Atlas password (`readWrite` access restricted to **only** the `tatkal_engine` database—never `atlasAdmin`), and
     - Immediate key rotation if credentials are ever suspected exposed.
5. **Backups:**
   - Atlas `M0` free shared tiers do **not** include automated Continuous Cloud Backup snapshots. Export periodic logical backups with `mongodump --uri="$MONGODB_URI" --out=./backup` (storing backups outside Git!) or upgrade to `M10+` if continuous snapshots are required.
6. **Never Reset Production Customer Records:**
   - `seedDatabase()` (`server/scripts/seed.js`) is idempotent and skips overwriting `BOOKED` inventory or existing bookings. Never run `dropDatabase()` or manual bulk deletes against live production data.
