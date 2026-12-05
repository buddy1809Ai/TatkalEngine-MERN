const mongoose = require("mongoose");

const SEVEN_DAYS_SECONDS = 7 * 24 * 60 * 60;

const telemetryLogSchema = new mongoose.Schema({
  dropId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "DropEvent",
    default: null
  },
  action: {
    type: String,
    required: [true, "Telemetry action is required"],
    trim: true
  },
  unitCode: {
    type: String,
    default: null,
    trim: true
  },
  actorName: {
    type: String,
    default: null,
    trim: true
  },
  statusCode: {
    type: Number,
    default: 200
  },
  latencyMs: {
    type: Number,
    default: 0,
    min: 0
  },
  detail: {
    type: String,
    default: ""
  },
  isLabTelemetry: {
    type: Boolean,
    default: false
  },
  labRunId: {
    type: String,
    default: null,
    trim: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Telemetry logs are purely diagnostic and auto-expire after ~7 days
telemetryLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: SEVEN_DAYS_SECONDS });
telemetryLogSchema.index({ isLabTelemetry: 1, createdAt: -1 });

module.exports = mongoose.model("TelemetryLog", telemetryLogSchema);
