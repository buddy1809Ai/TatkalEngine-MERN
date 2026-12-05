const mongoose = require("mongoose");
const { PAYMENT_METHODS, PAYMENT_STATUSES } = require("./Booking");

const MOVIE_BOOKING_STATUSES = ["CONFIRMED", "CANCELLED"];

const movieBookingSchema = new mongoose.Schema(
  {
    bookingReference: {
      type: String,
      required: [true, "bookingReference is required"],
      unique: true,
      uppercase: true,
      trim: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "userId is required"]
    },
    userName: {
      type: String,
      default: "",
      trim: true
    },
    movieId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Movie",
      required: [true, "movieId is required"]
    },
    movieSlug: { type: String, required: true, trim: true },
    movieTitle: { type: String, required: true, trim: true },
    posterUrl: { type: String, default: "", trim: true },
    backdropUrl: { type: String, default: "", trim: true },
    cinemaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Cinema",
      required: [true, "cinemaId is required"]
    },
    cinemaName: { type: String, required: true, trim: true },
    cinemaArea: { type: String, default: "", trim: true },
    city: { type: String, default: "Nagpur", trim: true },
    showId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MovieShow",
      required: [true, "showId is required"]
    },
    dateIso: { type: String, required: true, trim: true },
    showtime: { type: String, required: true, trim: true },
    language: { type: String, default: "Hindi", trim: true },
    format: { type: String, default: "2D", trim: true },
    screenName: { type: String, default: "Audi 1", trim: true },
    seatIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "MovieSeat"
      }
    ],
    seatCodes: {
      type: [String],
      default: []
    },
    seatCategories: {
      type: [String],
      default: []
    },
    seatCount: {
      type: Number,
      default: 1,
      min: 1
    },
    ticketSubtotalInr: {
      type: Number,
      required: true,
      min: 0
    },
    convenienceFeeInr: {
      type: Number,
      default: 0,
      min: 0
    },
    totalAmountInr: {
      type: Number,
      required: true,
      min: 0
    },
    bookingStatus: {
      type: String,
      enum: MOVIE_BOOKING_STATUSES,
      default: "CONFIRMED"
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: "SUCCESS"
    },
    paymentMethod: {
      type: String,
      enum: [...PAYMENT_METHODS, null],
      default: null
    },
    paymentRef: {
      type: String,
      default: null,
      trim: true
    },
    paymentModeLabel: {
      type: String,
      default: "SIMULATED_DEMO",
      trim: true
    },
    paidAt: {
      type: Date,
      default: null
    },
    cancelledAt: {
      type: Date,
      default: null
    },
    holdToken: {
      type: String,
      default: null,
      trim: true
    },
    idempotencyKey: {
      type: String,
      trim: true
    },
    idempotencyRequestHash: {
      type: String,
      default: null
    }
  },
  { timestamps: true }
);

movieBookingSchema.index({ userId: 1, createdAt: -1 });
movieBookingSchema.index({ showId: 1, bookingStatus: 1, createdAt: -1 });
movieBookingSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $type: "string" }
    }
  }
);

module.exports = mongoose.model("MovieBooking", movieBookingSchema);
module.exports.MOVIE_BOOKING_STATUSES = MOVIE_BOOKING_STATUSES;
