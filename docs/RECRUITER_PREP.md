# Recruiter & Interview Preparation Guide (TatkalEngine)

Designed for a third-year engineering student to explain TatkalEngine accurately, clearly, and honestly—without buzzwords or exaggeration.

---

## Part 1: 3–5 Minute Live Recruiter Demonstration Script

> **Pre-Demo Setup Check:** Confirm `http://localhost:5173/` and `http://localhost:5000/api/health` are running, you are signed out (or ready with Demo personas), and clear any leftover lab runs beforehand using **Engineering Lab -> Reset Lab Sandbox**.

### 0:00 – 0:45 | Problem & Project Purpose
> *"Hi, I built **TatkalEngine**, an educational full-stack MERN platform focused on what happens when hundreds of users click the exact same seat at the exact same millisecond—like Indian Railway Tatkal openings or opening-night movie releases.*
> *To make clear up front: all trains, showtimes, and payments are simulated inside my own MongoDB Atlas database—there's no live IRCTC or payment gateway connection.*
> *My goal was to solve four real backend bugs: **double-booking race conditions**, **multi-seat deadlocks**, **double-payment retries**, and **abandoned hold hoarding**—and prove the solutions live inside the app."*

### 0:45 – 1:45 | Railway Storefront & FIFO Queue (`#trains`)
*(Click **Find Trains**, filter/search `Mumbai -> Delhi`, click `12951 Mumbai-Delhi Rajdhani Tatkal`)*
> *"Let's start with the Railway flow. Because Tatkal drops get hammered at launch time, `rushModeActive` puts users into a **FIFO Virtual Waiting Room** first. The backend increments an atomic `queueSequence` counter in MongoDB (`queueService.js`) and emits live queue positions over **Socket.io**.*
> *Once admitted, I select coach `3A` and berth `B1-01`, enter passenger details, and click Hold. That executes an atomic conditional `findOneAndUpdate` locking the berth for 120 seconds, recalculates fare strictly on the backend, and after simulated payment + `Idempotency-Key`, generates a scannable PNR pass (`TE-...`). Clicking Cancel restores inventory atomically and promotes the next waitlisted user in FIFO order."*

### 1:45 – 2:45 | Movie Module + TMDB + Google Auth (`#movies`)
*(Click **Movies**, point out real TMDB posters & **Sign In** modal with Google button + Demo persona)*
> *"Second, I built an isolated Multiplex Movie module backed by **server-side TMDB discovery** with a 15-minute cache and automatic local fallback. Importantly, TMDB only supplies metadata and posters; every showtime has its own `MovieSeat` documents in MongoDB uniquely indexed by `(showId, seatCode)`, so booking seat `F10` at 10 AM never touches `F10` at 1 PM.*
> *For login, users can use **Sign in with Google**—Google Identity Services sends the ID token to Express, which cryptographically verifies the signature, `aud`, `iss`, `exp`, and `email_verified` via `google-auth-library` before issuing our own JWT—or use one-click Demo personas."*

### 2:45 – 4:15 | Engineering Proof Lab — The Technical Centerpiece (`#lab`)
*(Click **Engineering Lab**, run **Naive vs Safe**, **Cinema Seat F10 Race**, and **Bounded HTTP Storm (100 req / 25 sockets)**)*
> *"This Engineering Proof Lab is my favorite part because instead of talking abstractly about concurrency, it executes live tests right here:*
> - *In **Naive vs Safe**, 25 parallel simulated contenders run read-then-write without locking (`25` winners, `24` duplicate bookings), side-by-side against 25 real requests hitting `/api/bookings/hold` (`1` winner, `24` HTTP `409 Conflict`, `0` duplicates).*
> - *Then **Bounded HTTP Concurrency Storm** fires `100` real HTTP requests across `25` sockets against an isolated disposable unit (`isLabDisposable: true`), records every response in `TelemetryLog`, and charts exact server-measured **P50, P95, and P99 latencies** with Recharts.*
> - *Finally, **Safe Sandbox Reset** cleans up only disposable lab records, leaving customer bookings and seeded trains/shows completely untouched."*

### 4:15 – 4:45 | Architecture & Wrap-Up
> *"Under the hood, every route passes through a fast-fail `requireDatabase` check (`503` instead of hanging `10s`), per-user sliding-window rate limiting (`429`), and we have `49` isolated integration tests across `11` sequential suites on `mongodb-memory-server` covering Replica Set transactions, idempotency races, dual Railway+Movie concurrency storms, TMDB URL handling, and Google Auth edge cases."*

---

## Part 2: 20 Technical Interview Questions & Answers

### Concurrency & Database Locking

**1. Why does naive `find()` followed by `save()` fail under concurrent traffic?**
Because of a **Time-of-Check to Time-of-Use (TOCTOU)** race condition. If User A and User B read a seat at `t = 0ms`, both see `status: "AVAILABLE"`. Both proceed to save `"HELD"`, overwriting one another and confirming two bookings for one seat. In TatkalEngine (`inventoryService.js`, `movieBookingService.js`), we avoid read-then-write and perform conditional updates directly inside MongoDB.

**2. How does `findOneAndUpdate` prevent double-booking in MongoDB?**
MongoDB acquires an exclusive document-level write lock when executing `findOneAndUpdate`. Our query filter strictly requires:
`{ _id, status: { $in: ["AVAILABLE", "HELD"] } }` combined with `$or: [{ status: "AVAILABLE" }, { status: "HELD", holdExpiresAt: { $lte: now } }]`.
Once Request A matches and sets `status: "HELD"` plus `$inc: { version: 1 }`, Request B's query filter no longer matches the document and returns `null`, which we map cleanly to `HTTP 409 Conflict`.

**3. How do you prevent deadlocks when a user tries to lock 2 to 6 seats at once?**
If User A selects `[F2, F1]` and User B selects `[F1, F2]`, locking in arbitrary selection order can deadlock if locks wait on each other. Before acquiring holds, both `acquireHold` and `acquireMovieSeatHold` deduplicate and lexicographically sort `unitIds` / `seatIds`. Every request locks documents in the exact same ascending ID order.

**4. What happens if Seat #2 fails when booking 3 seats?**
First, `runWithOptionalTransaction` checks if MongoDB supports multi-document ACID transactions (like MongoDB Atlas replica sets or `MongoMemoryReplSet` in Phase 3 tests). Inside a replica-set transaction, aborting rolls back Seat #1 automatically. On a standalone MongoDB node without transactions, our `catch` block runs explicit compensation cleanup (`releaseMovieSeatsByHoldToken` / updating matching `holdToken`) to release any partially held seats immediately.

**5. Why add an optimistic `version` counter (`$inc: { version: 1 }`) alongside `status`?**
`status` alone can suffer an ABA issue if a seat flips `HELD -> AVAILABLE -> HELD` between steps. Including an incrementing `version` field makes each state transition traceable across holds, confirmations, and cancellations (`MovieSeat` and `InventoryUnit`).

### Holds, Expiry & Fairness

**6. Why didn't you put a MongoDB TTL index on `InventoryUnit.holdExpiresAt` or `MovieSeat.holdExpiresAt`?**
MongoDB TTL indexes **delete the entire document** when the timestamp expires. Deleting a railway berth or cinema seat document would permanently destroy auditorium/coach inventory! Instead, we store a normal ascending index on `holdExpiresAt` and run two safe mechanisms in `holdExpiryService.js`:
1. **Lazy Expiry:** Conditional hold queries treat expired `HELD` documents as reclaimable (`holdExpiresAt <= now`), and checkout rejects expired tokens cleanly.
2. **Periodic Sweeper:** Runs every `HOLD_SWEEP_INTERVAL_MS` (`2000ms`), resets expired `HELD` docs back to `AVAILABLE`, and broadcasts `hold-expired` over Socket.io.

**7. How does the FIFO Virtual Waiting Room guarantee fairness without skipped tokens?**
Each `DropEvent` keeps an atomic integer `queueSequence`. When a user calls `POST /api/queue/:slug/join`, `queueService.js` first checks for an existing `WAITING` or `ADMITTED` ticket (protected by a partial unique index `{ dropId, userId }` so parallel clicks don't give one user two tokens). New joiners increment `queueSequence` via atomic `$inc: { queueSequence: 1 }` to receive deterministic `tokenNumber` ordering (`1, 2, 3...`). Batch admission (`processBatchAdmission`) updates only the lowest `tokenNumber` waiting tickets cleanly.

**8. How does waitlist auto-promotion work when a confirmed train passenger cancels?**
`cancelBooking` releases the booked `InventoryUnit` documents atomically (`status: "AVAILABLE"`), then calls `waitlistService.promoteForReleasedUnits` inside the drop/section. It queries `WL` bookings sorted ascending by `waitlistPosition` (`createdAt` tie-breaker) and stamps a single atomic `promotionLockId` so two concurrent cancellations never promote the same waitlisted passenger twice.

### Checkout, Idempotency & Security

**9. How does Idempotent Checkout prevent duplicate tickets when a user double-clicks Pay?**
The frontend generates one `UUIDv4` `Idempotency-Key` per payment attempt and passes it in the HTTP header to `POST /api/bookings/confirm` or `POST /api/movies/confirm`.
On the backend:
1. We compute a SHA-256 `idempotencyRequestHash` over `{ holdToken, paymentMethod }`.
2. Both `Booking` and `MovieBooking` define a unique partial index on `{ userId: 1, idempotencyKey: 1 }` (`idempotencyKey: { $type: "string" }`).
3. If the same user retries with the same `Idempotency-Key` and identical payload hash, we return the original booking with `HTTP 200` (`idempotentReplay: true`). If the payload hash differs, we reject with `HTTP 409`.

**10. Why scope the idempotency unique index to `(userId, idempotencyKey)` instead of making `idempotencyKey` globally unique?**
In real systems, two independent users could theoretically send the same header string (or a test script reuses a key across different users). Scoping uniqueness by `(userId, idempotencyKey)` prevents User B from colliding with User A's key or reading User A's replay response.

**11. Why calculate prices on the server instead of trusting totals sent from React checkout?**
Clients can tamper with browser requests via DevTools or `curl`. Both `inventoryService` and `movieBookingService` ignore any `clientFakePrice` or client totals, query authoritative `priceInr` and `convenienceFeePerTicketInr` directly from MongoDB documents, and reject real-looking card inputs (`cardNumber`, `cvv`, `cardExpiry`) in `paymentService.js` so sensitive data never reaches our backend.

### Authentication & Google Identity Services

**12. Explain how Google Sign-In works end-to-end in TatkalEngine without exposing secrets.**
1. The frontend only embeds `VITE_GOOGLE_CLIENT_ID` (public ID; no Client Secret exists on the client) and loads Google's GIS script (`accounts.google.com/gsi/client`).
2. After user sign-in, Google calls our frontend callback with a signed JWT `credential` (ID token).
3. React posts that token to `POST /api/auth/google`.
4. `googleAuthService.js` validates the token cryptographically via `google-auth-library` (`OAuth2Client.verifyIdToken`), checking **audience (`GOOGLE_CLIENT_ID`)**, **issuer (`accounts.google.com`)**, **expiry**, and **`email_verified === true`**.
5. Once verified, TatkalEngine finds/creates the MongoDB `User` using immutable `googleId` (`sub`) and issues our own TatkalEngine JWT (`jwt.sign`), so Booking, Queue, and Socket layers treat Google users identically to local users.

**13. What happens if someone signs in with Google using an email that already has a local password account?**
To prevent silent **account takeover** (where an attacker could compromise or register an unlinked email provider account), `authenticateWithGoogle` returns `HTTP 409 ACCOUNT_LINK_REQUIRED` if an existing `LOCAL` account has that email without a linked `googleId`. Instead, the user signs in with their password first and explicitly calls authenticated `POST /api/auth/google/link`.

### External APIs, Reliability & Real-Time Architecture

**14. Why keep `TMDB_API_KEY` on Express instead of calling TMDB directly from React?**
First, putting `TMDB_API_KEY` in Vite (`VITE_*`) exposes our private API key in public browser JS bundles. Second, proxying through `movieCatalogService.js` lets us unify TMDB responses with our local `Movie` database IDs/slugs, strip duplicate releases across `/discover/movie` India endpoints, cache responses for 15 minutes (`tmdbPageSyncCache`, `listMoviesCache`), retry transient `429`/socket errors, and fall back smoothly to `LOCAL_FALLBACK` without breaking the UI.

**15. Why set `mongoose.set("bufferCommands", false)` in `server/config/db.js`?**
By default, Mongoose buffers database queries for `10,000ms` if MongoDB isn't connected yet, making API endpoints appear frozen. Disabling buffering (`bufferCommands: false`) combined with our `requireDatabase` middleware causes disconnected routes to return `503 DATABASE_UNAVAILABLE` in milliseconds while `/api/health` remains `200 { ready: false, status: "degraded" }`.

**16. How do you secure Socket.io rooms so private queue data isn't leaked publicly?**
Every Socket.io connection requires a valid TatkalEngine JWT inside `socket.handshake.auth.token` (checked in `io.use(...)` middleware inside `socketServer.js`). Personal queue events go only to user-scoped rooms (`drop:<id>:user:<userId>`), while shared drop rooms (`drop:<id>`) and show rooms (`show:<id>`) receive only sanitized seat/inventory status transitions without user names, emails, or PII.

**17. How does your sliding-window rate limiter work, and what is its limitation?**
`rateLimiter.js` records per-user request timestamps in a `Map` for write-heavy endpoints (`BOOKING_RATE_LIMIT_MAX=25` within `BOOKING_RATE_LIMIT_WINDOW_MS=10000`) and evicts timestamps older than the window, returning `HTTP 429` + `Retry-After` when exceeded. Limitation: it lives in single-process Node memory, so running multiple horizontal Express instances would require a shared Redis store.

**18. Why does the Engineering Lab call `127.0.0.1:<localPort>` inside Express instead of simulating concurrency with `setTimeout`?**
Frontend `setTimeout` animations don't test real Express routing, Mongoose serialization, JWT verification, or MongoDB lock contention. `concurrencyRunner.js` spawns real bounded async HTTP requests against the actual running Express server (`/api/bookings/hold`) on disposable `isLabDisposable: true` units, measuring real HTTP round-trip percentiles (`P50`, `P95`, `P99`).

**19. Why did you configure `node --test --test-concurrency=1` and isolated `mongodb-memory-server` instances for tests?**
Running all 7 integration suites against a shared remote database would pollute real data and fail unpredictably across parallel runs. Each suite boots an isolated in-memory MongoDB (`MongoMemoryServer` / `MongoMemoryReplSet`) with clean teardown hooks. Running test files sequentially (`--test-concurrency=1`) avoids spawning 7 simultaneous `mongod.exe` processes on local developer machines, preventing Windows V8 memory/disk exhaustion.

**20. If you had to scale TatkalEngine to 100,000 concurrent users tomorrow, what would you upgrade next?**
1. Move `rateLimiter.js`, Socket.io room state (`@socket.io/redis-adapter`), and waiting-room admission counters into **Redis** so multiple stateless Express containers can scale horizontally behind a load balancer.
2. Separate `holdExpiryService` and `queueService` workers into a dedicated background worker service instead of intervals inside the web process.
3. Add edge CDN caching for catalog queries and pre-warm TMDB catalog refreshes outside request paths.
