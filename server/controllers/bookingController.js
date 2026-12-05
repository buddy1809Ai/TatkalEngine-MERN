const asyncHandler = require("../utils/asyncHandler");
const inventoryService = require("../services/inventoryService");
const bookingService = require("../services/bookingService");
const waitlistService = require("../services/waitlistService");

const holdInventory = asyncHandler(async (req, res) => {
  const { dropSlug, unitIds, passengers } = req.body || {};
  const io = req.app.get("io") || null;

  const hold = await inventoryService.acquireHold({
    dropSlug,
    unitIds,
    passengers,
    user: req.user,
    io
  });

  res.status(201).json({
    success: true,
    ...hold
  });
});

const confirmBooking = asyncHandler(async (req, res) => {
  const { holdToken, paymentMethod, ...extraBody } = req.body || {};
  const idempotencyKey = req.get("Idempotency-Key") || req.headers["idempotency-key"];
  const io = req.app.get("io") || null;

  const result = await bookingService.confirmBooking({
    holdToken,
    paymentMethod,
    idempotencyKey,
    extraBody,
    user: req.user,
    io
  });

  res.status(result.idempotentReplay ? 200 : 201).json({
    success: true,
    idempotentReplay: result.idempotentReplay,
    booking: result.booking,
    pnr: result.booking.pnr
  });
});

const getMyBookings = asyncHandler(async (req, res) => {
  const bookings = await bookingService.getMyBookings({ user: req.user });
  res.status(200).json({
    success: true,
    count: bookings.length,
    bookings
  });
});

const getBookingByPnr = asyncHandler(async (req, res) => {
  const result = await bookingService.getBookingByPnr({
    pnr: req.params.pnr,
    currentUser: req.user || null
  });

  res.status(200).json({
    success: true,
    isOwner: result.isOwner,
    booking: result.booking
  });
});

const cancelBooking = asyncHandler(async (req, res) => {
  const io = req.app.get("io") || null;
  const result = await bookingService.cancelBooking({
    bookingId: req.params.bookingId,
    user: req.user,
    io
  });

  res.status(200).json({
    success: true,
    booking: result.booking,
    releasedUnitCodes: result.releasedUnitCodes,
    promotedCount: result.promotedCount
  });
});

const joinWaitlist = asyncHandler(async (req, res) => {
  const { dropSlug, sectionCode, passengers } = req.body || {};
  const result = await waitlistService.joinWaitlist({
    dropSlug,
    sectionCode,
    passengers,
    user: req.user
  });

  res.status(201).json({
    success: true,
    booking: result.booking,
    pnr: result.booking.pnr,
    waitlistPosition: result.booking.waitlistPosition
  });
});

module.exports = {
  holdInventory,
  confirmBooking,
  getMyBookings,
  getBookingByPnr,
  cancelBooking,
  joinWaitlist
};
