const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const optionalAuthMiddleware = require("../middleware/optionalAuthMiddleware");
const { createSlidingWindowRateLimiter } = require("../middleware/rateLimiter");
const bookingController = require("../controllers/bookingController");

const router = express.Router();
const bookingWriteRateLimiter = createSlidingWindowRateLimiter();

router.post("/hold", authMiddleware, bookingWriteRateLimiter, bookingController.holdInventory);
router.post("/confirm", authMiddleware, bookingWriteRateLimiter, bookingController.confirmBooking);
router.post("/waitlist", authMiddleware, bookingWriteRateLimiter, bookingController.joinWaitlist);

router.get("/my", authMiddleware, bookingController.getMyBookings);
router.get("/pnr/:pnr", optionalAuthMiddleware, bookingController.getBookingByPnr);
router.post("/:bookingId/cancel", authMiddleware, bookingWriteRateLimiter, bookingController.cancelBooking);

module.exports = router;
