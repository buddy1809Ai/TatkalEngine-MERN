const mongoose = require("mongoose");

const QUEUE_STATUSES = ["WAITING", "ADMITTED", "EXPIRED"];

const queueTicketSchema = new mongoose.Schema(
  {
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
    tokenNumber: {
      type: Number,
      required: [true, "tokenNumber is required"],
      min: 1
    },
    status: {
      type: String,
      required: true,
      enum: QUEUE_STATUSES,
      default: "WAITING"
    },
    admittedAt: {
      type: Date,
      default: null
    },
    expiresAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

queueTicketSchema.index({ dropId: 1, tokenNumber: 1 });
queueTicketSchema.index({ dropId: 1, status: 1, tokenNumber: 1 });
queueTicketSchema.index({ dropId: 1, userId: 1, status: 1 });
queueTicketSchema.index({ status: 1, expiresAt: 1 });
queueTicketSchema.index(
  { dropId: 1, userId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["WAITING", "ADMITTED"] }
    }
  }
);

module.exports = mongoose.model("QueueTicket", queueTicketSchema);
module.exports.QUEUE_STATUSES = QUEUE_STATUSES;
