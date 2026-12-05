const mongoose = require("mongoose");

const cinemaSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: [true, "Cinema slug is required"],
      unique: true,
      lowercase: true,
      trim: true
    },
    name: {
      type: String,
      required: [true, "Cinema name is required"],
      trim: true
    },
    brand: {
      type: String,
      default: "Multiplex",
      trim: true
    },
    city: {
      type: String,
      required: [true, "City is required"],
      trim: true
    },
    areaAddress: {
      type: String,
      default: "",
      trim: true
    },
    distanceKm: {
      type: Number,
      default: 4.5,
      min: 0
    },
    supportedFormats: {
      type: [String],
      default: ["2D"]
    },
    amenities: {
      type: [String],
      default: []
    },
    isDemoRecord: {
      type: Boolean,
      default: true
    }
  },
  { timestamps: true }
);

cinemaSchema.index({ city: 1, distanceKm: 1 });

module.exports = mongoose.model("Cinema", cinemaSchema);
