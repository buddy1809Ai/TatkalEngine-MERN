const mongoose = require("mongoose");

const TICKET_STATES = ["CNF", "RAC", "WL", "CANCELLED"];
const PROMO_SOURCES = ["DIRECT", "WAITLIST_AUTO"];
const PAYMENT_STATUSES = ["PENDING", "SUCCESS", "FAILED", "REFUNDED"];
const PAYMENT_METHODS = ["UPI", "CARD", "NET_BANKING"];

const passengerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Passenger name is required"],
      trim: true
    },
    age: {
      type: Number,
      min: 1,
      max: 120
    },
    preference: {
      type: String,
      default: "None",
      trim: true
    }
  },
  { _id: false }
);

const bookingSchema = new mongoose.Schema(
  {
    pnr: {
      type: String,
      required: [true, "PNR is required"],
      unique: true,
      uppercase: true,
      trim: true
    },
    dropId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DropEvent",
      required: [true, "dropId is required"]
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
    passengers: {
      type: [passengerSchema],
      default: []
    },
    unitIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "InventoryUnit"
      }
    ],
    unitCodes: {
      type: [String],
      default: []
    },
    sectionCode: {
      type: String,
      default: "",
      trim: true
    },
    totalAmountInr: {
      type: Number,
      required: [true, "totalAmountInr is required"],
      min: [0, "totalAmountInr cannot be negative"]
    },
    ticketState: {
      type: String,
      required: true,
      enum: TICKET_STATES,
      default: "CNF"
    },
    waitlistPosition: {
      type: Number,
      default: null,
      min: 1
    },
    promoSource: {
      type: String,
      enum: PROMO_SOURCES,
      default: "DIRECT"
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: "PENDING"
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
    },
    seatCount: {
      type: Number,
      default: 1,
      min: 1
    },
    promotionLockId: {
      type: String,
      default: null
    }
  },
  {
    timestamps: true
  }
);

bookingSchema.index({ userId: 1, createdAt: -1 });
bookingSchema.index({ dropId: 1, ticketState: 1, createdAt: 1 });
bookingSchema.index({ dropId: 1, sectionCode: 1, ticketState: 1, waitlistPosition: 1, createdAt: 1 });
// User-scoped unique idempotency index (replaces single-field sparse key; requires syncIndexes() on existing DBs)
bookingSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $type: "string" }
    }
  }
);

module.exports = mongoose.model("Booking", bookingSchema);
module.exports.TICKET_STATES = TICKET_STATES;
module.exports.PROMO_SOURCES = PROMO_SOURCES;
module.exports.PAYMENT_STATUSES = PAYMENT_STATUSES;
module.exports.PAYMENT_METHODS = PAYMENT_METHODS;
