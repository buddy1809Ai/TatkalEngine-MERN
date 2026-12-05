const mongoose = require("mongoose");

const SHOW_STATUSES = ["OPEN", "FILLING_FAST", "SOLD_OUT"];

const seatTierSchema = new mongoose.Schema(
  {
    category: {
      type: String,
      enum: ["PREMIUM", "STANDARD"],
      required: true
    },
    label: { type: String, required: true, trim: true },
    priceInr: { type: Number, required: true, min: 0 }
  },
  { _id: false }
);

const movieShowSchema = new mongoose.Schema(
  {
    showCode: {
      type: String,
      required: [true, "showCode is required"],
      unique: true,
      uppercase: true,
      trim: true
    },
    movieId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Movie",
      required: [true, "movieId is required"]
    },
    movieSlug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true
    },
    cinemaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Cinema",
      required: [true, "cinemaId is required"]
    },
    cinemaSlug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true
    },
    city: {
      type: String,
      required: true,
      trim: true
    },
    dateIso: {
      type: String,
      required: [true, "dateIso is required"],
      trim: true
    },
    showtime: {
      type: String,
      required: [true, "showtime is required"],
      trim: true
    },
    minutesFromMidnight: {
      type: Number,
      default: 0
    },
    screenName: {
      type: String,
      default: "Audi 1",
      trim: true
    },
    language: {
      type: String,
      default: "Hindi",
      trim: true
    },
    format: {
      type: String,
      default: "2D",
      trim: true
    },
    seatTiers: {
      type: [seatTierSchema],
      default: []
    },
    convenienceFeePerTicketInr: {
      type: Number,
      default: 20,
      min: 0
    },
    totalSeats: {
      type: Number,
      default: 0,
      min: 0
    },
    status: {
      type: String,
      enum: SHOW_STATUSES,
      default: "OPEN"
    }
  },
  { timestamps: true }
);

movieShowSchema.index({ movieSlug: 1, city: 1, dateIso: 1, minutesFromMidnight: 1 });
movieShowSchema.index({ movieId: 1, cinemaId: 1, dateIso: 1 });

module.exports = mongoose.model("MovieShow", movieShowSchema);
module.exports.SHOW_STATUSES = SHOW_STATUSES;
