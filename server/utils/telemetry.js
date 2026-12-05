const mongoose = require("mongoose");
const TelemetryLog = require("../models/TelemetryLog");

/**
 * Persists diagnostic telemetry without ever breaking critical booking or queue execution paths.
 */
async function recordTelemetrySafe(entry) {
  if (mongoose.connection.readyState !== 1) return;
  try {
    await TelemetryLog.create(entry);
  } catch (err) {
    if (mongoose.connection.readyState === 1) {
      console.warn("[TelemetryLog] Write skipped:", err.message);
    }
  }
}

module.exports = { recordTelemetrySafe };
