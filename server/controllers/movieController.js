const asyncHandler = require("../utils/asyncHandler");
const movieCatalogService = require("../services/movieCatalogService");
const movieBookingService = require("../services/movieBookingService");

const listMovies = asyncHandler(async (req, res) => {
  const { category, language, genre, city, search, page, limit } = req.query || {};
  const result = await movieCatalogService.listMovies({
    category,
    language,
    genre,
    city,
    search,
    page,
    limit
  });

  res.status(200).json({
    success: true,
    ...result
  });
});

const getMovieImages = asyncHandler(async (req, res) => {
  const { slug } = req.params;
  const result = await movieCatalogService.getMovieImages({ slug });
  res.status(200).json({
    success: true,
    ...result
  });
});

const listCinemas = asyncHandler(async (req, res) => {
  const { city } = req.query || {};
  const cinemas = await movieCatalogService.listCinemas({ city });
  res.status(200).json({
    success: true,
    count: cinemas.length,
    cinemas
  });
});

const getMovieDetails = asyncHandler(async (req, res) => {
  const { slug } = req.params;
  const { city, dateIso } = req.query || {};
  const result = await movieCatalogService.getMovieDetailsAndShowtimes({
    slug,
    city,
    dateIso
  });

  res.status(200).json({
    success: true,
    ...result
  });
});

const getShowSeats = asyncHandler(async (req, res) => {
  const { showId } = req.params;
  const result = await movieBookingService.getShowSeats({
    showId,
    currentUser: req.user || null
  });

  res.status(200).json({
    success: true,
    ...result
  });
});

const holdShowSeats = asyncHandler(async (req, res) => {
  const { showId } = req.params;
  const { seatIds } = req.body || {};
  const io = req.app.get("io") || null;

  const holdResult = await movieBookingService.acquireMovieSeatHold({
    showId,
    seatIds,
    user: req.user,
    io
  });

  res.status(201).json({
    success: true,
    ...holdResult
  });
});

const getHoldSummary = asyncHandler(async (req, res) => {
  const { holdToken } = req.params;
  const io = req.app.get("io") || null;
  const summary = await movieBookingService.getMovieHoldSummary({
    holdToken,
    user: req.user,
    io
  });

  res.status(200).json({
    success: true,
    ...summary
  });
});

const confirmMovieBooking = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const idempotencyKey = req.get("Idempotency-Key") || body.idempotencyKey;
  const io = req.app.get("io") || null;

  const result = await movieBookingService.confirmMovieBooking({
    holdToken: body.holdToken,
    paymentMethod: body.paymentMethod,
    idempotencyKey,
    extraBody: body,
    user: req.user,
    io
  });

  res.status(result.idempotentReplay ? 200 : 201).json({
    success: true,
    idempotentReplay: result.idempotentReplay,
    bookingReference: result.booking.bookingReference,
    booking: result.booking
  });
});

const getMyMovieBookings = asyncHandler(async (req, res) => {
  const bookings = await movieBookingService.getMyMovieBookings({ user: req.user });
  res.status(200).json({
    success: true,
    count: bookings.length,
    bookings
  });
});

const getMovieBookingByReference = asyncHandler(async (req, res) => {
  const { ref } = req.params;
  const booking = await movieBookingService.getMovieBookingByReference({
    bookingReference: ref,
    user: req.user
  });

  res.status(200).json({
    success: true,
    booking
  });
});

const cancelMovieBooking = asyncHandler(async (req, res) => {
  const { bookingId } = req.params;
  const io = req.app.get("io") || null;
  const result = await movieBookingService.cancelMovieBooking({
    bookingId,
    user: req.user,
    io
  });

  res.status(200).json({
    success: true,
    ...result
  });
});

module.exports = {
  listMovies,
  listCinemas,
  getMovieDetails,
  getMovieImages,
  getShowSeats,
  holdShowSeats,
  getHoldSummary,
  confirmMovieBooking,
  getMyMovieBookings,
  getMovieBookingByReference,
  cancelMovieBooking
};
