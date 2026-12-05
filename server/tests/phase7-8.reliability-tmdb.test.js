const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { MongoMemoryServer } = require("mongodb-memory-server");

const execFileAsync = promisify(execFile);

const {
  connectDB,
  disconnectDB,
  inspectMongoUri,
  getDatabaseStatus
} = require("../config/db");
const { createApp } = require("../app");
const Movie = require("../models/Movie");
const User = require("../models/User");
const Cinema = require("../models/Cinema");
const MovieShow = require("../models/MovieShow");
const MovieSeat = require("../models/MovieSeat");
const MovieBooking = require("../models/MovieBooking");
const { seedDatabase } = require("../services/seedService");
const movieCatalogService = require("../services/movieCatalogService");

describe("Phase 7 & 8 — MongoDB Reliability, Fail-Fast 503 Guard & TMDB Image/Pagination Integration", () => {
  let mongod;
  let originalFetch;

  before(async () => {
    originalFetch = globalThis.fetch;
  });

  beforeEach(() => {
    delete process.env.TMDB_API_KEY;
    movieCatalogService.resetTmdbCacheForTests();
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    delete process.env.TMDB_API_KEY;
    try {
      await disconnectDB();
    } finally {
      if (mongod) await mongod.stop();
    }
  });

  it("1–2: detects placeholder/invalid MONGODB_URI cleanly and exposes degraded 503 API guards without 10s buffering hangs", async () => {
    const placeholderCheck = inspectMongoUri(
      "mongodb+srv://<username>:<password>@<cluster-url>/tatkal_engine?retryWrites=true&w=majority"
    );
    assert.equal(placeholderCheck.valid, false);
    assert.equal(placeholderCheck.code, "MONGODB_URI_PLACEHOLDER");

    const bracketedCredentialsCheck = inspectMongoUri(
      "mongodb+srv://<my_atlas_user>:<00112233445566778899aabbccddeeff>@cluster.mongodb.net/tatkal_engine"
    );
    assert.equal(bracketedCredentialsCheck.valid, false);
    assert.equal(bracketedCredentialsCheck.code, "MONGODB_URI_PLACEHOLDER");

    const schemeCheck = inspectMongoUri("http://localhost:27017/test");
    assert.equal(schemeCheck.valid, false);
    assert.equal(schemeCheck.code, "MONGODB_URI_INVALID_SCHEME");

    await disconnectDB();
    assert.equal(getDatabaseStatus().connected, false);

    const app = createApp();
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;

    try {
      const healthRes = await originalFetch(`http://127.0.0.1:${port}/api/health`);
      const health = await healthRes.json();
      assert.equal(healthRes.status, 200);
      assert.equal(health.ready, false);
      assert.equal(health.status, "degraded");
      assert.equal(health.database.connected, false);
      assert.equal(health.api.status, "up");
      assert.ok(health.movieCatalog);
      assert.equal(JSON.stringify(health).includes("<password>"), false);

      const startedAt = Date.now();
      const dropsRes = await originalFetch(`http://127.0.0.1:${port}/api/drops`);
      const elapsed = Date.now() - startedAt;
      const dropsBody = await dropsRes.json();
      assert.equal(dropsRes.status, 503);
      assert.equal(dropsBody.code, "DATABASE_UNAVAILABLE");
      assert.ok(elapsed < 1500, `Expected fail-fast 503 under 1500ms, took ${elapsed}ms`);

      const moviesRes = await originalFetch(`http://127.0.0.1:${port}/api/movies`);
      assert.equal(moviesRes.status, 503);
    } finally {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("3: seed script fails immediately with exit code 1 when MONGODB_URI is placeholder or unreachable", async () => {
    const seedPath = path.resolve(__dirname, "../scripts/seed.js");
    await assert.rejects(
      () =>
        execFileAsync("node", [seedPath], {
          env: {
            ...process.env,
            MONGODB_URI: "mongodb+srv://<username>:<password>@<cluster-url>/tatkal_engine"
          }
        }),
      (err) => err.code === 1
    );
  });

  it("4–5: builds safe TMDB w500/w1280 image URLs (null stays empty, no double prefix), handles 429 & pagination, and isolates fallback", async () => {
    assert.equal(
      movieCatalogService.buildTmdbImageUrl("/abc123.jpg", "w500", "https://image.tmdb.org/t/p/"),
      "https://image.tmdb.org/t/p/w500/abc123.jpg"
    );
    assert.equal(
      movieCatalogService.buildTmdbImageUrl("https://image.tmdb.org/t/p/w500/abc123.jpg", "w500"),
      "https://image.tmdb.org/t/p/w500/abc123.jpg"
    );
    assert.equal(movieCatalogService.buildTmdbImageUrl(null, "w500"), "");
    assert.equal(movieCatalogService.buildTmdbImageUrl("null", "w500"), "");

    mongod = await MongoMemoryServer.create();
    await connectDB(mongod.getUri());
    await Movie.syncIndexes();

    process.env.TMDB_API_KEY = "test-tmdb-key-123456789";

    let callCount = 0;
    let simulated429Once = false;
    globalThis.fetch = async (url) => {
      const sUrl = String(url);
      if (sUrl.includes("/configuration")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ images: { secure_base_url: "https://image.tmdb.org/t/p/" } })
        };
      }
      if (sUrl.includes("/movie/now_playing")) {
        callCount += 1;
        if (!simulated429Once) {
          simulated429Once = true;
          return {
            ok: false,
            status: 429,
            headers: new Map([["retry-after", "1"]])
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            page: 2,
            total_pages: 4,
            total_results: 75,
            results: [
              {
                id: 9001,
                title: "India Blockbuster One",
                overview: "Real TMDB entry 1",
                poster_path: "/real1.jpg",
                backdrop_path: "/back1.jpg",
                release_date: "2026-01-15",
                vote_average: 8.4,
                vote_count: 2500,
                genre_ids: [28, 18],
                original_language: "hi",
                popularity: 120
              },
              {
                // Duplicate ID must deduplicate cleanly
                id: 9001,
                title: "India Blockbuster One",
                poster_path: "/real1.jpg",
                original_language: "hi"
              },
              {
                // Missing poster path must stay empty string, NOT fallback SVG or prepend null
                id: 9002,
                title: "Null Poster Indie",
                overview: "Missing poster path test",
                poster_path: null,
                backdrop_path: null,
                release_date: "2026-02-01",
                vote_average: 7.2,
                genre_ids: [18],
                original_language: "mr",
                popularity: 40
              }
            ]
          })
        };
      }
      return { ok: false, status: 404 };
    };

    const res = await movieCatalogService.listMovies({
      category: "NOW_SHOWING",
      page: 2,
      city: "Nagpur"
    });

    assert.equal(callCount, 2, "Should retry once after 429 rate limit");
    assert.equal(res.catalogSource, "TMDB");
    assert.equal(res.page, 2);
    assert.equal(res.totalPages, 4);
    assert.equal(res.movies.length, 2, "Duplicate TMDB ID should be deduplicated");
    assert.equal(res.movies[0].posterUrl, "https://image.tmdb.org/t/p/w500/real1.jpg");
    assert.equal(res.movies[1].posterUrl, "", "null poster_path must stay empty string");
    assert.match(res.attribution, /not endorsed or certified by TMDB/i);

    // Next check: TMDB outage falls back seamlessly to LOCAL_FALLBACK
    movieCatalogService.resetTmdbCacheForTests();
    globalThis.fetch = async () => {
      throw new Error("Simulated TMDB network timeout");
    };
    const fallbackRes = await movieCatalogService.listMovies({ category: "NOW_SHOWING" });
    assert.equal(fallbackRes.catalogSource, "LOCAL_FALLBACK");
    assert.ok(fallbackRes.tmdbFallbackNotice);
    assert.ok(fallbackRes.movies.length >= 10);
  });

  it("6–8: eliminates artificial SVG artwork, supports TMDB v4 tokens & all endpoints, paginates >20 items, and preserves selected movie identity across flow", async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "phase8-poster-pipeline-secret-key-2026";
    // URL deduplication & artificial SVG rejection guards
    assert.equal(movieCatalogService.buildTmdbImageUrl("/posters/amaran-poster.svg", "w500"), "");
    assert.equal(
      movieCatalogService.buildTmdbImageUrl(
        "https://image.tmdb.org/t/p/w500/https://image.tmdb.org/t/p/w500/clean123.jpg",
        "w500"
      ),
      "https://image.tmdb.org/t/p/w500/clean123.jpg"
    );
    assert.equal(
      movieCatalogService.buildTmdbImageUrl("/t/p/w500/clean123.jpg", "w500"),
      "https://image.tmdb.org/t/p/w500/clean123.jpg"
    );

    if (!mongod) {
      mongod = await MongoMemoryServer.create();
      await connectDB(mongod.getUri());
    }
    await Promise.all([
      User.syncIndexes(),
      Movie.syncIndexes(),
      Cinema.syncIndexes(),
      MovieShow.syncIndexes(),
      MovieSeat.syncIndexes(),
      MovieBooking.syncIndexes()
    ]);

    // Simulate legacy DB record that previously stored artificial /posters/*.svg artwork
    await Movie.updateOne(
      { slug: "pushpa-2-the-rule" },
      {
        $set: {
          source: "LOCAL_FALLBACK",
          posterUrl: "/posters/pushpa-2-the-rule-poster.svg",
          backdropUrl: "/posters/pushpa-2-the-rule-backdrop.svg"
        }
      }
    );
    await seedDatabase();

    const app = createApp();
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Without TMDB_API_KEY -> connection fails cleanly & fallback has zero .svg artificial posters
      const diagNoKey = await movieCatalogService.verifyTmdbConnection();
      assert.equal(diagNoKey.keyConfigured, false);
      assert.equal(diagNoKey.tmdbConnection, "FAILED");
      assert.equal(diagNoKey.activeProvider, "LOCAL_FALLBACK");

      const fallbackHttp = await originalFetch(`${baseUrl}/api/movies?limit=8&page=2`).then((r) => r.json());
      assert.equal(fallbackHttp.catalogSource, "LOCAL_FALLBACK");
      assert.equal(fallbackHttp.page, 2);
      assert.ok(fallbackHttp.totalPages >= 3);
      assert.ok(fallbackHttp.totalResults >= 18);
      assert.ok(
        fallbackHttp.movies.every((m) => m.posterUrl === "" && !m.posterUrl.includes(".svg")),
        "Offline fallback must not serve artificial /posters/*.svg URLs"
      );

      // Configure TMDB v4 Bearer token (>60 chars, JWT format) & mock all TMDB discovery routes
      process.env.TMDB_API_KEY =
        "eyJhbGciOiJIUzI1NiJ9.dG1kYi1tb2NrLXJlYWQtYWNjZXNzLXRva2VuLTIwMjY.signature";
      const seenRequests = [];

      const page1Movies = [
        {
          id: 5001,
          title: "Global Action Movie",
          overview: "English film",
          poster_path: "/en_action.jpg",
          backdrop_path: "/en_action_bg.jpg",
          release_date: "2026-03-01",
          vote_average: 7.4,
          vote_count: 1500,
          genre_ids: [28],
          original_language: "en",
          popularity: 90
        },
        {
          id: 5002,
          title: "Pushpa 2 The Rule TMDB",
          overview: "Telugu pan-India blockbuster",
          poster_path: "/pushpa_real.jpg",
          backdrop_path: "/pushpa_bg.jpg",
          release_date: "2026-03-10",
          vote_average: 8.6,
          vote_count: 4200,
          genre_ids: [28, 18],
          original_language: "te",
          popularity: 95
        },
        {
          id: 5003,
          title: "Sairat Returns",
          overview: "Marathi cinema",
          poster_path: "/marathi_real.jpg",
          backdrop_path: null,
          release_date: "2026-03-12",
          vote_average: 8.3,
          vote_count: 900,
          genre_ids: [18, 10749],
          original_language: "mr",
          popularity: 75
        },
        {
          id: 5004,
          title: "Missing Poster Indie",
          overview: "No poster on TMDB",
          poster_path: null,
          backdrop_path: null,
          release_date: "2026-03-15",
          vote_average: 7.0,
          vote_count: 120,
          genre_ids: [18],
          original_language: "hi",
          popularity: 55
        }
      ];

      const page2Movies = [
        {
          id: 5005,
          title: "Vikram Vedha Chapter 2",
          overview: "Tamil thriller",
          poster_path: "/tamil_thriller.jpg",
          backdrop_path: "/tamil_thriller_bg.jpg",
          release_date: "2026-04-02",
          vote_average: 8.8,
          vote_count: 5100,
          genre_ids: [53, 80],
          original_language: "ta",
          popularity: 110
        },
        {
          id: 5006,
          title: "Chhaava Historical",
          overview: "Hindi historical epic",
          poster_path: "/chhaava_real.jpg",
          backdrop_path: "/chhaava_bg.jpg",
          release_date: "2026-04-14",
          vote_average: 8.9,
          vote_count: 6800,
          genre_ids: [36, 18],
          original_language: "hi",
          popularity: 130
        }
      ];

      globalThis.fetch = async (url, init = {}) => {
        const sUrl = String(url);
        if (!sUrl.startsWith("https://api.themoviedb.org/")) {
          return originalFetch(url, init);
        }
        assert.match(
          String(init?.headers?.Authorization || ""),
          /^Bearer eyJ/,
          "TMDB v4 JWT tokens must authenticate via Authorization Bearer header"
        );
        seenRequests.push(sUrl);

        if (sUrl.includes("/configuration")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ images: { secure_base_url: "https://image.tmdb.org/t/p/" } })
          };
        }
        if (sUrl.includes("/movie/now_playing") && sUrl.includes("page=2")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ page: 2, total_pages: 3, total_results: 45, results: page2Movies })
          };
        }
        if (
          sUrl.includes("/movie/now_playing") ||
          sUrl.includes("/movie/popular") ||
          sUrl.includes("/movie/upcoming") ||
          sUrl.includes("/movie/top_rated") ||
          sUrl.includes("/trending/movie/week") ||
          sUrl.includes("/search/movie") ||
          sUrl.includes("/discover/movie")
        ) {
          const isTelugu = sUrl.includes("with_original_language=te");
          const list = isTelugu ? [page1Movies[1]] : page1Movies;
          return {
            ok: true,
            status: 200,
            json: async () => ({ page: 1, total_pages: 3, total_results: 45, results: list })
          };
        }
        return { ok: false, status: 404 };
      };

      const diagWithKey = await movieCatalogService.verifyTmdbConnection();
      assert.equal(diagWithKey.keyConfigured, true);
      assert.equal(diagWithKey.tmdbConnection, "SUCCESS");
      assert.equal(diagWithKey.activeProvider, "TMDB");

      // Test all discovery tabs + search + Indian language discover routing
      const [nowRes, popRes, upRes, topRes, trendRes, searchRes, langRes, p2Res] = await Promise.all([
        originalFetch(`${baseUrl}/api/movies?category=NOW_SHOWING`).then((r) => r.json()),
        originalFetch(`${baseUrl}/api/movies?category=POPULAR`).then((r) => r.json()),
        originalFetch(`${baseUrl}/api/movies?category=UPCOMING`).then((r) => r.json()),
        originalFetch(`${baseUrl}/api/movies?category=TOP_RATED`).then((r) => r.json()),
        originalFetch(`${baseUrl}/api/movies?category=TRENDING`).then((r) => r.json()),
        originalFetch(`${baseUrl}/api/movies?search=Pushpa`).then((r) => r.json()),
        originalFetch(`${baseUrl}/api/movies?category=NOW_SHOWING&language=Telugu`).then((r) => r.json()),
        originalFetch(`${baseUrl}/api/movies?category=NOW_SHOWING&page=2`).then((r) => r.json())
      ]);

      for (const payload of [nowRes, popRes, upRes, topRes, trendRes, searchRes, langRes, p2Res]) {
        assert.equal(payload.catalogSource, "TMDB");
      }
      assert.ok(seenRequests.some((u) => u.includes("/movie/now_playing")));
      assert.ok(seenRequests.some((u) => u.includes("/movie/popular")));
      assert.ok(seenRequests.some((u) => u.includes("/movie/upcoming")));
      assert.ok(seenRequests.some((u) => u.includes("/movie/top_rated")));
      assert.ok(seenRequests.some((u) => u.includes("/trending/movie/week")));
      assert.ok(seenRequests.some((u) => u.includes("/search/movie")));
      assert.ok(seenRequests.some((u) => u.includes("/discover/movie") && u.includes("with_original_language=te")));

      // Verify Indian movies are prioritized ahead of English on Page 1 & null poster stays ""
      assert.equal(nowRes.movies[0].language, "Telugu");
      assert.equal(nowRes.movies[nowRes.movies.length - 1].language, "English");
      assert.equal(nowRes.totalResults, 45);
      assert.equal(nowRes.totalPages, 3);
      assert.equal(p2Res.page, 2);

      // Verify poster HTTP endpoint across 6 distinct TMDB records
      const sixMovies = [...nowRes.movies, ...p2Res.movies];
      assert.equal(sixMovies.length, 6);
      for (const mv of sixMovies) {
        const imgRes = await originalFetch(`${baseUrl}/api/movies/${encodeURIComponent(mv.slug)}/images`);
        assert.equal(imgRes.status, 200);
        const imgBody = await imgRes.json();
        if (mv.slug.includes("5004")) {
          assert.equal(imgBody.posterUrl, "");
        } else {
          assert.match(imgBody.posterUrl, /^https:\/\/image\.tmdb\.org\/t\/p\/w500\//);
        }
      }

      // Preserve exact identity of selected movie from page 2 ("Chhaava Historical") across entire flow
      const chosen = p2Res.movies.find((m) => m.externalMovieId === "tmdb-5006");
      assert.ok(chosen);

      const detailsRes = await originalFetch(
        `${baseUrl}/api/movies/${encodeURIComponent(chosen.slug)}?city=Nagpur`
      ).then((r) => r.json());
      assert.equal(detailsRes.movie.id, chosen.id);
      assert.equal(detailsRes.movie.title, chosen.title);
      assert.equal(detailsRes.movie.posterUrl, "https://image.tmdb.org/t/p/w500/chhaava_real.jpg");
      assert.equal(detailsRes.movie.backdropUrl, "https://image.tmdb.org/t/p/w1280/chhaava_bg.jpg");

      const selectedCinema = detailsRes.cinemas[0];
      const selectedShow = selectedCinema.shows[0];

      const seatsPayload = await originalFetch(
        `${baseUrl}/api/movies/shows/${encodeURIComponent(selectedShow.id)}/seats`
      ).then((r) => r.json());
      assert.equal(seatsPayload.movie.id, chosen.id);
      assert.equal(seatsPayload.movie.title, chosen.title);
      assert.equal(seatsPayload.movie.posterUrl, chosen.posterUrl);
      assert.equal(seatsPayload.movie.backdropUrl, chosen.backdropUrl);
      assert.equal(seatsPayload.cinema.name, selectedCinema.name);
      assert.equal(seatsPayload.show.dateIso, selectedShow.dateIso);
      assert.equal(seatsPayload.show.showtime, selectedShow.showtime);

      // Auth + Hold + Hold Summary + Confirm + Ticket Reference preserve full movie identity
      const amanLogin = await originalFetch(`${baseUrl}/api/auth/demo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ persona: "aman" })
      }).then((r) => r.json());

      const openSeat = seatsPayload.seats.find((s) => s.status === "AVAILABLE");
      const holdRes = await originalFetch(`${baseUrl}/api/movies/shows/${selectedShow.id}/hold`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${amanLogin.token}`
        },
        body: JSON.stringify({ seatIds: [openSeat.id] })
      }).then((r) => r.json());

      assert.equal(holdRes.movie.id, chosen.id);
      assert.equal(holdRes.movie.title, chosen.title);
      assert.equal(holdRes.movie.posterUrl, chosen.posterUrl);
      assert.equal(holdRes.movie.backdropUrl, chosen.backdropUrl);
      assert.equal(holdRes.cinema.name, selectedCinema.name);
      assert.equal(holdRes.show.dateIso, selectedShow.dateIso);
      assert.equal(holdRes.show.showtime, selectedShow.showtime);

      const summaryRes = await originalFetch(`${baseUrl}/api/movies/holds/${holdRes.holdToken}`, {
        headers: { Authorization: `Bearer ${amanLogin.token}` }
      }).then((r) => r.json());
      assert.equal(summaryRes.movie.backdropUrl, chosen.backdropUrl);
      assert.equal(summaryRes.movie.posterUrl, chosen.posterUrl);

      const confirmRes = await originalFetch(`${baseUrl}/api/movies/confirm`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${amanLogin.token}`,
          "Idempotency-Key": `tmdb-identity-${Date.now()}`
        },
        body: JSON.stringify({ holdToken: holdRes.holdToken, paymentMethod: "UPI" })
      }).then((r) => r.json());

      assert.equal(confirmRes.booking.movieId, chosen.id);
      assert.equal(confirmRes.booking.movieTitle, chosen.title);
      assert.equal(confirmRes.booking.posterUrl, chosen.posterUrl);
      assert.equal(confirmRes.booking.backdropUrl, chosen.backdropUrl);
      assert.equal(confirmRes.booking.cinemaName, selectedCinema.name);
      assert.equal(confirmRes.booking.dateIso, selectedShow.dateIso);
      assert.equal(confirmRes.booking.showtime, selectedShow.showtime);

      const ticketRes = await originalFetch(
        `${baseUrl}/api/movies/bookings/ref/${encodeURIComponent(confirmRes.bookingReference)}`,
        { headers: { Authorization: `Bearer ${amanLogin.token}` } }
      ).then((r) => r.json());
      assert.equal(ticketRes.booking.movieId, chosen.id);
      assert.equal(ticketRes.booking.posterUrl, chosen.posterUrl);
      assert.equal(ticketRes.booking.backdropUrl, chosen.backdropUrl);
    } finally {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
