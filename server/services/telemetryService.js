const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const MovieSeat = require("../models/MovieSeat");
const TelemetryLog = require("../models/TelemetryLog");
const { createHttpError } = require("../middleware/errorHandler");

/**
 * Queries real persisted TelemetryLog records with sanitized public output.
 * Never returns internal database IDs, raw emails, JWTs, holdTokens, or credentials.
 */
async function getTelemetryLogs({
  limit = 50,
  dropSlug = "",
  action = "",
  sinceMinutes = null,
  from = null,
  to = null,
  onlyLab = false
} = {}) {
  const cleanLimit = Math.min(200, Math.max(1, Number.parseInt(limit, 10) || 50));
  const filter = {};

  if (dropSlug && String(dropSlug).trim()) {
    const drop = await DropEvent.findOne({ slug: String(dropSlug).trim().toLowerCase() })
      .select("_id")
      .lean();
    if (!drop) {
      return {
        count: 0,
        limit: cleanLimit,
        logs: []
      };
    }
    filter.dropId = drop._id;
  }

  if (action && String(action).trim() && String(action).trim().toUpperCase() !== "ALL") {
    filter.action = String(action).trim().toUpperCase();
  }

  if (onlyLab === true || String(onlyLab).toLowerCase() === "true") {
    filter.isLabTelemetry = true;
  }

  const createdAtRange = {};
  if (sinceMinutes !== null && sinceMinutes !== undefined && String(sinceMinutes).trim() !== "") {
    const mins = Number(sinceMinutes);
    if (!Number.isFinite(mins) || mins <= 0) {
      throw createHttpError(400, "sinceMinutes must be a positive number.", "INVALID_TIME_RANGE");
    }
    createdAtRange.$gte = new Date(Date.now() - mins * 60 * 1000);
  }

  if (from) {
    const fromDate = new Date(from);
    if (Number.isNaN(fromDate.getTime())) {
      throw createHttpError(400, "Invalid 'from' timestamp format.", "INVALID_TIME_RANGE");
    }
    createdAtRange.$gte = fromDate;
  }

  if (to) {
    const toDate = new Date(to);
    if (Number.isNaN(toDate.getTime())) {
      throw createHttpError(400, "Invalid 'to' timestamp format.", "INVALID_TIME_RANGE");
    }
    createdAtRange.$lte = toDate;
  }

  if (Object.keys(createdAtRange).length > 0) {
    filter.createdAt = createdAtRange;
  }

  const rows = await TelemetryLog.find(filter)
    .sort({ createdAt: -1 })
    .limit(cleanLimit)
    .lean();

  const dropIds = [...new Set(rows.map((r) => (r.dropId ? String(r.dropId) : null)).filter(Boolean))];
  const drops = dropIds.length
    ? await DropEvent.find({ _id: { $in: dropIds } }).select("_id slug title").lean()
    : [];
  const dropMap = new Map(drops.map((d) => [String(d._id), d]));

  const logs = rows.map((row) => {
    const drop = row.dropId ? dropMap.get(String(row.dropId)) : null;
    return {
      action: row.action,
      dropSlug: drop?.slug || null,
      dropTitle: drop?.title || null,
      unitCode: row.unitCode || null,
      actorLabel: row.actorName || null,
      statusCode: row.statusCode,
      latencyMs: row.latencyMs,
      detail: row.detail || "",
      isLabTelemetry: Boolean(row.isLabTelemetry),
      labRunId: row.labRunId || null,
      createdAt: row.createdAt
    };
  });

  const now = new Date();
  const [
    activeRailHolds,
    activeMovieHolds,
    expiredRailHolds,
    expiredMovieHolds,
    bookedRailUnits,
    bookedMovieSeats,
    disposableCount
  ] = await Promise.all([
    InventoryUnit.countDocuments({ status: "HELD", holdExpiresAt: { $gt: now } }),
    MovieSeat.countDocuments({ status: "HELD", holdExpiresAt: { $gt: now } }),
    InventoryUnit.countDocuments({ status: "HELD", holdExpiresAt: { $ne: null, $lte: now } }),
    MovieSeat.countDocuments({ status: "HELD", holdExpiresAt: { $ne: null, $lte: now } }),
    InventoryUnit.countDocuments({ status: "BOOKED" }),
    MovieSeat.countDocuments({ status: "BOOKED" }),
    InventoryUnit.countDocuments({ isLabDisposable: true })
  ]);

  return {
    count: logs.length,
    limit: cleanLimit,
    logs,
    overview: {
      activeHolds: activeRailHolds + activeMovieHolds,
      expiredPendingHolds: expiredRailHolds + expiredMovieHolds,
      totalBooked: bookedRailUnits + bookedMovieSeats,
      disposableLabUnits: disposableCount
    }
  };
}

module.exports = {
  getTelemetryLogs
};
