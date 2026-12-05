const crypto = require("node:crypto");
const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const { createHttpError } = require("../middleware/errorHandler");
const { runWithOptionalTransaction } = require("../utils/dbTransaction");
const { validateAndNormalizeUnitIds, validatePassengers } = require("../utils/validators");
const { recordTelemetrySafe } = require("../utils/telemetry");
const { emitInventoryDropEvent } = require("../utils/socketEmitter");

function getHoldDurationSeconds() {
  return Math.max(1, Number(process.env.HOLD_DURATION_SECONDS || 120));
}

function serializeHeldUnit(unit) {
  return {
    id: String(unit._id),
    unitCode: unit.unitCode,
    sectionCode: unit.sectionCode,
    rowGroup: unit.rowGroup,
    positionTag: unit.positionTag,
    priceInr: unit.priceInr,
    status: unit.status
  };
}

/**
 * Releases units acquired by a specific failed request's holdToken (never affects unrelated holds).
 */
async function releaseUnitsByHoldToken(dropId, holdToken, heldBy) {
  if (!holdToken || !heldBy) return 0;
  const res = await InventoryUnit.updateMany(
    {
      dropId,
      status: "HELD",
      holdToken,
      heldBy
    },
    {
      $set: {
        status: "AVAILABLE",
        heldBy: null,
        heldByName: null,
        holdToken: null,
        holdExpiresAt: null,
        holdPassengers: []
      },
      $inc: { version: 1 }
    }
  );
  return res.modifiedCount || 0;
}

/**
 * Atomically holds one or more AVAILABLE / genuinely expired HELD inventory units for an authenticated user.
 * Uses replica-set transactions when available; otherwise uses deterministic unit ordering + conditional updates
 * with holdToken-scoped compensation if any requested unit conflicts.
 */
async function acquireHold({
  dropSlug,
  unitIds,
  passengers,
  user,
  io = null,
  now = new Date(),
  holdDurationSeconds = null
}) {
  const startedAt = performance.now();
  const cleanSlug = String(dropSlug || "").trim().toLowerCase();
  const drop = await DropEvent.findOne({ slug: cleanSlug });

  if (!drop) {
    throw createHttpError(404, `Drop '${dropSlug}' not found.`, "DROP_NOT_FOUND");
  }

  const normalizedUnitIds = validateAndNormalizeUnitIds(unitIds);
  const sanitizedPassengers = validatePassengers(passengers, normalizedUnitIds.length);

  // Verify every unit exists and belongs strictly to this drop before locking
  const matchingUnits = await InventoryUnit.find({ _id: { $in: normalizedUnitIds } })
    .select("_id dropId unitCode isLabDisposable labRunId")
    .lean();

  if (matchingUnits.length !== normalizedUnitIds.length) {
    throw createHttpError(404, "One or more requested inventory units do not exist.", "INVENTORY_UNIT_NOT_FOUND");
  }

  const wrongDrop = matchingUnits.some((u) => String(u.dropId) !== String(drop._id));
  if (wrongDrop) {
    throw createHttpError(
      400,
      "All selected units must belong to the requested drop event.",
      "UNIT_DROP_MISMATCH"
    );
  }

  // Telemetry is marked lab-only iff all targeted units are explicitly tagged lab-disposable
  const isLabTelemetry = matchingUnits.every((u) => Boolean(u.isLabDisposable));
  const labRunId = isLabTelemetry ? matchingUnits[0]?.labRunId || null : null;

  const durationSec = Math.max(1, Number(holdDurationSeconds ?? getHoldDurationSeconds()));
  const holdExpiresAt = new Date(now.getTime() + durationSec * 1000);
  const holdToken = `HLD-${crypto.randomBytes(12).toString("hex")}`;

  let acquiredUnits = [];

  try {
    // Single-document conditional findOneAndUpdate is natively atomic in MongoDB;
    // multi-unit requests use multi-document ACID transactions cleanly when supported.
    if (normalizedUnitIds.length === 1) {
      const updated = await InventoryUnit.findOneAndUpdate(
        {
          _id: normalizedUnitIds[0],
          dropId: drop._id,
          $or: [
            { status: "AVAILABLE" },
            { status: "HELD", holdExpiresAt: { $lte: now } }
          ]
        },
        {
          $set: {
            status: "HELD",
            heldBy: user._id,
            heldByName: user.name,
            holdToken,
            holdExpiresAt,
            holdPassengers: sanitizedPassengers
          },
          $inc: { version: 1 }
        },
        { new: true }
      );

      if (!updated) {
        throw createHttpError(
          409,
          "One or more selected inventory units are already held or booked.",
          "INVENTORY_UNAVAILABLE"
        );
      }

      acquiredUnits = [updated];
    } else {
      const txOut = await runWithOptionalTransaction(async (session) => {
        const locked = [];
        try {
          for (const unitId of normalizedUnitIds) {
            const updated = await InventoryUnit.findOneAndUpdate(
              {
                _id: unitId,
                dropId: drop._id,
                $or: [
                  { status: "AVAILABLE" },
                  { status: "HELD", holdExpiresAt: { $lte: now } }
                ]
              },
              {
                $set: {
                  status: "HELD",
                  heldBy: user._id,
                  heldByName: user.name,
                  holdToken,
                  holdExpiresAt,
                  holdPassengers: sanitizedPassengers
                },
                $inc: { version: 1 }
              },
              { new: true, ...(session ? { session } : {}) }
            );

            if (!updated) {
              throw createHttpError(
                409,
                "One or more selected inventory units are already held or booked.",
                "INVENTORY_UNAVAILABLE"
              );
            }

            locked.push(updated);
          }
          return locked;
        } catch (innerErr) {
          if (!session && locked.length > 0) {
            await releaseUnitsByHoldToken(drop._id, holdToken, user._id);
          }
          throw innerErr;
        }
      });

      acquiredUnits = txOut.result;
    }
  } catch (err) {
    const telemetryEntry = {
      dropId: drop._id,
      action: "INVENTORY_HOLD_CONFLICT",
      unitCode: matchingUnits.map((u) => u.unitCode).join(","),
      actorName: user.name,
      statusCode: err.statusCode || 409,
      latencyMs: Number((performance.now() - startedAt).toFixed(2)),
      detail: err.message,
      isLabTelemetry,
      labRunId
    };
    if (isLabTelemetry) {
      setImmediate(() => {
        recordTelemetrySafe(telemetryEntry);
      });
    } else {
      await recordTelemetrySafe(telemetryEntry);
    }
    throw err;
  }

  // Price comes strictly from authoritative MongoDB InventoryUnit documents
  const totalAmountInr = acquiredUnits.reduce((sum, u) => sum + Number(u.priceInr || 0), 0);

  for (const unit of acquiredUnits) {
    emitInventoryDropEvent(io, drop._id, "inventory-held", {
      dropSlug: drop.slug,
      unitCode: unit.unitCode,
      sectionCode: unit.sectionCode,
      status: "HELD"
    });
  }

  await recordTelemetrySafe({
    dropId: drop._id,
    action: "INVENTORY_HOLD_ACQUIRED",
    unitCode: acquiredUnits.map((u) => u.unitCode).join(","),
    actorName: user.name,
    statusCode: 201,
    latencyMs: Number((performance.now() - startedAt).toFixed(2)),
    detail: `Held ${acquiredUnits.length} unit(s) for ${durationSec}s`,
    isLabTelemetry,
    labRunId
  });

  return {
    holdToken,
    dropSlug: drop.slug,
    dropTitle: drop.title,
    units: acquiredUnits.map(serializeHeldUnit),
    passengers: sanitizedPassengers,
    totalAmountInr,
    holdExpiresAt: holdExpiresAt.toISOString(),
    remainingSeconds: durationSec
  };
}

module.exports = {
  getHoldDurationSeconds,
  serializeHeldUnit,
  releaseUnitsByHoldToken,
  acquireHold
};
