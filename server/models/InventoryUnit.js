const mongoose = require("mongoose");

const UNIT_STATUSES = ["AVAILABLE", "HELD", "BOOKED"];

const holdPassengerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    age: { type: Number, min: 1, max: 120 },
    preference: { type: String, default: "NA", trim: true }
  },
  { _id: false }
);

const inventoryUnitSchema = new mongoose.Schema(
  {
    dropId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DropEvent",
      required: [true, "dropId is required"]
    },
    unitCode: {
      type: String,
      required: [true, "unitCode is required"],
      trim: true
    },
    sectionCode: {
      type: String,
      default: "",
      trim: true
    },
    rowGroup: {
      type: String,
      default: "",
      trim: true
    },
    positionTag: {
      type: String,
      default: "",
      trim: true
    },
    priceInr: {
      type: Number,
      required: [true, "priceInr is required"],
      min: [0, "priceInr cannot be negative"]
    },
    status: {
      type: String,
      required: true,
      enum: UNIT_STATUSES,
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
    holdPassengers: {
      type: [holdPassengerSchema],
      default: []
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
      ref: "Booking",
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
  {
    timestamps: true
  }
);

// Prevent duplicate unit codes inside the same drop event
inventoryUnitSchema.index({ dropId: 1, unitCode: 1 }, { unique: true });
inventoryUnitSchema.index({ dropId: 1, status: 1 });
inventoryUnitSchema.index({ dropId: 1, sectionCode: 1, status: 1 });
inventoryUnitSchema.index({ isLabDisposable: 1, labRunId: 1 });
// Explicitly non-TTL index: hold expiry is enforced deterministically in application/DB logic, never TTL auto-delete
inventoryUnitSchema.index({ holdExpiresAt: 1 });

module.exports = mongoose.model("InventoryUnit", inventoryUnitSchema);
module.exports.UNIT_STATUSES = UNIT_STATUSES;
