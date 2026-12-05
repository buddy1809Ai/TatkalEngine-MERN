# TatkalEngine (MERN)

**High-Rush Flash Booking, Queue Fairness & Concurrency Control Platform** built with **MongoDB Atlas, Express.js, React 18, Node.js, Mongoose, Tailwind CSS, Socket.io, Google Identity Services, and TMDB**.

> **Educational Simulation Notice:** All trains, routes, berths, multiplex showtimes, cinema seats, PNR passes, ticket bookings, and payment confirmations (`UPI`, `CARD`, `NET_BANKING` labeled `SIMULATED_DEMO`) operate strictly inside TatkalEngine's own MongoDB database. TatkalEngine does **not** connect to IRCTC, real cinema box-office portals, or real payment gateways.

---

## Table of Contents

1. [Problem Statement](#1-problem-statement)
2. [Solution Overview](#2-solution-overview)
3. [Key Features](#3-key-features)
4. [Technology Stack](#4-technology-stack)
5. [Architecture & Workflow Diagrams](#5-architecture--workflow-diagrams)
6. [Database Schema Diagram](#6-database-schema-diagram)
7. [API Documentation](#7-api-documentation)
8. [Booking & Concurrency Deep Dive](#8-booking--concurrency-deep-dive)
9. [TMDB Integration & Attribution](#9-tmdb-integration--attribution)
10. [Installation & Environment Setup](#10-installation--environment-setup)
11. [Running Locally & Automated Testing](#11-running-locally--automated-testing)
12. [Deployment & Recruiter Guides](#12-deployment--recruiter-guides)
13. [Known Limitations](#13-known-limitations)

---

## 1. Problem Statement

High-demand ticketing platforms—such as Indian Railway Tatkal openings and opening-day cinema drops—fail under naive web implementations due to four classic concurrency bugs:

1. **TOCTOU Double Booking:** Two users read `status === "AVAILABLE"` at the same millisecond and both overwrite the same berth or seat.
2. **Deadlocks on Multi-Seat Holds:** Locking seats in inconsistent user selection order causes circular lock contention.
3. **Duplicate Charges on Network Retries:** Clicking **Pay** twice or retrying after a timeout creates multiple confirmed tickets for one order.
4. **Hold Hoarding & Stale State:** Abandoned checkouts keep seats locked indefinitely unless expiry reclamation is enforced safely.

---

## 2. Solution Overview

TatkalEngine demonstrates and stress-tests practical backend concurrency patterns inside a realistic two-domain reservation platform:

- **MongoDB Document-Level Atomicity:** Conditional `findOneAndUpdate` filters guarantee at most one contender can win a berth or seat lock, returning deterministic `HTTP 409 Conflict` responses to losers.
- **Per-Show & Per-Drop Isolation:** Railway units are isolated by `(dropId, unitCode)` and cinema seats by `(showId, seatCode)`.
- **FIFO Waiting Room + Timed Holds:** High-rush drops gate access using atomic queue sequence counters (`queueSequence`), `300s` admission windows, and `120s` seat holds.
- **User-Scoped Idempotent Checkout:** Payment confirmation hashes `{ holdToken, paymentMethod }` and enforces uniqueness on `(userId, idempotencyKey)`.
- **Live Engineering Proof Lab:** Built-in interactive benchmark suite proving unsynchronized TOCTOU failures side-by-side against TatkalEngine's live Express endpoints using real Node.js HTTP worker pools.

---

## 3. Key Features

### Railway Storefront (`#trains`)
- Search corridor trains using an illustrative 20-station Indian Railway autocomplete (station code, name, or city), swap/clear controls, identical-station validation, coach tier filters (`1A`, `2A`, `3A`, `SL`), and availability filters (`EXPRESS_TATKAL`).
- FIFO Virtual Waiting Room with real-time Socket.io position broadcasts (`queue-position`, `queue-admitted`, `queue-batch-admitted`).
- Interactive coach/berth selector (`1–4` units per booking), server-authoritative pricing, simulated payment checkout, printable PNR/QR Digital Pass (`TE-...`), and FIFO Waitlist promotion when confirmed bookings cancel.

### Movie Discovery & Multiplex Ticketing (`#movies`)
- Live India-prioritized catalog via server-side TMDB proxy (`Now Showing`, `Popular`, `Upcoming`, `Top Rated`, `Trending`, `Search`, language/genre filters, and pagination) with resilient `LOCAL_FALLBACK` across 18 seeded titles.
- City, multiplex cinema, date, and showtime selector (`PVR`, `INOX`, `Cinepolis`) with isolated auditorium seat maps (`PREMIUM` / `STANDARD` rows `A–G`), `1–6` sorted multi-seat locking, QR digital movie pass (`TE-MV-...`), and atomic seat restoration on cancellation.

### Authentication & Identity Safety
- **Sign in with Google** (Google Identity Services frontend button + backend cryptographic ID token verification via `google-auth-library`).
- **Email / Password** registration and login with `bcryptjs` hashing (`cost 10`) and uniform invalid-credential messaging.
- **One-Click Demo Personas** (`Aman` and `Priya`) plus explicit authenticated account linking (`POST /api/auth/google/link`) that blocks silent password-account takeover.

### Engineering Proof Lab (`#lab`)
- **System Health Monitor:** Live `/api/health` readiness across Express API, MongoDB Atlas, Socket.io, and TMDB provider status.
- **Naive TOCTOU vs Safe Atomic Demo:** Reproduces parallel double-wins vs single-winner atomic locking.
- **Cinema Seat `F10` Concurrency Race:** Fires concurrent patrons at one multiplex seat inside an isolated lab show.
- **Bounded HTTP Concurrency Storm + Recharts Analytics:** Runs `10–300` real HTTP hold requests from bounded socket pools and charts `P50`, `P95`, `P99`, `min`, `max`, throughput, and `HTTP 429` rate-limiter demos.
- **Safe Sandbox Reset:** Removes only disposable `isLabDisposable` / `isLabTelemetry` records, never touching customer bookings or seeded inventory.

---

## 4. Technology Stack

| Layer | Technology | Role in TatkalEngine |
|---|---|---|
| **Frontend** | React 18, Vite 5, Tailwind CSS 3 | Responsive SPA (`1440px` to `360px`) with hash state preservation |
| **Charts & Assets** | Recharts, Lucide React, `qrcode` | Latency distribution charts, crisp UI icons, client QR passes |
| **Real-Time Client** | `socket.io-client` | Authenticated live seat/queue room updates |
| **Backend** | Node.js, Express 4 | REST API, sliding-window rate limiter, fail-fast DB readiness guard |
| **Database & ODM** | MongoDB Atlas, Mongoose 8 | Atomic conditional updates, partial unique indexes, optional ReplSet TX |
| **Auth** | `jsonwebtoken`, `bcryptjs`, `google-auth-library` | Stateless JWT sessions, password hashing, Google ID token verification |
| **External Media API** | TMDB REST v3 / v4 (server-side only) | Movie metadata, search, trailers, cast & `w500`/`w1280` images |
| **Automated Testing** | Node Test Runner (`node --test`), `mongodb-memory-server` | `49` isolated integration tests across `11` sequential suites |

---

## 5. Architecture & Workflow Diagrams

### Diagram 1: Overall System Architecture

```mermaid
flowchart LR
    Client["React 18 + Vite Frontend (client/)"]
    Express["Express API Server (server/app.js)"]
    Mongo["MongoDB Atlas (tatkal_engine)"]
    Socket["Socket.io Server (JWT Room Broadcasts)"]
    Google["Google Identity Services (ID Token Verification)"]
    TMDB["TMDB API v3/v4 (Server-Side Catalog + 15m Cache)"]

    Client -->|"HTTPS REST + JWT (VITE_API_URL)"| Express
    Client <-->|"WebSocket / Polling (socket.io-client)"| Socket
    Express -->|"Mongoose (maxPoolSize 20, bufferCommands false)"| Mongo
    Express --- Socket
    Client -.->|"Sign in with Google Credential"| Google
    Express -->|"Verify aud, iss, exp, sub (google-auth-library)"| Google
    Express -->|"Server Key Lookup + Local Fallback"| TMDB
```

```text
React/Vite
    |
    +--- HTTP REST + JWT ---> Express API ---> MongoDB Atlas
    |                              |
    +--- WebSocket (JWT) ------> Socket.io
                                   |
                                   +--- google-auth-library (ID Token Verify)
                                   +--- TMDB API Proxy + Local Fallback Cache
```

### Diagram 2: Railway Tatkal Booking Flow

```mermaid
flowchart TD
    R1["Browse & Filter Drops (#trains)"] --> R2["Open Train Details (/api/drops/:slug)"]
    R2 --> R3{"rushModeActive?"}
    R3 -->|"Yes"| R4["Join FIFO Queue (POST /api/queue/:slug/join)"]
    R4 --> R5["Wait for Batch Admission (Socket.io / Polling)"]
    R3 -->|"No / ADMITTED"| R6["Select Coach & Berths (1-4 Units)"]
    R5 --> R6
    R6 --> R7["Lock Atomic 120s Hold (POST /api/bookings/hold)"]
    R7 -->|"If Sold Out"| R11["Join Section Waitlist (POST /api/bookings/waitlist)"]
    R7 --> R8["Enter Passenger Details & Simulated Payment"]
    R8 --> R9["Idempotent Confirm (POST /api/bookings/confirm)"]
    R9 --> R10["Digital PNR Pass (TE-...) -> Optional Cancel Releases & Promotes Waitlist"]
```

### Diagram 3: Movie Ticket Booking Flow

```mermaid
flowchart TD
    M1["Discover Movies (#movies, TMDB / Fallback)"] --> M2["Movie Details & Trailers (/api/movies/:slug)"]
    M2 --> M3["Pick City, Cinema, Date & Showtime"]
    M3 --> M4["Load Per-Show Auditorium Map (/api/movies/shows/:showId/seats)"]
    M4 --> M5["Select 1-6 Available Seats (Sorted IDs)"]
    M5 --> M6["Acquire Atomic Seat Hold (POST /api/movies/shows/:showId/hold)"]
    M6 --> M7["Checkout Summary + Simulated Payment (UPI / Card / NetBanking)"]
    M7 --> M8["Idempotent Confirm (POST /api/movies/confirm)"]
    M8 --> M9["QR Movie Pass (TE-MV-...) & My Movie Bookings -> Cancel Restores Seats"]
```

### Diagram 4: Atomic Inventory & Concurrency Protection

```mermaid
sequenceDiagram
    participant U1 as User A Request
    participant U2 as User B Request
    participant Svc as Hold Service (Sorted IDs)
    participant DB as MongoDB Document Lock

    par Simultaneous Hold Attempt for Same Seat
        U1->>Svc: POST /hold (seatId, Idempotency/JWT)
        U2->>Svc: POST /hold (seatId, Idempotency/JWT)
    end
    Svc->>DB: findOneAndUpdate({ _id, status AVAILABLE or expired HELD }, $set HELD, $inc version)
    DB-->>Svc: User A wins updated doc
    DB-->>Svc: User B query filter matches null
    Svc-->>U1: 201 Created (holdToken, 120s expiry)
    Svc-->>U2: 409 Conflict (Seat/Unit unavailable)
```

---

## 6. Database Schema Diagram

All 11 Mongoose collections are stored inside `tatkal_engine` with explicit unique, compound, partial, and TTL indexes:

```mermaid
erDiagram
    USER ||--o{ QUEUE_TICKET : joins
    USER ||--o{ BOOKING : places
    USER ||--o{ MOVIE_BOOKING : books
    DROP_EVENT ||--o{ INVENTORY_UNIT : contains
    DROP_EVENT ||--o{ QUEUE_TICKET : sequences
    DROP_EVENT ||--o{ BOOKING : confirms
    DROP_EVENT ||--o{ TELEMETRY_LOG : logs
    MOVIE ||--o{ MOVIE_SHOW : schedules
    CINEMA ||--o{ MOVIE_SHOW : hosts
    MOVIE_SHOW ||--o{ MOVIE_SEAT : allocates
    MOVIE_SHOW ||--o{ MOVIE_BOOKING : fulfills

    USER {
        ObjectId _id PK
        string email UK
        string authProvider
        string googleId "Partial UK"
        boolean isDemoPersona
        boolean isLabPersona
    }
    DROP_EVENT {
        ObjectId _id PK
        string slug UK
        string category
        boolean rushModeActive
        number waitingRoomBatchSize
        number queueSequence
        number waitlistSequence
    }
    INVENTORY_UNIT {
        ObjectId _id PK
        ObjectId dropId FK
        string unitCode "UK with dropId"
        string sectionCode
        number priceInr
        string status "AVAILABLE|HELD|BOOKED"
        string holdToken
        date holdExpiresAt
        number version
    }
    QUEUE_TICKET {
        ObjectId _id PK
        ObjectId dropId FK
        ObjectId userId FK
        number tokenNumber
        string status "WAITING|ADMITTED|EXPIRED"
        date expiresAt
    }
    BOOKING {
        ObjectId _id PK
        string pnr UK
        ObjectId dropId FK
        ObjectId userId FK
        string ticketState "CNF|RAC|WL|CANCELLED"
        number waitlistPosition
        string paymentStatus
        string idempotencyKey "Partial UK per userId"
    }
    MOVIE {
        ObjectId _id PK
        string externalMovieId UK
        string slug UK
        string source "TMDB|LOCAL_FALLBACK"
        string title
        string posterUrl
    }
    CINEMA {
        ObjectId _id PK
        string slug UK
        string name
        string city
    }
    MOVIE_SHOW {
        ObjectId _id PK
        string showCode UK
        ObjectId movieId FK
        ObjectId cinemaId FK
        string dateIso
        string showtime
    }
    MOVIE_SEAT {
        ObjectId _id PK
        ObjectId showId FK
        string seatCode "UK with showId"
        string category "PREMIUM|STANDARD"
        number priceInr
        string status "AVAILABLE|HELD|BOOKED"
        string holdToken
        date holdExpiresAt
        number version
    }
    MOVIE_BOOKING {
        ObjectId _id PK
        string bookingReference UK
        ObjectId userId FK
        ObjectId movieId FK
        ObjectId showId FK
        string bookingStatus "CONFIRMED|CANCELLED"
        string idempotencyKey "Partial UK per userId"
    }
    TELEMETRY_LOG {
        ObjectId _id PK
        string action
        number statusCode
        number latencyMs
        boolean isLabTelemetry
        date createdAt "7d TTL Index"
    }
```

---

## 7. API Documentation

Base URL: `/api` (Development: `http://localhost:5000/api`). Protected routes expect `Authorization: Bearer <token>`. When MongoDB is disconnected, all `/api/*` data routes (except `/api/health`) fail fast with `503 DATABASE_UNAVAILABLE`.

### Health Check

| Method | URL | Auth | Purpose & Responses |
|---|---|---|---|
| `GET` | `/api/health` | Public | Returns non-sensitive readiness for Express API, MongoDB connection, Socket.io client count, and TMDB provider status (`status: "ok"` / `"degraded"`, `ready: boolean`). Never exposes secrets or URIs. |

### Authentication (`/api/auth`)

| Method | URL | Auth | Purpose | Request Body | Response / Error Codes |
|---|---|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Create `LOCAL` user account | `name`, `email`, `password` (min 8 chars) | `201 { token, user }`; `400` validation error; `409 EMAIL_ALREADY_EXISTS` |
| `POST` | `/api/auth/login` | Public | Email/password sign-in | `email`, `password` | `200 { token, user }`; `401` uniform invalid-credentials message |
| `POST` | `/api/auth/demo` | Public | Instant demo persona session | `persona` (`"Aman"` or `"Priya"`) | `200 { token, user }`; `400` invalid persona |
| `GET` | `/api/auth/google/config` | Public | Public GIS setup status | Query params: none | `200 { configured, enabled, clientId }` (Client ID only, never secret) |
| `POST` | `/api/auth/google` | Public | Verify Google ID token & issue app JWT | `idToken` (or `credential`) | `201` (new) / `200` (returning) `{ isNewUser, token, user }`; `401` invalid/expired/issuer/audience; `403 GOOGLE_EMAIL_UNVERIFIED`; `409 ACCOUNT_LINK_REQUIRED`; `503 GOOGLE_AUTH_NOT_CONFIGURED` |
| `POST` | `/api/auth/google/link` | JWT Required | Link Google account to signed-in `LOCAL` user | `idToken` (or `credential`) | `200 { user }`; `401`, `409` if email/sub mismatch or already linked |
| `GET` | `/api/auth/me` | JWT Required | Fetch sanitized profile for current JWT | None | `200 { user }`; `401` missing/expired token |

### Railway Catalog & Waiting Room (`/api/drops`, `/api/queue`)

| Method | URL | Auth | Purpose | Request Query / Body | Response / Error Codes |
|---|---|---|---|---|---|
| `GET` | `/api/drops` | Public | List seeded Indian Railway corridor trains with batched `sectionSummary` | Query: `category`, `search` | `200 { count, drops }` (`queueSequence` stripped) |
| `GET` | `/api/drops/stations` | Public | Search illustrative 20-station Indian Railway directory | Query: `q` | `200 { count, stations }` |
| `GET` | `/api/drops/:slug` | Optional JWT | Drop summary, sections & current user's queue state | Param: `slug` | `200 { drop }`; `404` unknown drop |
| `GET` | `/api/drops/:slug/units` | Public | Paginated sanitized unit/berth inventory | Query: `section`, `page`, `limit` | `200 { units, pagination, summary }`; `404` unknown drop |
| `POST` | `/api/queue/:slug/join` | JWT Required | Issue atomic FIFO queue ticket (`WAITING` or instant `ADMITTED`) | Param: `slug` | `201` (new) / `200` (existing) `{ created, status, tokenNumber, position, ... }`; `404` |
| `GET` | `/api/queue/:slug/status` | JWT Required | Poll FIFO queue position or admission expiry | Param: `slug` | `200 { status, tokenNumber, position, ... }`; `404` not in queue; `410` expired window |
| `DELETE` | `/api/queue/:slug/leave` | JWT Required | Leave waiting room cleanly | Param: `slug` | `200 { left, ... }` |

### Railway / Drop Bookings (`/api/bookings`)

Write endpoints (`hold`, `confirm`, `waitlist`, `cancel`) are protected by the per-user sliding-window rate limiter (`429 RATE_LIMIT_EXCEEDED`).

| Method | URL | Auth | Purpose | Request Headers / Body | Response / Error Codes |
|---|---|---|---|---|---|
| `POST` | `/api/bookings/hold` | JWT Required | Lock `1–4` units atomically for `HOLD_DURATION_SECONDS` | `dropSlug`, `unitIds[]`, `passengers[]` | `201 { holdToken, holdExpiresAt, totalAmountInr, remainingSeconds }`; `400` validation; `409` unit conflict |
| `POST` | `/api/bookings/confirm` | JWT Required | Idempotent simulated payment & `CNF` PNR confirmation | Header `Idempotency-Key`; Body `holdToken`, `paymentMethod` (`UPI`/`CARD`/`NET_BANKING`) | `201` (new) / `200` (`idempotentReplay: true`) `{ booking, pnr }`; `400` credential/method guard; `402` payment failed; `409` expired hold or idempotency mismatch |
| `POST` | `/api/bookings/waitlist` | JWT Required | Join FIFO section waitlist when units sell out | `dropSlug`, `sectionCode`, `passengers[]` | `201 { booking, pnr, waitlistPosition }`; `409` if open units exist |
| `GET` | `/api/bookings/my` | JWT Required | List authenticated user's train/drop bookings | None | `200 { count, bookings }` |
| `GET` | `/api/bookings/pnr/:pnr` | Optional JWT | Lookup PNR (redacts PII for non-owners) | Param: `pnr` | `200 { isOwner, booking }`; `404` unknown PNR |
| `POST` | `/api/bookings/:bookingId/cancel` | JWT Required | Atomic single cancel, release units, refund & promote waitlist | Param: `bookingId` | `200 { booking, releasedUnitCodes, promotedCount }`; `403` non-owner; `409` already cancelled |

### Movie Catalog & Ticketing (`/api/movies`)

Booking write endpoints (`hold`, `confirm`, `cancel`) use the sliding-window rate limiter.

| Method | URL | Auth | Purpose | Request Query / Headers / Body | Response / Error Codes |
|---|---|---|---|---|---|
| `GET` | `/api/movies` | Public | Dynamic movie listing (`TMDB` or `LOCAL_FALLBACK`) | Query: `category`, `language`, `genre`, `city`, `search`, `page`, `limit` | `200 { movies, page, totalPages, totalResults, catalogSource, tmdbConfigured, attribution }` |
| `GET` | `/api/movies/cinemas` | Public | Seeded multiplex cinemas filtered by city | Query: `city` | `200 { count, cinemas }` |
| `GET` | `/api/movies/:slug` | Public | Movie metadata, cast, trailers & city/date showtimes | Query: `city`, `dateIso` | `200 { movie, cinemas, dates }`; `404` unknown movie |
| `GET` | `/api/movies/:slug/images` | Public | TMDB poster/backdrop URLs for a movie | Param: `slug` | `200 { posterUrl, backdropUrl, ... }` |
| `GET` | `/api/movies/shows/:showId/seats` | Optional JWT | Per-show auditorium seat map (`rowLabel`, `colNumber`, `status`) | Param: `showId` | `200 { movie, cinema, show, seats }`; `404` unknown show |
| `POST` | `/api/movies/shows/:showId/hold` | JWT Required | Lock `1–6` sorted seats atomically (`120s`) | `seatIds[]` | `201 { holdToken, seats, movie, cinema, show, totalAmountInr }`; `409` seat held/booked |
| `GET` | `/api/movies/holds/:holdToken` | JWT Required | Hydrate live hold summary on checkout refresh | Param: `holdToken` | `200 { holdToken, movie, cinema, show, seats, pricing }`; `404`/`409` expired |
| `POST` | `/api/movies/confirm` | JWT Required | Idempotent checkout (`UPI`/`CARD`/`NET_BANKING`) & `TE-MV-` pass | Header `Idempotency-Key`; Body `holdToken`, `paymentMethod` | `201` / `200` (`idempotentReplay`) `{ bookingReference, booking }`; `400`/`402`/`409` |
| `GET` | `/api/movies/bookings/my` | JWT Required | List authenticated user's movie tickets | None | `200 { count, bookings }` |
| `GET` | `/api/movies/bookings/ref/:ref` | JWT Required | Owner-only movie digital pass lookup | Param: `ref` (`TE-MV-...`) | `200 { booking }`; `403` non-owner; `404` not found |
| `POST` | `/api/movies/bookings/:bookingId/cancel` | JWT Required | Cancel confirmed ticket, mark `REFUNDED`, restore show seats | Param: `bookingId` | `200 { booking, releasedSeatCodes, alreadyCancelled }`; `403` non-owner |

### Engineering Proof Lab (`/api/lab`, JWT Required)

| Method | URL | Auth | Purpose | Request Query / Body | Response / Error Codes |
|---|---|---|---|---|---|
| `POST` | `/api/lab/disposable-unit` | JWT Required | Provision isolated lab-only `InventoryUnit` (`isLabDisposable: true`) | `dropSlug` | `201 { labRunId, unitId, unitCode, dropSlug }` |
| `POST` | `/api/lab/naive-vs-safe` | JWT Required | Compare unsynchronized read-then-write vs atomic `POST /api/bookings/hold` | `dropSlug`, `requestCount` | `200 { naiveSimulatedWinners, safeSuccessfulHolds, safeConflicts, safeMetrics }` |
| `POST` | `/api/lab/storm` | JWT Required | Bounded Node HTTP worker pool (`10–300` requests) against Railway berth(s) | `dropSlug`, `unitId`/`unitIds[]`, `requestCount`, `concurrency`, `singleIdentity` | `200 { metrics: { p50Ms, p95Ms, p99Ms, successCount, conflictCount, rateLimitedCount, errorCount, duplicateBookingCount }, labRunId }` |
| `POST` | `/api/lab/movie-storm` | JWT Required | Bounded Node HTTP worker pool (`10–300` requests) against disposable multiplex `MovieSeat`s | `showId`, `seatCount`, `requestCount`, `concurrency`, `singleIdentity` | `200 { metrics: { p50Ms, p95Ms, p99Ms, successCount, conflictCount, rateLimitedCount, errorCount, duplicateBookingCount }, labRunId }` |
| `POST` | `/api/lab/movie-concurrency-demo` | JWT Required | Concurrent race on cinema Seat `F10` in isolated lab auditorium | `contenderCount` | `200 { naiveSimulatedWinners, safeSuccessfulHolds, safeConflicts, safeDuplicateCount }` |
| `GET` | `/api/lab/telemetry` | JWT Required | Query persisted sanitized telemetry entries | Query: `limit`, `dropSlug`, `action`, `sinceMinutes`, `onlyLab` | `200 { summary, logs }` |
| `POST` | `/api/lab/reset` | JWT Required | Safely delete disposable lab units/seats & lab telemetry only | `confirm: true`, `labRunId` or `resetScope: "ALL_DISPOSABLE"` | `200 { deletedUnits, deletedTelemetryLogs }` |

---

## 8. Booking & Concurrency Deep Dive

- **MongoDB Atomic Inventory Updates ([inventoryService.js](server/services/inventoryService.js), [movieBookingService.js](server/services/movieBookingService.js)):** Seats/units are locked via conditional `findOneAndUpdate({ _id, status: { $in: ... } })` requiring either `status: "AVAILABLE"` or an expired hold (`status: "HELD", holdExpiresAt: { $lte: now }`), incrementing `version` atomically. Multi-seat requests sort IDs lexicographically first and run inside MongoDB multi-document ACID transactions (`runWithOptionalTransaction`) when connected to a replica set (such as MongoDB Atlas) or deterministic compensation cleanup on standalone instances.
- **FIFO Waiting Room ([queueService.js](server/services/queueService.js)):** Rush-enabled drops increment `DropEvent.queueSequence` atomically via `$inc`, deduplicate active queue tickets per `(dropId, userId)` partial unique index, promote batches on a periodic interval + admission trigger, and emit room-scoped Socket.io events.
- **Temporary Seat Holds & Sweeper ([holdExpiryService.js](server/services/holdExpiryService.js)):** Holds expire in `HOLD_DURATION_SECONDS` (`120s` default) without deleting documents (no TTL deletion on `InventoryUnit`/`MovieSeat`). Both lazy expiry checks during reads/checkouts and a periodic `HOLD_SWEEP_INTERVAL_MS` (`2000ms`) sweeper reclaim stale holds and broadcast `hold-expired` events.
- **Idempotent Checkout ([bookingService.js](server/services/bookingService.js), [movieBookingService.js](server/services/movieBookingService.js)):** Clients send a `UUIDv4` `Idempotency-Key` header. The backend hashes `{ holdToken, paymentMethod }` using SHA-256 and enforces `(userId, idempotencyKey)` uniqueness via a partial unique index—replays with identical parameters return the original PNR/reference (`HTTP 200`), while mismatched payloads return `HTTP 409`.
- **Simulated Payments ([paymentService.js](server/services/paymentService.js)):** Supports `UPI`, `CARD`, and `NET_BANKING` labeled `SIMULATED_DEMO`. Rejects any real-looking card fields (`cardNumber`, `cvv`, etc.) with `400`, ignores client price tampering, computes all fares/fees strictly on the server, and deterministically supports failure testing.
- **Google Authentication ([googleAuthService.js](server/services/googleAuthService.js)):** Backend verifies every Google credential token using `OAuth2Client.verifyIdToken`, checking cryptographic signature, `aud === GOOGLE_CLIENT_ID`, Google `iss` (`accounts.google.com` / `https://accounts.google.com`), `exp`, `email_verified === true`, and `sub` before issuing TatkalEngine's own JWT.

---

## 9. TMDB Integration & Attribution

- Configured optionally via `TMDB_API_KEY` (supports TMDB v3 API key or v4 Bearer Read Token strictly on the Express backend; never exposed to browser JavaScript).
- Resolves official TMDB image base URLs (`/configuration`), deduplicates releases across Indian discovery endpoints (`/discover/movie` India languages + `/movie/now_playing`, `popular`, `upcoming`, `top_rated`, `trending`), handles `HTTP 429` backoffs + transient socket retries, caches responses for 15 minutes, and falls back seamlessly to the local catalog when offline or unconfigured.
- **Required Attribution:** *"This product uses the TMDB API but is not endorsed or certified by TMDB."*

---

## 10. Installation & Environment Setup

### Prerequisites
- **Node.js 20+** (verified with Node v22+)
- **MongoDB Atlas** cluster (M0+ replica set) or local MongoDB Server

### Environment Variables
Template files are included for both monorepo development and split cloud hosting:
- Root reference: [`.env.example`](.env.example)
- Backend host template: [`server/.env.example`](server/.env.example)
- Frontend host template: [`client/.env.example`](client/.env.example)

| Variable | Side | Required | Purpose |
|---|---|---|---|
| `MONGODB_URI` | Backend | Yes | Real `mongodb+srv://...` or `mongodb://...` URI (placeholder `<...>` values fail fast cleanly) |
| `JWT_SECRET` | Backend | Yes | Cryptographically random secret (`32+` characters) for TatkalEngine JWTs |
| `CLIENT_URL` | Backend | Yes | Comma-separated allowed CORS origins (`http://localhost:5173` in dev; `https://<frontend>` in prod) |
| `PORT` | Backend | No | HTTP + Socket.io port (`5000` default) |
| `TMDB_API_KEY` | Backend | No | TMDB v3 API key or v4 token for live posters & discovery |
| `GOOGLE_CLIENT_ID` | Backend | No | Public Google Web OAuth Client ID for backend ID token validation |
| `MONGO_MAX_POOL_SIZE` | Backend | No | Mongoose connection pool cap (`20` default) |
| `VITE_API_URL` | Frontend | Yes | Express + Socket.io base URL (`http://localhost:5000` in dev; `https://<backend>` in prod) |
| `VITE_GOOGLE_CLIENT_ID` | Frontend | No | Public Google Web OAuth Client ID matching backend `GOOGLE_CLIENT_ID` |

> Never put `MONGODB_URI`, `JWT_SECRET`, `TMDB_API_KEY`, or any OAuth Client Secret into `VITE_*` variables—Vite embeds all `VITE_*` values directly into public client JavaScript bundles.

---

## 11. Running Locally & Automated Testing

```bash
# 1. Install root, server, and client dependencies
npm install && npm --prefix server install && npm --prefix client install

# 2. Configure local environment files from .env.example / server/.env.example / client/.env.local
# (Never commit .env files to Git)

# 3. Seed demo users (Aman & Priya), 6 Indian Railway trains, 6 multiplexes & fallback movies/shows
npm run seed

# 4. Run full backend test suite sequentially (isolated mongodb-memory-server; 49/49 tests across 11 suites)
npm test

# 5. Start Express (:5000) + Vite (:5173) concurrently for local development
npm run dev

# 6. Build production frontend bundle into client/dist/
npm run build
```

Optional load verification against a provisioned disposable lab unit:
- Node HTTP runner: `npm run loadtest` (`server/scripts/loadtest.js`)
- k6 script: `loadtest/k6-tatkal.js`

---

## 12. Deployment & Recruiter Guides

- **Production Deployment, Google OAuth & MongoDB Atlas Checklist:** See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)
- **3–5 Minute Demo Script & 20 Interview Q&As:** See [`docs/RECRUITER_PREP.md`](docs/RECRUITER_PREP.md)
- **Portfolio Screenshot Checklist:** See [`docs/SCREENSHOT_CHECKLIST.md`](docs/SCREENSHOT_CHECKLIST.md)

---

## 13. Known Limitations

1. **Simulated Ticketing & Payments:** Train drops, berth quotas, multiplex showtimes, and payments are database simulations for educational/portfolio demonstration rather than live IRCTC/cinema/PSP integrations.
2. **In-Memory Sliding-Window Rate Limiter:** `rateLimiter.js` tracks per-user request timestamps in Node memory (`BOOKING_RATE_LIMIT_MAX=25` / `10s`), which assumes a single backend instance (horizontal scaling would swap this store for Redis).
3. **In-Process Queue & Expiry Sweepers:** Queue admission intervals and expired-hold sweeps run inside the Express Node process (`server.js`). On free hosting tiers that hibernate idle services, cold starts pause background sweeps until traffic wakes the process.
4. **Google OAuth Testing Mode:** Before publishing in Google Cloud Console, Google Sign-In restricts logins to explicitly listed **Test Users** inside your OAuth consent screen.
5. **Single-Region Multiplex Seed Data:** Showtimes and cinemas (`6` multiplex venues) are seeded primarily for demonstration cities (`Nagpur` and city-filtered views).
