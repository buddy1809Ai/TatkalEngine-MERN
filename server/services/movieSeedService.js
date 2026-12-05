const Movie = require("../models/Movie");
const Cinema = require("../models/Cinema");
const MovieShow = require("../models/MovieShow");
const MovieSeat = require("../models/MovieSeat");
const { DEMO_CINEMAS, DEMO_FALLBACK_MOVIES } = require("./movieFallbackData");

const ROWS_STANDARD = ["B", "C", "D", "E", "F", "G", "H"];
const DEFAULT_SEEDED_BOOKED_CODES = new Set([
  "C4", "C5", "C8",
  "D4", "D5", "D6", "D8", "D9",
  "E4", "E5", "E6", "E8",
  "F4", "F5", "F8", "F9",
  "G4", "G5", "G6", "G8",
  "H4", "H5", "H6"
]);

const SHOWTIME_TEMPLATES = [
  { showtime: "10:00 AM", minutesFromMidnight: 600, screenName: "Audi 1 • 4K Laser", format: "2D", premiumPrice: 320, standardPrice: 200 },
  { showtime: "01:15 PM", minutesFromMidnight: 795, screenName: "Audi 2 • Dolby Atmos", format: "2D", premiumPrice: 350, standardPrice: 220 },
  { showtime: "04:30 PM", minutesFromMidnight: 990, screenName: "Audi 1 • 4K Dolby Atmos", format: "2D", premiumPrice: 350, standardPrice: 220 },
  { showtime: "07:45 PM", minutesFromMidnight: 1185, screenName: "Audi 3 • IMAX 3D", format: "3D", premiumPrice: 410, standardPrice: 260 },
  { showtime: "10:30 PM", minutesFromMidnight: 1350, screenName: "Audi 2 • Late Night", format: "2D", premiumPrice: 350, standardPrice: 220 }
];

function getIsoDateOffset(days = 0) {
  const dt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, "0");
  const day = String(dt.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildSeatTemplatesForShow(showDoc, { withDemoOccupied = true } = {}) {
  const premiumTier = showDoc.seatTiers?.find((t) => t.category === "PREMIUM");
  const standardTier = showDoc.seatTiers?.find((t) => t.category === "STANDARD");
  const premiumPrice = Number(premiumTier?.priceInr ?? 350);
  const standardPrice = Number(standardTier?.priceInr ?? 220);

  const seats = [];

  // Row A: 10 Gold Crown Premium recliner/best-view seats
  for (let col = 1; col <= 10; col += 1) {
    const seatCode = `A${col}`;
    seats.push({
      showId: showDoc._id,
      movieId: showDoc.movieId,
      seatCode,
      rowLabel: "A",
      colNumber: col,
      category: "PREMIUM",
      priceInr: premiumPrice,
      status: "AVAILABLE",
      version: 0,
      isLabDisposable: false
    });
  }

  // Rows B..H: 12 standard auditorium seats per row (includes F10, F11)
  for (const rowLabel of ROWS_STANDARD) {
    for (let col = 1; col <= 12; col += 1) {
      const seatCode = `${rowLabel}${col}`;
      const isOccupied = withDemoOccupied && DEFAULT_SEEDED_BOOKED_CODES.has(seatCode);
      seats.push({
        showId: showDoc._id,
        movieId: showDoc.movieId,
        seatCode,
        rowLabel,
        colNumber: col,
        category: "STANDARD",
        priceInr: standardPrice,
        status: isOccupied ? "BOOKED" : "AVAILABLE",
        bookedByName: isOccupied ? "Demo Patron" : null,
        version: 0,
        isLabDisposable: false
      });
    }
  }

  return seats;
}

async function ensureCinemasExist(city = "Nagpur") {
  const escapedCity = String(city || "Nagpur").trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const existing = await Cinema.find({ city: new RegExp(`^${escapedCity}$`, "i") })
    .sort({ distanceKm: 1 })
    .lean();

  if (existing.length > 0) {
    return existing;
  }

  await Cinema.bulkWrite(
    DEMO_CINEMAS.map((cinemaDef) => ({
      updateOne: {
        filter: { slug: cinemaDef.slug },
        update: { $setOnInsert: cinemaDef },
        upsert: true
      }
    })),
    { ordered: false }
  );

  return Cinema.find({ city: new RegExp(`^${escapedCity}$`, "i") })
    .sort({ distanceKm: 1 })
    .lean();
}

/**
 * Ensures idempotent demo shows + seat inventory exist for any given movie and city.
 * Uses batched bulk operations so opening TMDB movies completes in a few round-trips instead of 40+.
 */
async function ensureShowsForMovie(movieDoc, { city = "Nagpur", maxCinemas = 4 } = {}) {
  if (!movieDoc?._id) return [];

  const cityCinemas = (await ensureCinemasExist(city)).slice(0, maxCinemas);
  if (cityCinemas.length === 0) {
    return [];
  }

  const daysToEnsure = [0, 1, 2];
  const plannedShowPayloads = [];
  const compactSlug = String(movieDoc.slug || "movie")
    .replace(/[^a-z0-9]/gi, "")
    .slice(0, 14)
    .toUpperCase();

  for (let dIdx = 0; dIdx < daysToEnsure.length; dIdx += 1) {
    const dateIso = getIsoDateOffset(daysToEnsure[dIdx]);

    for (let cIdx = 0; cIdx < cityCinemas.length; cIdx += 1) {
      const cinema = cityCinemas[cIdx];
      const templatesForCinema =
        cIdx === 0 ? SHOWTIME_TEMPLATES : SHOWTIME_TEMPLATES.slice(1, 4);
      const cinemaShort = String(cinema.slug || "cin")
        .split("-")[0]
        .toUpperCase();
      const priceBoost = cIdx === 0 ? 0 : cIdx === 1 ? -10 : 20;

      for (const tpl of templatesForCinema) {
        const format =
          cinema.supportedFormats?.includes(tpl.format)
            ? tpl.format
            : cinema.supportedFormats?.[0] || "2D";
        const timeKey = tpl.showtime.replace(/[^A-Z0-9]/gi, "").toUpperCase();
        const showCode = `MV-${compactSlug}-${cinemaShort}-${dateIso.replace(/-/g, "")}-${timeKey}-${cIdx}`.toUpperCase();

        plannedShowPayloads.push({
          showCode,
          movieId: movieDoc._id,
          movieSlug: movieDoc.slug,
          cinemaId: cinema._id,
          cinemaSlug: cinema.slug,
          city: cinema.city,
          dateIso,
          showtime: tpl.showtime,
          minutesFromMidnight: tpl.minutesFromMidnight,
          screenName: tpl.screenName,
          language: movieDoc.language || "Hindi",
          format,
          seatTiers: [
            {
              category: "PREMIUM",
              label: "Premium (Recliner / Best View)",
              priceInr: Math.max(150, tpl.premiumPrice + priceBoost)
            },
            {
              category: "STANDARD",
              label: "Executive Standard",
              priceInr: Math.max(100, tpl.standardPrice + priceBoost)
            }
          ],
          convenienceFeePerTicketInr: 20,
          totalSeats: 94,
          status: "OPEN"
        });
      }
    }
  }

  const plannedCodes = plannedShowPayloads.map((p) => p.showCode);
  let showDocs = await MovieShow.find({ showCode: { $in: plannedCodes } }).lean();
  const existingCodeSet = new Set(showDocs.map((s) => s.showCode));
  const missingShows = plannedShowPayloads.filter((p) => !existingCodeSet.has(p.showCode));

  if (missingShows.length > 0) {
    await MovieShow.bulkWrite(
      missingShows.map((doc) => ({
        updateOne: {
          filter: { showCode: doc.showCode },
          update: { $setOnInsert: doc },
          upsert: true
        }
      })),
      { ordered: false }
    );
    showDocs = await MovieShow.find({ showCode: { $in: plannedCodes } }).lean();
  }

  const showIds = showDocs.map((s) => s._id);
  const showsWithSeats = new Set(
    (
      await MovieSeat.distinct("showId", {
        showId: { $in: showIds },
        isLabDisposable: { $ne: true }
      })
    ).map((id) => String(id))
  );

  const missingSeatDocs = [];
  for (const showDoc of showDocs) {
    if (!showsWithSeats.has(String(showDoc._id))) {
      missingSeatDocs.push(...buildSeatTemplatesForShow(showDoc, { withDemoOccupied: true }));
    }
  }

  if (missingSeatDocs.length > 0) {
    await MovieSeat.insertMany(missingSeatDocs, { ordered: false }).catch((err) => {
      if (err?.code !== 11000) throw err;
    });
  }

  return showDocs;
}

/**
 * Full idempotent movie seed invoked during `npm run seed` and test setups.
 * Never overwrites existing bookings, held seats, or booked seats.
 */
async function seedMoviesAndCinemas({ seedShowCities = ["Nagpur"], moviesLimitForShows = 4 } = {}) {
  let cinemasCreated = 0;
  let moviesCreated = 0;
  let showsCreated = 0;
  let seatsInserted = 0;

  const cinemaBulkRes = await Cinema.bulkWrite(
    DEMO_CINEMAS.map((cinemaDef) => ({
      updateOne: {
        filter: { slug: cinemaDef.slug },
        update: { $setOnInsert: cinemaDef },
        upsert: true
      }
    })),
    { ordered: false }
  );
  cinemasCreated = cinemaBulkRes.upsertedCount || 0;

  const seededMovies = [];
  for (const item of DEMO_FALLBACK_MOVIES) {
    const { palette, symbol, ...cleanMovie } = item;
    const before = await Movie.findOne({ slug: cleanMovie.slug });
    if (!before) {
      const created = await Movie.create(cleanMovie);
      moviesCreated += 1;
      seededMovies.push(created);
    } else {
      // Clear legacy artificial SVG fallback artwork paths while preserving any real TMDB posters
      if (
        before.source === "LOCAL_FALLBACK" &&
        (String(before.posterUrl || "").startsWith("/posters/") ||
          String(before.backdropUrl || "").startsWith("/posters/"))
      ) {
        before.posterUrl = cleanMovie.posterUrl;
        before.backdropUrl = cleanMovie.backdropUrl;
        await before.save();
      }
      seededMovies.push(before);
    }
  }

  // Eagerly seed Nagpur showtimes & seats for the top featured + popular movies so initial UX & load feel instant;
  // any remaining movie also hydrates its shows on demand via `ensureShowsForMovie()`.
  const initialShowMovies = seededMovies.slice(0, moviesLimitForShows);
  for (const city of seedShowCities) {
    for (const movie of initialShowMovies) {
      const beforeShowCount = await MovieShow.countDocuments({ movieId: movie._id, city });
      if (beforeShowCount === 0) {
        const createdShows = await ensureShowsForMovie(movie, { city });
        showsCreated += createdShows.length;
        seatsInserted += createdShows.length * 94;
      }
    }
  }

  return {
    cinemasCreated,
    moviesCreated,
    showsCreated,
    seatsInserted
  };
}

module.exports = {
  seedMoviesAndCinemas,
  ensureShowsForMovie,
  buildSeatTemplatesForShow,
  getIsoDateOffset
};
