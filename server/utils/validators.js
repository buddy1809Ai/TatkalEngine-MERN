const mongoose = require("mongoose");
const { createHttpError } = require("../middleware/errorHandler");
const { PAYMENT_METHODS } = require("../models/Booking");

const MAX_UNITS_PER_REQUEST = 6;
const PNR_PATTERN = /^TE-[A-Z0-9]{6,12}$/;

function assertValidObjectId(id, label = "id") {
  const raw = String(id || "").trim();
  if (!mongoose.Types.ObjectId.isValid(raw)) {
    throw createHttpError(400, `Invalid ${label} format.`, "INVALID_IDENTIFIER");
  }
  return raw;
}

function validateAndNormalizeUnitIds(unitIds) {
  if (!Array.isArray(unitIds) || unitIds.length === 0) {
    throw createHttpError(400, "unitIds must be a non-empty array.", "INVALID_UNIT_IDS");
  }
  if (unitIds.length > MAX_UNITS_PER_REQUEST) {
    throw createHttpError(
      400,
      `At most ${MAX_UNITS_PER_REQUEST} inventory units can be held per request.`,
      "TOO_MANY_UNITS"
    );
  }

  const seen = new Set();
  const normalized = [];

  for (const rawId of unitIds) {
    const cleanId = assertValidObjectId(rawId, "unitId");
    if (seen.has(cleanId)) {
      throw createHttpError(400, "Duplicate unitIds in a single hold request are not allowed.", "DUPLICATE_UNIT_IDS");
    }
    seen.add(cleanId);
    normalized.push(cleanId);
  }

  // Sort deterministically so concurrent multi-unit holds acquire locks in a consistent order
  normalized.sort();
  return normalized;
}

function validatePassengers(passengers, expectedCount = null) {
  if (!Array.isArray(passengers) || passengers.length === 0) {
    throw createHttpError(400, "passengers must be a non-empty array.", "INVALID_PASSENGERS");
  }

  if (expectedCount !== null && passengers.length !== expectedCount) {
    throw createHttpError(
      400,
      `Passenger count (${passengers.length}) must match selected inventory count (${expectedCount}).`,
      "PASSENGER_COUNT_MISMATCH"
    );
  }

  return passengers.map((item, idx) => {
    if (!item || typeof item !== "object") {
      throw createHttpError(400, `Passenger #${idx + 1} details are invalid.`, "INVALID_PASSENGERS");
    }
    const cleanName = String(item.name || "").trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      throw createHttpError(
        400,
        `Passenger #${idx + 1} name must be between 2 and 80 characters.`,
        "INVALID_PASSENGER_NAME"
      );
    }

    const ageNum = Number(item.age);
    if (!Number.isInteger(ageNum) || ageNum < 1 || ageNum > 120) {
      throw createHttpError(
        400,
        `Passenger #${idx + 1} age must be an integer between 1 and 120.`,
        "INVALID_PASSENGER_AGE"
      );
    }

    const pref = String(item.preference ?? "NA").trim().slice(0, 32) || "NA";
    return {
      name: cleanName,
      age: ageNum,
      preference: pref
    };
  });
}

function validatePaymentMethod(method) {
  const clean = String(method || "").trim().toUpperCase();
  if (!PAYMENT_METHODS.includes(clean)) {
    throw createHttpError(
      400,
      `Unsupported paymentMethod '${method}'. Allowed: ${PAYMENT_METHODS.join(", ")}.`,
      "INVALID_PAYMENT_METHOD"
    );
  }
  return clean;
}

function validateIdempotencyKey(headerValue) {
  const clean = String(headerValue || "").trim();
  if (!clean) {
    throw createHttpError(400, "Idempotency-Key header is required.", "MISSING_IDEMPOTENCY_KEY");
  }
  if (clean.length < 4 || clean.length > 128) {
    throw createHttpError(
      400,
      "Idempotency-Key must be between 4 and 128 characters.",
      "INVALID_IDEMPOTENCY_KEY"
    );
  }
  return clean;
}

function validateHoldToken(holdToken) {
  const clean = String(holdToken || "").trim();
  if (!clean || clean.length < 8 || clean.length > 128) {
    throw createHttpError(400, "Valid holdToken is required.", "INVALID_HOLD_TOKEN");
  }
  return clean;
}

function normalizeAndValidatePnr(rawPnr) {
  const clean = String(rawPnr || "").trim().toUpperCase();
  if (!PNR_PATTERN.test(clean)) {
    throw createHttpError(400, "Invalid PNR format. Expected pattern TE-XXXXXXXX.", "INVALID_PNR");
  }
  return clean;
}

module.exports = {
  MAX_UNITS_PER_REQUEST,
  assertValidObjectId,
  validateAndNormalizeUnitIds,
  validatePassengers,
  validatePaymentMethod,
  validateIdempotencyKey,
  validateHoldToken,
  normalizeAndValidatePnr
};
