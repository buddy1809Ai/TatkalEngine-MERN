const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const optionalAuthMiddleware = require("../middleware/optionalAuthMiddleware");
const { createSlidingWindowRateLimiter } = require("../middleware/rateLimiter");
const movieController = require("../controllers/movieController");

const router = express.Router();
const bookingWriteRateLimiter = createSlidingWindowRateLimiter();

// Static & authenticated subroutes registered cleanly before dynamic `/:slug`
router.get("/", movieController.listMovies);
router.get("/cinemas", movieController.listCinemas);

router.get("/bookings/my", authMiddleware, movieController.getMyMovieBookings);
router.get("/bookings/ref/:ref", authMiddleware, movieController.getMovieBookingByReference);
router.post("/bookings/:bookingId/cancel", authMiddleware, bookingWriteRateLimiter, movieController.cancelMovieBooking);

router.get("/holds/:holdToken", authMiddleware, movieController.getHoldSummary);
router.post("/confirm", authMiddleware, bookingWriteRateLimiter, movieController.confirmMovieBooking);

router.get("/shows/:showId/seats", optionalAuthMiddleware, movieController.getShowSeats);
router.post("/shows/:showId/hold", authMiddleware, bookingWriteRateLimiter, movieController.holdShowSeats);

router.get("/:slug/images", movieController.getMovieImages);
router.get("/:slug/showtimes", movieController.getMovieDetails);
router.get("/:slug", movieController.getMovieDetails);

module.exports = router;
