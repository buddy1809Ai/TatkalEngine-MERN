const mongoose = require("mongoose");

const DROP_CATEGORIES = ["EXPRESS_TATKAL"];

const sectionDefinitionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    tierCode: { type: String, required: true, trim: true },
    priceInr: { type: Number, required: true, min: 0 },
    badgeColor: { type: String, default: "#6366f1" }
  },
  { _id: false }
);

const dropEventSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: [true, "Slug is required"],
      unique: true,
      lowercase: true,
      trim: true
    },
    title: {
      type: String,
      required: [true, "Title is required"],
      trim: true
    },
    subtitle: {
      type: String,
      default: "",
      trim: true
    },
    category: {
      type: String,
      required: [true, "Category is required"],
      enum: {
        values: DROP_CATEGORIES,
        message: "Category must be EXPRESS_TATKAL"
      }
    },
    routeOrVenue: {
      type: String,
      default: "",
      trim: true
    },
    scheduleText: {
      type: String,
      default: "",
      trim: true
    },
    rushModeActive: {
      type: Boolean,
      default: false
    },
    waitingRoomBatchSize: {
      type: Number,
      default: 10,
      min: [1, "Batch size must be at least 1"]
    },
    dropOpenAt: {
      type: Date,
      default: Date.now
    },
    unitLabel: {
      type: String,
      default: "Seat",
      trim: true
    },
    sections: {
      type: [sectionDefinitionSchema],
      default: []
    },
    totalUnits: {
      type: Number,
      default: 0,
      min: [0, "totalUnits cannot be negative"]
    },
    queueSequence: {
      type: Number,
      default: 0,
      min: [0, "queueSequence cannot be negative"]
    },
    waitlistSequence: {
      type: Number,
      default: 0,
      min: [0, "waitlistSequence cannot be negative"]
    }
  },
  {
    timestamps: true
  }
);

dropEventSchema.index({ category: 1, dropOpenAt: 1 });

module.exports = mongoose.model("DropEvent", dropEventSchema);
module.exports.DROP_CATEGORIES = DROP_CATEGORIES;
