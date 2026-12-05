const mongoose = require("mongoose");

const SEAT_STATUSES = ["AVAILABLE", "HELD", "BOOKED"];
const SEAT_CATEGORIES = ["PREMIUM", "STANDARD"];

const movieSeatSchema = new mongoose.Schema(
  {
    showId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MovieShow",
      required: [true, "showId is required"]
    },
    movieId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Movie",
      required: [true, "movieId is required"]
    },
    seatCode: {
      type: String,
      required: [true, "seatCode is required"],
      uppercase: true,
      trim: true
    },
    rowLabel: {
      type: String,
      required: [true, "rowLabel is required"],
      uppercase: true,
      trim: true
    },
    colNumber: {
      type: Number,
      required: [true, "colNumber is required"],
      min: 1
    },
    category: {
      type: String,
      enum: SEAT_CATEGORIES,
      default: "STANDARD"
    },
    priceInr: {
      type: Number,
      required: [true, "priceInr is required"],
      min: [0, "priceInr cannot be negative"]
    },
    status: {
      type: String,
      enum: SEAT_STATUSES,
      default: "AVAILABLE"
    },
    heldBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    },
    heldByName: {
      type: String,
      default: null
    },
    holdToken: {
      type: String,
      default: null
    },
    holdExpiresAt: {
      type: Date,
      default: null
    },
    bookedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    },
    bookedByName: {
      type: String,
      default: null
    },
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MovieBooking",
      default: null
    },
    version: {
      type: Number,
      default: 0,
      min: 0
    },
    isLabDisposable: {
      type: Boolean,
      default: false
    },
    labRunId: {
      type: String,
      default: null,
      trim: true
    }
  },
  { timestamps: true }
);

movieSeatSchema.index({ showId: 1, seatCode: 1 }, { unique: true });
movieSeatSchema.index({ showId: 1, status: 1, rowLabel: 1, colNumber: 1 });
// Standard non-TTL index so held seats reclaim lazily or via holdExpiryService rather than deleting documents
movieSeatSchema.index({ holdExpiresAt: 1 });
movieSeatSchema.index({ holdToken: 1 });

module.exports = mongoose.model("MovieSeat", movieSeatSchema);
module.exports.SEAT_STATUSES = SEAT_STATUSES;
module.exports.SEAT_CATEGORIES = SEAT_CATEGORIES;
