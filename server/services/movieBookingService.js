const crypto = require("node:crypto");
const mongoose = require("mongoose");
const Movie = require("../models/Movie");
const Cinema = require("../models/Cinema");
const MovieShow = require("../models/MovieShow");
const MovieSeat = require("../models/MovieSeat");
const MovieBooking = require("../models/MovieBooking");
const { createHttpError } = require("../middleware/errorHandler");
const { runWithOptionalTransaction } = require("../utils/dbTransaction");
const {
  assertValidObjectId,
  validateAndNormalizeUnitIds,
  validateHoldToken,
  validateIdempotencyKey,
  validatePaymentMethod
} = require("../utils/validators");
const { recordTelemetrySafe } = require("../utils/telemetry");
const paymentService = require("./paymentService");
const { getHoldDurationSeconds } = require("./inventoryService");

function generateMovieBookingRef() {
  const digits = String(crypto.randomInt(100000, 999999));
  return `TE-MV-${digits}`;
}

function computeMovieIdempotencyHash({ holdToken, paymentMethod }) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify({ module: "MOVIE", holdToken, paymentMethod }))
    .digest("hex");
}

function emitMovieShowEvent(io, showId, eventName, { showCode = "", seatCode = "", category = "", status = "" }) {
  if (!io || !showId) return;
  io.to(`movie-show:${String(showId)}`).emit(eventName, {
    showId: String(showId),
    showCode: String(showCode || ""),
    seatCode: seatCode ? String(seatCode) : null,
    category: String(category || ""),
    status: String(status || ""),
    timestamp: new Date().toISOString()
  });
}

function serializeMovieSeat(seat, currentUserId = null, now = new Date()) {
  const isExpiredHold =
    seat.status === "HELD" && seat.holdExpiresAt && new Date(seat.holdExpiresAt) <= now;
  const effectiveStatus = isExpiredHold ? "AVAILABLE" : seat.status;
  const heldByMe = Boolean(
    effectiveStatus === "HELD" &&
      currentUserId &&
      seat.heldBy &&
      String(seat.heldBy) === String(currentUserId)
  );

  return {
    id: String(seat._id),
    seatCode: seat.seatCode,
    rowLabel: seat.rowLabel,
    colNumber: seat.colNumber,
    category: seat.category,
    priceInr: seat.priceInr,
    status: effectiveStatus,
    heldByCurrentUser: heldByMe,
    holdExpiresAt: heldByMe ? seat.holdExpiresAt : null
  };
}

function serializeMovieBooking(booking) {
  return {
    id: String(booking._id),
    bookingReference: booking.bookingReference,
    movieId: String(booking.movieId),
    movieSlug: booking.movieSlug,
    movieTitle: booking.movieTitle,
    posterUrl: booking.posterUrl || "",
    backdropUrl: booking.backdropUrl || "",
    cinemaId: String(booking.cinemaId),
    cinemaName: booking.cinemaName,
    cinemaArea: booking.cinemaArea || "",
    city: booking.city || "Nagpur",
    showId: String(booking.showId),
    dateIso: booking.dateIso,
    showtime: booking.showtime,
    language: booking.language,
    format: booking.format,
    screenName: booking.screenName,
    seatCodes: booking.seatCodes || [],
    seatCategories: booking.seatCategories || [],
    seatCount: booking.seatCount || booking.seatCodes?.length || 1,
    ticketSubtotalInr: booking.ticketSubtotalInr,
    convenienceFeeInr: booking.convenienceFeeInr,
    totalAmountInr: booking.totalAmountInr,
    bookingStatus: booking.bookingStatus,
    paymentStatus: booking.paymentStatus,
    paymentMethod: booking.paymentMethod ?? null,
    paymentRef: booking.paymentRef ?? null,
    paymentModeLabel: booking.paymentModeLabel || "SIMULATED_DEMO",
    paidAt: booking.paidAt ?? null,
    cancelledAt: booking.cancelledAt ?? null,
    createdAt: booking.createdAt
  };
}

async function releaseMovieSeatsByHoldToken(showId, holdToken, heldBy) {
  if (!holdToken || !heldBy) return 0;
  const filter = {
    status: "HELD",
    holdToken,
    heldBy
  };
  if (showId) filter.showId = showId;

  const res = await MovieSeat.updateMany(filter, {
    $set: {
      status: "AVAILABLE",
      heldBy: null,
      heldByName: null,
      holdToken: null,
      holdExpiresAt: null
    },
    $inc: { version: 1 }
  });
  return res.modifiedCount || 0;
}

async function expireMovieHoldLazily({ holdToken, userId = null, io = null, now = new Date() }) {
  const filter = {
    holdToken,
    status: "HELD",
    holdExpiresAt: { $lte: now }
  };
  if (userId) filter.heldBy = userId;

  const expiredSeats = await MovieSeat.find(filter).lean();
  if (expiredSeats.length === 0) return 0;

  let released = 0;
  for (const seat of expiredSeats) {
    const updated = await MovieSeat.findOneAndUpdate(
      { _id: seat._id, status: "HELD", holdExpiresAt: { $lte: now } },
      {
        $set: {
          status: "AVAILABLE",
          heldBy: null,
          heldByName: null,
          holdToken: null,
          holdExpiresAt: null
        },
        $inc: { version: 1 }
      },
      { new: true }
    );
    if (updated) {
      released += 1;
      emitMovieShowEvent(io, updated.showId, "movie-hold-expired", {
        seatCode: updated.seatCode,
        category: updated.category,
        status: "AVAILABLE"
      });
      emitMovieShowEvent(io, updated.showId, "movie-seat-released", {
        seatCode: updated.seatCode,
        category: updated.category,
        status: "AVAILABLE"
      });
    }
  }
  return released;
}

async function getShowSeats({ showId, currentUser = null, now = new Date() }) {
  const cleanShowId = assertValidObjectId(showId, "showId");
  const show = await MovieShow.findById(cleanShowId).lean();
  if (!show) {
    throw createHttpError(404, "Movie show not found.", "SHOW_NOT_FOUND");
  }

  const [movie, cinema, rawSeats] = await Promise.all([
    Movie.findById(show.movieId).lean(),
    Cinema.findById(show.cinemaId).lean(),
    MovieSeat.find({ showId: show._id, isLabDisposable: { $ne: true } })
      .sort({ rowLabel: 1, colNumber: 1 })
      .lean()
  ]);

  const seats = rawSeats.map((s) => serializeMovieSeat(s, currentUser?._id, now));
  const availableCount = seats.filter((s) => s.status === "AVAILABLE").length;
  const heldCount = seats.filter((s) => s.status === "HELD").length;
  const bookedCount = seats.filter((s) => s.status === "BOOKED").length;

  return {
    show: {
      id: String(show._id),
      showCode: show.showCode,
      dateIso: show.dateIso,
      showtime: show.showtime,
      screenName: show.screenName,
      language: show.language,
      format: show.format,
      seatTiers: show.seatTiers || [],
      convenienceFeePerTicketInr: show.convenienceFeePerTicketInr ?? 20,
      totalSeats: seats.length,
      availableSeats: availableCount,
      heldSeats: heldCount,
      bookedSeats: bookedCount
    },
    movie: movie
      ? {
          id: String(movie._id),
          slug: movie.slug,
          title: movie.title,
          posterUrl: movie.posterUrl,
          backdropUrl: movie.backdropUrl,
          durationLabel: movie.durationLabel,
          rating: movie.rating,
          genres: movie.genres || [],
          language: movie.language,
          certification: movie.certification
        }
      : null,
    cinema: cinema
      ? {
          id: String(cinema._id),
          slug: cinema.slug,
          name: cinema.name,
          city: cinema.city,
          areaAddress: cinema.areaAddress,
          amenities: cinema.amenities || []
        }
      : null,
    seats
  };
}

async function acquireMovieSeatHold({
  showId,
  seatIds,
  user,
  io = null,
  now = new Date(),
  holdDurationSeconds = null
}) {
  const startedAt = performance.now();
  const cleanShowId = assertValidObjectId(showId, "showId");
  const show = await MovieShow.findById(cleanShowId).lean();
  if (!show) {
    throw createHttpError(404, "Movie show not found.", "SHOW_NOT_FOUND");
  }

  const normalizedSeatIds = validateAndNormalizeUnitIds(seatIds);
  const matchingSeats = await MovieSeat.find({ _id: { $in: normalizedSeatIds } })
    .select("_id showId seatCode isLabDisposable labRunId")
    .lean();

  if (matchingSeats.length !== normalizedSeatIds.length) {
    throw createHttpError(404, "One or more selected seats do not exist.", "SEAT_NOT_FOUND");
  }

  if (matchingSeats.some((s) => String(s.showId) !== String(show._id))) {
    throw createHttpError(
      400,
      "All selected seats must belong to the requested show.",
      "SEAT_SHOW_MISMATCH"
    );
  }

  const isLabTelemetry = matchingSeats.every((s) => Boolean(s.isLabDisposable));
  const labRunId = isLabTelemetry ? matchingSeats[0]?.labRunId || null : null;

  const durationSec = Math.max(1, Number(holdDurationSeconds ?? getHoldDurationSeconds()));
  const holdExpiresAt = new Date(now.getTime() + durationSec * 1000);
  const holdToken = `MHLD-${crypto.randomBytes(12).toString("hex")}`;

  let acquiredSeats = [];

  try {
    if (normalizedSeatIds.length === 1) {
      const updated = await MovieSeat.findOneAndUpdate(
        {
          _id: normalizedSeatIds[0],
          showId: show._id,
          $or: [
            { status: "AVAILABLE" },
            { status: "HELD", holdExpiresAt: { $lte: now } }
          ]
        },
        {
          $set: {
            status: "HELD",
            heldBy: user._id,
            heldByName: user.name,
            holdToken,
            holdExpiresAt
          },
          $inc: { version: 1 }
        },
        { new: true }
      );

      if (!updated) {
        throw createHttpError(
          409,
          "One or more selected seats were just locked or booked by another patron.",
          "SEAT_UNAVAILABLE"
        );
      }

      acquiredSeats = [updated];
    } else {
      const txOut = await runWithOptionalTransaction(async (session) => {
        const locked = [];
        try {
          for (const seatId of normalizedSeatIds) {
            const updated = await MovieSeat.findOneAndUpdate(
              {
                _id: seatId,
                showId: show._id,
                $or: [
                  { status: "AVAILABLE" },
                  { status: "HELD", holdExpiresAt: { $lte: now } }
                ]
              },
              {
                $set: {
                  status: "HELD",
                  heldBy: user._id,
                  heldByName: user.name,
                  holdToken,
                  holdExpiresAt
                },
                $inc: { version: 1 }
              },
              { new: true, ...(session ? { session } : {}) }
            );

            if (!updated) {
              throw createHttpError(
                409,
                "One or more selected seats were just locked or booked by another patron.",
                "SEAT_UNAVAILABLE"
              );
            }

            locked.push(updated);
          }
          return locked;
        } catch (innerErr) {
          if (!session && locked.length > 0) {
            await releaseMovieSeatsByHoldToken(show._id, holdToken, user._id);
          }
          throw innerErr;
        }
      });

      acquiredSeats = txOut.result;
    }
  } catch (err) {
    const telemetryEntry = {
      action: "MOVIE_HOLD_CONFLICT",
      unitCode: matchingSeats.map((s) => s.seatCode).join(","),
      actorName: user.name,
      statusCode: err.statusCode || 409,
      latencyMs: Number((performance.now() - startedAt).toFixed(2)),
      detail: err.message,
      isLabTelemetry,
      labRunId
    };
    if (isLabTelemetry) {
      setImmediate(() => {
        recordTelemetrySafe(telemetryEntry);
      });
    } else {
      await recordTelemetrySafe(telemetryEntry);
    }
    throw err;
  }

  const sortedSeats = [...acquiredSeats].sort((a, b) => a.seatCode.localeCompare(b.seatCode));
  const ticketSubtotalInr = sortedSeats.reduce((sum, s) => sum + Number(s.priceInr || 0), 0);
  const feePerSeat = Number(show.convenienceFeePerTicketInr ?? 20);
  const convenienceFeeInr = sortedSeats.length * feePerSeat;
  const totalAmountInr = ticketSubtotalInr + convenienceFeeInr;

  const [movie, cinema] = await Promise.all([
    Movie.findById(show.movieId).lean(),
    Cinema.findById(show.cinemaId).lean()
  ]);

  for (const seat of sortedSeats) {
    emitMovieShowEvent(io, show._id, "movie-seat-held", {
      showCode: show.showCode,
      seatCode: seat.seatCode,
      category: seat.category,
      status: "HELD"
    });
  }

  await recordTelemetrySafe({
    action: "MOVIE_HOLD_ACQUIRED",
    unitCode: sortedSeats.map((s) => s.seatCode).join(","),
    actorName: user.name,
    statusCode: 201,
    latencyMs: Number((performance.now() - startedAt).toFixed(2)),
    detail: `Held ${sortedSeats.length} seat(s) for ${show.showCode} (${durationSec}s)`,
    isLabTelemetry,
    labRunId
  });

  return {
    holdToken,
    holdExpiresAt: holdExpiresAt.toISOString(),
    remainingSeconds: durationSec,
    show: {
      id: String(show._id),
      showCode: show.showCode,
      dateIso: show.dateIso,
      showtime: show.showtime,
      screenName: show.screenName,
      language: show.language,
      format: show.format,
      convenienceFeePerTicketInr: feePerSeat
    },
    movie: movie
      ? {
          id: String(movie._id),
          slug: movie.slug,
          title: movie.title,
          posterUrl: movie.posterUrl || "",
          backdropUrl: movie.backdropUrl || "",
          durationLabel: movie.durationLabel,
          language: movie.language,
          certification: movie.certification
        }
      : null,
    cinema: cinema
      ? {
          id: String(cinema._id),
          slug: cinema.slug,
          name: cinema.name,
          areaAddress: cinema.areaAddress,
          city: cinema.city
        }
      : null,
    seats: sortedSeats.map((s) => serializeMovieSeat(s, user._id, now)),
    ticketSubtotalInr,
    convenienceFeeInr,
    totalAmountInr
  };
}

async function getMovieHoldSummary({ holdToken, user, io = null, now = new Date() }) {
  const cleanHoldToken = validateHoldToken(holdToken);
  const heldSeats = await MovieSeat.find({ holdToken: cleanHoldToken })
    .sort({ seatCode: 1 })
    .lean();

  if (heldSeats.length === 0) {
    throw createHttpError(404, "Movie seat hold not found or already completed.", "HOLD_NOT_FOUND");
  }

  if (heldSeats.some((s) => String(s.heldBy) !== String(user._id))) {
    throw createHttpError(403, "You are not authorized to access another user's seat hold.", "HOLD_OWNERSHIP_MISMATCH");
  }

  if (heldSeats.some((s) => s.status !== "HELD" || !s.holdExpiresAt || new Date(s.holdExpiresAt) <= now)) {
    await expireMovieHoldLazily({ holdToken: cleanHoldToken, userId: user._id, io, now });
    throw createHttpError(409, "Your held seats have expired. Please select seats again.", "HOLD_EXPIRED");
  }

  const show = await MovieShow.findById(heldSeats[0].showId).lean();
  if (!show) {
    throw createHttpError(404, "Movie show no longer exists.", "SHOW_NOT_FOUND");
  }

  const [movie, cinema] = await Promise.all([
    Movie.findById(show.movieId).lean(),
    Cinema.findById(show.cinemaId).lean()
  ]);

  const ticketSubtotalInr = heldSeats.reduce((sum, s) => sum + Number(s.priceInr || 0), 0);
  const feePerSeat = Number(show.convenienceFeePerTicketInr ?? 20);
  const convenienceFeeInr = heldSeats.length * feePerSeat;
  const totalAmountInr = ticketSubtotalInr + convenienceFeeInr;
  const remainingSeconds = Math.max(
    0,
    Math.ceil((new Date(heldSeats[0].holdExpiresAt).getTime() - now.getTime()) / 1000)
  );

  return {
    holdToken: cleanHoldToken,
    holdExpiresAt: heldSeats[0].holdExpiresAt,
    remainingSeconds,
    show: {
      id: String(show._id),
      showCode: show.showCode,
      dateIso: show.dateIso,
      showtime: show.showtime,
      screenName: show.screenName,
      language: show.language,
      format: show.format,
      convenienceFeePerTicketInr: feePerSeat
    },
    movie: movie
      ? {
          id: String(movie._id),
          slug: movie.slug,
          title: movie.title,
          posterUrl: movie.posterUrl || "",
          backdropUrl: movie.backdropUrl || "",
          durationLabel: movie.durationLabel,
          language: movie.language,
          certification: movie.certification
        }
      : null,
    cinema: cinema
      ? {
          id: String(cinema._id),
          slug: cinema.slug,
          name: cinema.name,
          areaAddress: cinema.areaAddress,
          city: cinema.city
        }
      : null,
    seats: heldSeats.map((s) => serializeMovieSeat(s, user._id, now)),
    ticketSubtotalInr,
    convenienceFeeInr,
    totalAmountInr
  };
}

async function resolveMovieBookingReplay(userId, cleanKey, requestHash) {
  const existing = await MovieBooking.findOne({ userId, idempotencyKey: cleanKey }).lean();
  if (!existing) return null;

  if (existing.idempotencyRequestHash && existing.idempotencyRequestHash !== requestHash) {
    throw createHttpError(
      409,
      "Idempotency-Key was already used for a different movie booking payload.",
      "IDEMPOTENCY_KEY_CONFLICT"
    );
  }

  return {
    idempotentReplay: true,
    booking: serializeMovieBooking(existing)
  };
}

async function confirmMovieBooking({
  holdToken,
  paymentMethod,
  idempotencyKey,
  extraBody = {},
  user,
  io = null,
  now: nowOverride = null
}) {
  const now = nowOverride || new Date();
  const startedAt = performance.now();
  const cleanKey = validateIdempotencyKey(idempotencyKey);
  const cleanHoldToken = validateHoldToken(holdToken);
  const cleanMethod = validatePaymentMethod(paymentMethod);
  const requestHash = computeMovieIdempotencyHash({
    holdToken: cleanHoldToken,
    paymentMethod: cleanMethod
  });

  const immediateReplay = await resolveMovieBookingReplay(user._id, cleanKey, requestHash);
  if (immediateReplay) {
    return immediateReplay;
  }

  const heldSeats = await MovieSeat.find({ holdToken: cleanHoldToken })
    .sort({ seatCode: 1 })
    .lean();

  if (heldSeats.length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    const concurrentReplay = await resolveMovieBookingReplay(user._id, cleanKey, requestHash);
    if (concurrentReplay) {
      return concurrentReplay;
    }
    throw createHttpError(
      404,
      "Seat hold not found, expired, or already completed.",
      "HOLD_NOT_FOUND"
    );
  }

  if (heldSeats.some((s) => String(s.heldBy) !== String(user._id))) {
    throw createHttpError(403, "You are not authorized to confirm another user's seat hold.", "HOLD_OWNERSHIP_MISMATCH");
  }

  if (heldSeats.some((s) => s.status !== "HELD" || !s.holdExpiresAt || new Date(s.holdExpiresAt) <= now)) {
    await expireMovieHoldLazily({ holdToken: cleanHoldToken, userId: user._id, io, now });
    throw createHttpError(
      409,
      "Your seat hold has expired. Please select seats again before checkout.",
      "HOLD_EXPIRED"
    );
  }

  const show = await MovieShow.findById(heldSeats[0].showId).lean();
  if (!show) {
    throw createHttpError(404, "Show for held seats no longer exists.", "SHOW_NOT_FOUND");
  }

  const [movie, cinema] = await Promise.all([
    Movie.findById(show.movieId).lean(),
    Cinema.findById(show.cinemaId).lean()
  ]);

  if (!movie || !cinema) {
    throw createHttpError(404, "Movie or cinema metadata not found.", "MOVIE_OR_CINEMA_NOT_FOUND");
  }

  // Authoritative server price computation (never trust client amounts)
  const ticketSubtotalInr = heldSeats.reduce((sum, s) => sum + Number(s.priceInr || 0), 0);
  const feePerTicket = Number(show.convenienceFeePerTicketInr ?? 20);
  const convenienceFeeInr = heldSeats.length * feePerTicket;
  const totalAmountInr = ticketSubtotalInr + convenienceFeeInr;

  const payment = paymentService.processSimulatedPayment({
    paymentMethod: cleanMethod,
    amountInr: totalAmountInr,
    simulateFailure: Boolean(extraBody?.simulateFailure),
    simulateOutcome: extraBody?.simulateOutcome,
    extraPayload: extraBody
  });

  if (payment.paymentStatus === "FAILED") {
    await recordTelemetrySafe({
      action: "MOVIE_PAYMENT_FAILED",
      unitCode: heldSeats.map((s) => s.seatCode).join(","),
      actorName: user.name,
      statusCode: 402,
      latencyMs: Number((performance.now() - startedAt).toFixed(2)),
      detail: `Simulated ${cleanMethod} payment failed for ${show.showCode}`
    });

    const payErr = createHttpError(
      402,
      "Simulated demo payment failed. Your held seats were not booked; retry or choose another method.",
      "PAYMENT_FAILED"
    );
    payErr.paymentStatus = "FAILED";
    throw payErr;
  }

  const heldSeatIds = heldSeats.map((s) => s._id);
  let createdBooking = null;

  try {
    const txOut = await runWithOptionalTransaction(async (session) => {
      const bookingId = new mongoose.Types.ObjectId();

      const confirmNow = nowOverride || new Date();
      const updateRes = await MovieSeat.updateMany(
        {
          _id: { $in: heldSeatIds },
          showId: show._id,
          status: "HELD",
          heldBy: user._id,
          holdToken: cleanHoldToken,
          holdExpiresAt: { $gt: confirmNow }
        },
        {
          $set: {
            status: "BOOKED",
            bookedBy: user._id,
            bookedByName: user.name,
            bookingId,
            heldBy: null,
            heldByName: null,
            holdToken: null,
            holdExpiresAt: null
          },
          $inc: { version: 1 }
        },
        session ? { session } : {}
      );

      if ((updateRes.modifiedCount || 0) !== heldSeatIds.length) {
        if (!session && (updateRes.modifiedCount || 0) > 0) {
          await MovieSeat.updateMany(
            { _id: { $in: heldSeatIds }, bookingId, bookedBy: user._id, status: "BOOKED" },
            {
              $set: {
                status: "AVAILABLE",
                bookedBy: null,
                bookedByName: null,
                bookingId: null
              },
              $inc: { version: 1 }
            }
          );
        }
        throw createHttpError(
          409,
          "Seat hold expired or changed state before confirmation could complete.",
          "HOLD_CONFLICT_OR_EXPIRED"
        );
      }

      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          const docs = await MovieBooking.create(
            [
              {
                _id: bookingId,
                bookingReference: generateMovieBookingRef(),
                userId: user._id,
                userName: user.name,
                movieId: movie._id,
                movieSlug: movie.slug,
                movieTitle: movie.title,
                posterUrl: movie.posterUrl || "",
                backdropUrl: movie.backdropUrl || "",
                cinemaId: cinema._id,
                cinemaName: cinema.name,
                cinemaArea: cinema.areaAddress || "",
                city: cinema.city,
                showId: show._id,
                dateIso: show.dateIso,
                showtime: show.showtime,
                language: show.language,
                format: show.format,
                screenName: show.screenName,
                seatIds: heldSeatIds,
                seatCodes: heldSeats.map((s) => s.seatCode),
                seatCategories: Array.from(new Set(heldSeats.map((s) => s.category))),
                seatCount: heldSeats.length,
                ticketSubtotalInr,
                convenienceFeeInr,
                totalAmountInr,
                bookingStatus: "CONFIRMED",
                paymentStatus: payment.paymentStatus,
                paymentMethod: payment.paymentMethod,
                paymentRef: payment.paymentRef,
                paymentModeLabel: payment.paymentModeLabel,
                paidAt: payment.paidAt,
                holdToken: cleanHoldToken,
                idempotencyKey: cleanKey,
                idempotencyRequestHash: requestHash
              }
            ],
            session ? { session } : {}
          );
          return docs[0];
        } catch (err) {
          if (err.code === 11000 && err.keyPattern?.bookingReference && attempt < 3) {
            continue;
          }
          if (!session) {
            await MovieSeat.updateMany(
              { _id: { $in: heldSeatIds }, bookingId, bookedBy: user._id, status: "BOOKED" },
              {
                $set: {
                  status: "AVAILABLE",
                  bookedBy: null,
                  bookedByName: null,
                  bookingId: null
                },
                $inc: { version: 1 }
              }
            );
          }
          throw err;
        }
      }
      throw createHttpError(500, "Failed to allocate unique movie booking reference.", "REF_ALLOCATION_FAILED");
    });

    createdBooking = txOut.result;
  } catch (err) {
    if (err.code === 11000 || err.code === "HOLD_CONFLICT_OR_EXPIRED") {
      await new Promise((resolve) => setTimeout(resolve, 25));
      const raceReplay = await resolveMovieBookingReplay(user._id, cleanKey, requestHash);
      if (raceReplay) {
        return raceReplay;
      }
    }
    throw err;
  }

  for (const seat of heldSeats) {
    emitMovieShowEvent(io, show._id, "movie-seat-booked", {
      showCode: show.showCode,
      seatCode: seat.seatCode,
      category: seat.category,
      status: "BOOKED"
    });
  }

  await recordTelemetrySafe({
    action: "MOVIE_BOOKING_CONFIRMED",
    unitCode: createdBooking.seatCodes.join(","),
    actorName: user.name,
    statusCode: 201,
    latencyMs: Number((performance.now() - startedAt).toFixed(2)),
    detail: `Confirmed ${createdBooking.bookingReference} (${createdBooking.movieTitle}) via ${cleanMethod} (${createdBooking.totalAmountInr} INR)`
  });

  return {
    idempotentReplay: false,
    booking: serializeMovieBooking(createdBooking)
  };
}

async function getMyMovieBookings({ user }) {
  const bookings = await MovieBooking.find({ userId: user._id })
    .sort({ createdAt: -1 })
    .lean();
  return bookings.map(serializeMovieBooking);
}

async function getMovieBookingByReference({ bookingReference, user }) {
  const cleanRef = String(bookingReference || "").trim().toUpperCase();
  if (!/^TE-MV-[A-Z0-9]{4,12}$/.test(cleanRef)) {
    throw createHttpError(400, "Invalid movie booking reference format.", "INVALID_BOOKING_REFERENCE");
  }

  const booking = await MovieBooking.findOne({ bookingReference: cleanRef }).lean();
  if (!booking) {
    throw createHttpError(404, `Movie booking '${cleanRef}' not found.`, "BOOKING_NOT_FOUND");
  }

  if (String(booking.userId) !== String(user._id)) {
    throw createHttpError(403, "You are not authorized to access this booking.", "FORBIDDEN_BOOKING_ACCESS");
  }

  return serializeMovieBooking(booking);
}

async function cancelMovieBooking({ bookingId, user, io = null, now = new Date() }) {
  const startedAt = performance.now();
  const cleanId = assertValidObjectId(bookingId, "bookingId");

  const existing = await MovieBooking.findById(cleanId).lean();
  if (!existing) {
    throw createHttpError(404, "Movie booking not found.", "BOOKING_NOT_FOUND");
  }

  if (String(existing.userId) !== String(user._id)) {
    throw createHttpError(403, "You are not authorized to cancel another user's movie booking.", "FORBIDDEN_BOOKING_ACCESS");
  }

  if (existing.bookingStatus === "CANCELLED") {
    return {
      alreadyCancelled: true,
      releasedSeatCodes: [],
      booking: serializeMovieBooking(existing)
    };
  }

  let updatedBooking = null;
  let releasedSeatCodes = [];

  const txOut = await runWithOptionalTransaction(async (session) => {
    const cancelledDoc = await MovieBooking.findOneAndUpdate(
      {
        _id: existing._id,
        userId: user._id,
        bookingStatus: "CONFIRMED"
      },
      {
        $set: {
          bookingStatus: "CANCELLED",
          paymentStatus: existing.paymentStatus === "SUCCESS" ? "REFUNDED" : existing.paymentStatus,
          cancelledAt: now
        }
      },
      { new: true, ...(session ? { session } : {}) }
    );

    if (!cancelledDoc) {
      return { alreadyCancelled: true, released: [] };
    }

    const filter = {
      showId: existing.showId,
      bookingId: existing._id,
      bookedBy: user._id,
      status: "BOOKED"
    };

    const seatsToRelease = await MovieSeat.find(filter, null, session ? { session } : {})
      .select("_id seatCode category")
      .lean();

    if (seatsToRelease.length > 0) {
      await MovieSeat.updateMany(
        filter,
        {
          $set: {
            status: "AVAILABLE",
            bookedBy: null,
            bookedByName: null,
            bookingId: null
          },
          $inc: { version: 1 }
        },
        session ? { session } : {}
      );
    }

    return { alreadyCancelled: false, booking: cancelledDoc, released: seatsToRelease };
  });

  if (txOut.result.alreadyCancelled) {
    const fresh = await MovieBooking.findById(existing._id).lean();
    return {
      alreadyCancelled: true,
      releasedSeatCodes: [],
      booking: serializeMovieBooking(fresh)
    };
  }

  updatedBooking = txOut.result.booking;
  const releasedSeats = txOut.result.released || [];
  releasedSeatCodes = releasedSeats.map((s) => s.seatCode);

  for (const seat of releasedSeats) {
    emitMovieShowEvent(io, existing.showId, "movie-seat-released", {
      seatCode: seat.seatCode,
      category: seat.category,
      status: "AVAILABLE"
    });
  }

  await recordTelemetrySafe({
    action: "MOVIE_BOOKING_CANCELLED",
    unitCode: releasedSeatCodes.join(","),
    actorName: user.name,
    statusCode: 200,
    latencyMs: Number((performance.now() - startedAt).toFixed(2)),
    detail: `Cancelled ${updatedBooking.bookingReference}; released ${releasedSeatCodes.join(",") || "0 seats"}`
  });

  return {
    alreadyCancelled: false,
    releasedSeatCodes,
    booking: serializeMovieBooking(updatedBooking)
  };
}

module.exports = {
  getShowSeats,
  acquireMovieSeatHold,
  getMovieHoldSummary,
  confirmMovieBooking,
  getMyMovieBookings,
  getMovieBookingByReference,
  cancelMovieBooking,
  releaseMovieSeatsByHoldToken,
  expireMovieHoldLazily,
  emitMovieShowEvent
};
