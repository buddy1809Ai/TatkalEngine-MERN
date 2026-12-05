# TatkalEngine (MERN)

A train and movie ticket booking app that prevents double booking, built with MERN.

> **Simulation Only:** All trains, routes, berths, multiplex showtimes, cinema seats, PNR passes, ticket bookings, and payment confirmations (`UPI`, `CARD`, `NET_BANKING` labeled `SIMULATED_DEMO`) operate strictly inside TatkalEngine's own MongoDB database. TatkalEngine does **not** connect to IRCTC, real cinema box-office portals, or real payment gateways.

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
12. [Deployment Notes](#12-deployment-notes)
13. [Known Limitations](#13-known-limitations)
14. [How It Works (4 Main Flows)](#14-how-it-works-4-main-flows)

---

## 1. Problem Statement

When many users try to book limited train berths or movie seats at the same time, basic check-then-update code breaks in four ways:

1. **Double booking (race condition):** Two users check the same seat at the same time, both see it is available, and both overwrite it.
2. **Partial multi-seat failures:** When a user picks several seats and one of them fails, the seats already locked must be released.
3. **Duplicate bookings on retry:** Clicking Pay twice or retrying after a slow network timeout can create two confirmed tickets for one booking.
4. **Seats stuck after abandoned checkout:** If a user leaves before paying, that seat stays blocked unless expired holds are cleared.

---

## 2. Solution Overview

TatkalEngine handles these problems across two booking modules (trains and movies):

- **Atomic seat locking:** MongoDB `findOneAndUpdate` checks seat availability and updates `status` to `HELD` in one step. Only one request succeeds; others get `HTTP 409`.
- **Consistent multi-seat lock order:** Selected seat IDs are sorted so multiple seats are always locked in a consistent order, and earlier seats are rolled back if any later seat fails.
- **Separate train and movie inventory:** Train berths are scoped per train (`dropId, unitCode`) and movie seats per showtime (`showId, seatCode`).
- **FIFO waiting room and timed holds:** Rush train drops assign sequential queue tokens (`queueSequence`) with a `300s` admission window and `120s` temporary holds.
- **Idempotent checkout:** Confirming payment checks `(userId, idempotencyKey)` and hashes `{ holdToken, paymentMethod }` so safe retries return the same booking without creating a second ticket.
- **Testing page (concurrency demo):** A built-in page that compares an in-memory simulated race against real concurrent HTTP requests sent to the backend hold APIs.

---

## 3. Key Features

### Railway Storefront (`#trains`)
- Search 6 seeded corridor trains using a 20-station autocomplete (code, name, or city), swap/clear buttons, same-station validation, coach tier filters (`1A`, `2A`, `3A`, `SL`), and availability filters (`EXPRESS_TATKAL`).
- Rush-enabled trains use a FIFO waiting room (`queueSequence`) with live Socket.io updates (`queue-position`, `queue-admitted`, `queue-batch-admitted`).
- Pick `1–6` berths from coach bays (`3A`, `2A`, `1A`, `SL`), review backend-calculated fare, pay at checkout (**UI offers Demo UPI and Demo Card; the API also accepts NET_BANKING**), view/print a PNR/QR pass (`TE-...`), and promote waitlisted bookings in FIFO order when a confirmed ticket is cancelled.

### Movie Discovery & Multiplex Ticketing (`#movies`)
- Fetches movies from the TMDB API through Express (`Now Showing`, `Popular`, `Upcoming`, `Top Rated`, `Trending`, search, language/genre filters, and pagination) and falls back to 18 seeded local titles (`LOCAL_FALLBACK`) if `TMDB_API_KEY` is missing or TMDB is unreachable.
- Choose city (`Nagpur`, `Mumbai`, `Pune`), seeded cinema (`PVR`, `INOX`, `Cinepolis`, `MovieMax`), date, and showtime, then select `1–6` seats on a row `A–H` auditorium map (`PREMIUM` and `STANDARD`), confirm with simulated payment and QR ticket (`TE-MV-...`), and release seats back to the show if cancelled.

### Authentication
- **Sign in with Google:** Frontend Google Identity Services button sends the Google ID token to Express, where `google-auth-library` checks signature, `aud`, `iss`, `exp`, and `email_verified` before issuing a JWT.
- **Email / Password:** Registration and login hash passwords with `bcryptjs` (cost factor `10`).
- **Demo Logins & Account Linking:** One-click `Aman` and `Priya` demo buttons, plus `POST /api/auth/google/link` while signed in; unlinked Google sign-ins matching an existing password account are blocked with `409 ACCOUNT_LINK_REQUIRED`. JWTs are stored in `localStorage` and synced across browser tabs on logout via `storage` events and `BroadcastChannel`.

### Testing Page (Concurrency Demo) (`#lab`)
- **Health Check Card:** Reads `/api/health` for API, MongoDB connection, CORS config status, Socket.io, and TMDB status.
- **Naive vs Safe Comparison:** Runs an in-memory simulated unsafe check-then-update (`naiveSimulatedWinners`) alongside real atomic backend hold calls.
- **Concurrent Request Runner (`10–300` requests):** Sends real concurrent HTTP hold requests using Node worker pools against disposable Railway berths (`/api/lab/storm`) or Movie seats (`/api/lab/movie-storm`), displays `P50`, `P95`, `P99`, `avg`, `409` conflicts, and `429` rate-limit counts.
- **Cinema Seat `F10` Race & Reset:** Lets multiple simulated patrons race for one disposable movie seat (`F10`), and cleans up only `isLabDisposable` seats and `isLabTelemetry` logs on Reset without touching user bookings.

---

## 4. Technology Stack

| Layer | Technology | Role in TatkalEngine |
|---|---|---|
| **Frontend** | React 18, Vite 5, Tailwind CSS 3 | Single-page UI with responsive layouts (tested `320px` to `1440px`; CSS breakpoints up to `1440px`) and hash routes (`#trains`, `#movies`, `#bookings`, `#lab`) |
| **Charts & Assets** | Recharts, Lucide React, `qrcode` | Latency stats display, UI icons, and client-side QR pass rendering |
| **Real-Time Client** | `socket.io-client` | Receives live seat status and waiting-room queue updates |
| **Backend** | Node.js, Express 4 | REST API, in-memory rate limiter, fast `503` check when DB is disconnected |
| **Database & ODM** | MongoDB Atlas, Mongoose 8 | Conditional `findOneAndUpdate`, partial unique indexes, and optional replica-set transactions |
| **Auth** | `jsonwebtoken`, `bcryptjs`, `google-auth-library` | App JWT login, password hashing, and Google ID token verification |
| **External Media API** | TMDB REST v3 / v4 (server-side only) | Fetches movie listings, search, trailers, cast, and images (`w500` / `w1280`) |
| **Automated Testing** | Node Test Runner (`node --test`), `mongodb-memory-server` | Sequential backend integration tests (exact command & count in Section 11) |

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
    R3 -->|"No / ADMITTED"| R6["Select Coach & Berths (1-6 Units)"]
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

All 11 Mongoose collections live inside `tatkal_engine` with unique, compound, partial, and TTL indexes (only `TelemetryLog` uses a 7-day TTL index on `createdAt`; `InventoryUnit` and `MovieSeat` keep non-TTL indexes on `holdExpiresAt`):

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
| `GET` | `/api/health` | Public | Returns non-sensitive readiness for Express API, MongoDB connection, CORS config status (`cors.configuredOriginsCount`, `cors.usingDefaultLocalhostOnly`), Socket.io client count, and TMDB provider status (`status: "ok"` / `"degraded"`, `ready: boolean`). Never exposes secrets or URIs. |

### Authentication (`/api/auth`)

| Method | URL | Auth | Purpose | Request Body | Response / Error Codes |
|---|---|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Create `LOCAL` user account | `name`, `email`, `password` (min 6 chars) | `201 { token, user }`; `400` validation error; `409 EMAIL_ALREADY_EXISTS` |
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
| `DELETE` | `/api/queue/:slug/leave` | JWT Required | Leave waiting room | Param: `slug` | `200 { left, ... }` |

### Railway / Drop Bookings (`/api/bookings`)

Write endpoints (`hold`, `confirm`, `waitlist`, `cancel`) are protected by the per-user sliding-window rate limiter (`429 RATE_LIMIT_EXCEEDED`).

| Method | URL | Auth | Purpose | Request Headers / Body | Response / Error Codes |
|---|---|---|---|---|---|
| `POST` | `/api/bookings/hold` | JWT Required | Lock `1–6` units atomically for `HOLD_DURATION_SECONDS` | `dropSlug`, `unitIds[]`, `passengers[]` | `201 { holdToken, holdExpiresAt, totalAmountInr, remainingSeconds }`; `400` validation; `409` unit conflict |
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

### Testing Page APIs (`/api/lab`, JWT Required)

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

- **Atomic Seat Locking & Multi-Seat Order:** **Step 1:** `validateAndNormalizeUnitIds()` ([validators.js](server/utils/validators.js)) sorts selected IDs first, before any DB transaction starts, to keep lock order consistent. **Step 2:** Single-unit holds use one atomic conditional `findOneAndUpdate`, while multi-unit holds loop through those sorted IDs one by one inside `runWithOptionalTransaction()` ([dbTransaction.js](server/utils/dbTransaction.js)) via `acquireHold()` ([inventoryService.js](server/services/inventoryService.js)) or `acquireMovieSeatHold()` ([movieBookingService.js](server/services/movieBookingService.js)). On a replica set (MongoDB Atlas), failure aborts `session.withTransaction()`; on standalone MongoDB (`session === null`), the catch block runs `releaseUnitsByHoldToken()` or `releaseMovieSeatsByHoldToken()`.
- **Hold Expiry (`120s`) & 2s Sweeper:** Holds default to `HOLD_DURATION_SECONDS` (`120s` in `getHoldDurationSeconds()`) without MongoDB TTL deletion so seat rows stay intact. If a user submits checkout late, `expireHoldTokenLazily()` ([holdExpiryService.js](server/services/holdExpiryService.js)) or `expireMovieHoldLazily()` ([movieBookingService.js](server/services/movieBookingService.js)) frees stale seats; in parallel, `startHoldSweeper()` / `sweepExpiredHolds()` runs every `2000ms` (`HOLD_SWEEP_INTERVAL_MS`), broadcasts Socket expiry events, and triggers train waitlist promotion.
- **Idempotent Checkout & `409` Check:** `confirmBooking()` ([bookingService.js](server/services/bookingService.js)) and `confirmMovieBooking()` ([movieBookingService.js](server/services/movieBookingService.js)) hash `{ holdToken, paymentMethod }` via SHA-256 in `computeIdempotencyRequestHash()` / `computeMovieIdempotencyHash()` (`module: "MOVIE"` added for cinema). Before charging or confirming, `resolveReplayResponse()` / `resolveMovieBookingReplay()` checks `(userId, idempotencyKey)` (backed by partial unique indexes): same payload returns the old booking (`HTTP 200`), while a different payload returns `HTTP 409`.
- **Cancellation & FIFO Waitlist:** `cancelBooking()` ([bookingService.js](server/services/bookingService.js)) uses conditional `Booking.findOneAndUpdate` so repeated cancel clicks cannot free berths twice, then resets `InventoryUnit` rows and calls `promoteForReleasedUnits()` ([waitlistService.js](server/services/waitlistService.js)). Movie cancellations run `cancelMovieBooking()` ([movieBookingService.js](server/services/movieBookingService.js)) to mark `REFUNDED` and restore `MovieSeat` rows.
- **Waiting Room Queue & Rate Limit:** `joinQueue()` and `processBatchAdmission()` ([queueService.js](server/services/queueService.js)) use `DropEvent.$inc.queueSequence` for FIFO tokens, prevent duplicate active queue tickets per `(dropId, userId)` via a partial unique index, and emit live updates through `initSocketServer()` ([socketServer.js](server/sockets/socketServer.js)); write endpoints also use `createSlidingWindowRateLimiter()` ([rateLimiter.js](server/middleware/rateLimiter.js)).
- **Simulated Payments ([paymentService.js](server/services/paymentService.js)):** `processSimulatedPayment()` marks transactions `SIMULATED_DEMO`, blocks raw credential fields (`cardNumber`, `cvv`, `pin`, etc.) with `HTTP 400`, computes fares strictly on the server, and supports simulated failure scenarios (`402`) for retry testing.
- **Google Auth Verification ([googleAuthService.js](server/services/googleAuthService.js), [authService.js](server/services/authService.js)):** `verifyGoogleIdToken()` validates Google ID tokens via `OAuth2Client.verifyIdToken()` checking `aud`, `iss`, `exp`, and `email_verified` before `authenticateWithGoogle()` or `linkGoogleToAuthenticatedUser()` issues a JWT (blocking unlinked password-email collisions with `HTTP 409`).

---

## 9. TMDB Integration & Attribution

- Configured optionally via `TMDB_API_KEY` (supports TMDB v3 API key or v4 Bearer Read Token strictly on the Express backend; never exposed to browser JavaScript).
- Resolves official TMDB image base URLs (`/configuration`), deduplicates releases across Indian discovery endpoints (`/discover/movie` India languages + `/movie/now_playing`, `popular`, `upcoming`, `top_rated`, `trending`), handles `HTTP 429` backoffs + transient socket retries, caches responses for 15 minutes, and falls back to the local catalog when offline or unconfigured.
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
| `MONGODB_URI` | Backend | Yes | Real `mongodb+srv://...` or `mongodb://...` URI (with placeholder `<...>` values, Express starts in degraded mode returning HTTP `503 DATABASE_UNAVAILABLE` on data routes while `server/scripts/seed.js` exits with code `1`) |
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

# 2. Create local env files from .env.example, server/.env.example, and client/.env.example
# (Keep real .env files out of Git)

# 3. Seed demo users (Aman & Priya), 6 corridor trains, 6 cinemas & 18 fallback movies
npm run seed

# 4. Run backend tests sequentially on mongodb-memory-server (49 tests across 11 suites)
npm test

# 5. Start backend (:5000) and frontend (:5173) together for local development
npm run dev

# 6. Build production frontend bundle into client/dist/
npm run build
```

Optional load test script against a temporary disposable seat (`isLabDisposable`):
- Node HTTP runner: `npm run loadtest` (`server/scripts/loadtest.js`)
- k6 script: `loadtest/k6-tatkal.js`

---

## 12. Deployment Notes

- **Deployment, Google OAuth & MongoDB Atlas Setup:** See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)
- **Screenshot Checklist:** See [`docs/SCREENSHOT_CHECKLIST.md`](docs/SCREENSHOT_CHECKLIST.md)

---

## 13. Known Limitations

1. **Simulated Trains, Movies & Payments:** Trains, berths, movie showtimes, tickets, and payments (`SIMULATED_DEMO`) only update TatkalEngine's own MongoDB database. It does not connect to IRCTC, real cinema systems, or real payment gateways.
2. **Naive TOCTOU Demo Is Simulated:** The "Naive" half of the Naive vs Safe comparison on the Testing page uses an in-memory JavaScript simulation (`naiveSimulatedWinners`) rather than writing unsafely to real MongoDB seats. Only the Safe test and HTTP runner hit real backend hold APIs.
3. **In-Memory Rate Limiter:** `rateLimiter.js` stores per-user request timestamps inside a Node `Map` (`BOOKING_RATE_LIMIT_MAX=25` per `10s`). This works only on a single backend server instance; running multiple instances behind a load balancer would require moving this state to Redis.
4. **In-Process Queue & Hold Sweeper:** Waiting-room batch promotion and the `2s` hold expiry sweeper run as `setInterval` timers inside `server.js`. If a free hosting tier puts an idle server to sleep, background sweeps pause until traffic wakes it (though lazy expiry on checkout still blocks expired holds).
5. **Google OAuth Testing Mode:** While the Google Cloud app stays in Testing mode, Google Sign-In allows only Google accounts added under Test Users.
6. **Small Seeded Cinema Dataset:** Only 6 demo cinemas across 3 cities (`Nagpur`, `Mumbai`, `Pune`) are seeded.
7. **Client-Side JWT Storage (`localStorage`):** JWT is stored in `localStorage`, which is exposed if the site has an XSS bug. An `httpOnly` cookie would be safer for production.
8. **Minimum Password Length (`6` Characters):** Register endpoint (`POST /api/auth/register` in `server/services/authService.js`) only checks for a minimum of 6 characters in the password; production should use a stronger rule.

---

## 14. How It Works (4 Main Flows)

1. **Hold (`acquireHold` / `acquireMovieSeatHold`):**
   - First, `validateAndNormalizeUnitIds()` (`server/utils/validators.js`) checks and sorts selected seat IDs so lock order stays consistent.
   - Single seats lock in one `findOneAndUpdate`; multiple seats lock one by one inside `runWithOptionalTransaction()` (`server/utils/dbTransaction.js`) in `acquireHold()` (`server/services/inventoryService.js`) or `acquireMovieSeatHold()` (`server/services/movieBookingService.js`). Throwing `HTTP 409` on conflict inside `session.withTransaction()` causes MongoDB's driver to automatically abort and roll back on replica sets; on standalone MongoDB (`session === null`), the `catch` block calls `releaseUnitsByHoldToken()` or `releaseMovieSeatsByHoldToken()`.
2. **Confirm & Idempotency (`confirmBooking` / `confirmMovieBooking`):**
   - `computeIdempotencyRequestHash()` (`server/services/bookingService.js`) and `computeMovieIdempotencyHash()` (`server/services/movieBookingService.js`) hash `{ holdToken, paymentMethod }`.
   - Before modifying seats, `resolveReplayResponse()` / `resolveMovieBookingReplay()` checks `(userId, idempotencyKey)`: identical retries return the existing booking (`200`), while changed payloads return `409`. Otherwise it runs `processSimulatedPayment()` (`server/services/paymentService.js`), marks units `BOOKED`, and saves the ticket.
3. **Expiry (`startHoldSweeper` / `sweepExpiredHolds` / lazy expiry):**
   - If a user reaches checkout after `120s`, `expireHoldTokenLazily()` (`server/services/holdExpiryService.js`) or `expireMovieHoldLazily()` (`server/services/movieBookingService.js`) frees the seat and returns `409`.
   - Every `2000ms`, `startHoldSweeper()` runs `sweepExpiredHolds()` (`server/services/holdExpiryService.js`) to reset expired `HELD` seats back to `AVAILABLE` (without deleting seat documents), emit Socket events, and trigger train waitlist promotion.
4. **Cancel (`cancelBooking` / `cancelMovieBooking`):**
   - `cancelBooking()` (`server/services/bookingService.js`) and `cancelMovieBooking()` (`server/services/movieBookingService.js`) use conditional `findOneAndUpdate` so repeated cancel clicks cannot double-release seats, set paid tickets to `REFUNDED`, and reset units/seats to `AVAILABLE`.
   - For trains, `cancelBooking()` also calls `promoteForReleasedUnits()` (`server/services/waitlistService.js`) to promote waitlisted tickets in FIFO order.
