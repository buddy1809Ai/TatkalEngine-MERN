const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const MovieSeat = require("../models/MovieSeat");
const { recordTelemetrySafe } = require("../utils/telemetry");
const { emitInventoryDropEvent } = require("../utils/socketEmitter");
const { emitMovieShowEvent } = require("./movieBookingService");
const { promoteForReleasedUnits } = require("./waitlistService");

let holdSweepTimer = null;
let isSweeping = false;

function getSweepIntervalMs() {
  if (process.env.HOLD_SWEEP_INTERVAL_SECONDS) {
    return Math.max(250, Number(process.env.HOLD_SWEEP_INTERVAL_SECONDS) * 1000);
  }
  return Math.max(250, Number(process.env.HOLD_SWEEP_INTERVAL_MS || 2000));
}

/**
 * Releases expired HELD inventory units conditionally (status=HELD & holdExpiresAt <= now).
 * Emits hold-expired + inventory-released drop-room Socket events and promotes waiting FIFO bookings.
 */
async function sweepExpiredHolds({ io = null, now = new Date(), allowPromotion = true } = {}) {
  if (isSweeping) {
    return { skipped: true, releasedCount: 0, promotedCount: 0, releasedUnitCodes: [] };
  }

  isSweeping = true;
  try {
    const expiredCandidates = await InventoryUnit.find({
      status: "HELD",
      holdExpiresAt: { $ne: null, $lte: now }
    })
      .sort({ holdExpiresAt: 1, _id: 1 })
      .lean();

    // Also sweep expired movie seat holds safely
    const expiredMovieCandidates = await MovieSeat.find({
      status: "HELD",
      holdExpiresAt: { $ne: null, $lte: now }
    })
      .sort({ holdExpiresAt: 1, _id: 1 })
      .lean();

    const releasedMovieSeatCodes = [];
    let movieReleasedCount = 0;
    for (const mSeat of expiredMovieCandidates) {
      const mUpdated = await MovieSeat.findOneAndUpdate(
        { _id: mSeat._id, status: "HELD", holdExpiresAt: { $lte: now } },
        {
          $set: {
            status: "AVAILABLE",
            heldBy: null,
            heldByName: null,
            holdToken: null,
            holdExpiresAt: null
          },
          $inc: { version: 1 }
        },
        { new: true }
      );
      if (mUpdated) {
        movieReleasedCount += 1;
        releasedMovieSeatCodes.push(mUpdated.seatCode);
        emitMovieShowEvent(io, mUpdated.showId, "movie-hold-expired", {
          seatCode: mUpdated.seatCode,
          category: mUpdated.category,
          status: "AVAILABLE"
        });
        emitMovieShowEvent(io, mUpdated.showId, "movie-seat-released", {
          seatCode: mUpdated.seatCode,
          category: mUpdated.category,
          status: "AVAILABLE"
        });
      }
    }

    if (movieReleasedCount > 0) {
      await recordTelemetrySafe({
        action: "MOVIE_HOLD_EXPIRED",
        unitCode: releasedMovieSeatCodes.join(","),
        statusCode: 200,
        latencyMs: 0,
        detail: `Sweeper released ${movieReleasedCount} expired movie seat hold(s)`
      });
    }

    if (expiredCandidates.length === 0) {
      return {
        skipped: false,
        releasedCount: movieReleasedCount,
        promotedCount: 0,
        releasedUnitCodes: [],
        releasedMovieSeatCodes
      };
    }

    const releasedUnits = [];

    for (const candidate of expiredCandidates) {
      const released = await InventoryUnit.findOneAndUpdate(
        {
          _id: candidate._id,
          status: "HELD",
          holdExpiresAt: { $lte: now }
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
        },
        { new: true }
      );

      if (released) {
        releasedUnits.push(released);
      }
    }

    if (releasedUnits.length === 0) {
      return {
        skipped: false,
        releasedCount: movieReleasedCount,
        promotedCount: 0,
        releasedUnitCodes: [],
        releasedMovieSeatCodes
      };
    }

    // Group released units by dropId to avoid N+1 DropEvent lookups
    const byDropId = new Map();
    for (const unit of releasedUnits) {
      const key = String(unit.dropId);
      if (!byDropId.has(key)) {
        byDropId.set(key, []);
      }
      byDropId.get(key).push(unit);
    }

    const drops = await DropEvent.find({ _id: { $in: Array.from(byDropId.keys()) } }).lean();
    const dropMap = new Map(drops.map((d) => [String(d._id), d]));

    let promotedCount = 0;

    for (const [dropIdStr, units] of byDropId.entries()) {
      const drop = dropMap.get(dropIdStr);
      if (!drop) continue;

      for (const unit of units) {
        emitInventoryDropEvent(io, drop._id, "hold-expired", {
          dropSlug: drop.slug,
          unitCode: unit.unitCode,
          sectionCode: unit.sectionCode,
          status: "AVAILABLE"
        });
        emitInventoryDropEvent(io, drop._id, "inventory-released", {
          dropSlug: drop.slug,
          unitCode: unit.unitCode,
          sectionCode: unit.sectionCode,
          status: "AVAILABLE"
        });
      }

      await recordTelemetrySafe({
        dropId: drop._id,
        action: "HOLD_EXPIRED",
        unitCode: units.map((u) => u.unitCode).join(","),
        statusCode: 200,
        latencyMs: 0,
        detail: `Sweeper released ${units.length} expired held unit(s)`
      });

      if (allowPromotion) {
        const customerUnits = units.filter((u) => !u.isLabDisposable);
        const distinctSections = [...new Set(customerUnits.map((u) => u.sectionCode))];
        for (const sectionCode of distinctSections) {
          const promoted = await promoteForReleasedUnits({ drop, sectionCode, io, now });
          promotedCount += promoted.length;
        }
      }
    }

    return {
      skipped: false,
      releasedCount: releasedUnits.length + movieReleasedCount,
      promotedCount,
      releasedUnitCodes: releasedUnits.map((u) => u.unitCode),
      releasedMovieSeatCodes
    };
  } finally {
    isSweeping = false;
  }
}

/**
 * Lazy expiry cleanup invoked directly during hold/confirm checks so stale holds never get confirmed
 * even if the background sweeper has not executed yet.
 */
async function expireHoldTokenLazily({ holdToken, userId, io = null, now = new Date() }) {
  if (!holdToken) return 0;

  const expiredUnits = await InventoryUnit.find({
    holdToken,
    heldBy: userId,
    status: "HELD",
    holdExpiresAt: { $lte: now }
  }).lean();

  if (expiredUnits.length === 0) return 0;

  const released = [];
  for (const unit of expiredUnits) {
    const updated = await InventoryUnit.findOneAndUpdate(
      { _id: unit._id, status: "HELD", holdToken, holdExpiresAt: { $lte: now } },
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
      },
      { new: true }
    );
    if (updated) {
      released.push(updated);
    }
  }

  if (released.length > 0) {
    const drop = await DropEvent.findById(released[0].dropId).lean();
    if (drop) {
      for (const unit of released) {
        emitInventoryDropEvent(io, drop._id, "hold-expired", {
          dropSlug: drop.slug,
          unitCode: unit.unitCode,
          sectionCode: unit.sectionCode,
          status: "AVAILABLE"
        });
        emitInventoryDropEvent(io, drop._id, "inventory-released", {
          dropSlug: drop.slug,
          unitCode: unit.unitCode,
          sectionCode: unit.sectionCode,
          status: "AVAILABLE"
        });
      }

      await recordTelemetrySafe({
        dropId: drop._id,
        action: "HOLD_EXPIRED_LAZY",
        unitCode: released.map((u) => u.unitCode).join(","),
        statusCode: 409,
        latencyMs: 0,
        detail: `Lazily expired ${released.length} stale hold unit(s) on checkout`
      });
    }
  }

  return released.length;
}

function startHoldSweeper(getIoFn) {
  if (holdSweepTimer) return;
  const intervalMs = getSweepIntervalMs();

  holdSweepTimer = setInterval(() => {
    const io = typeof getIoFn === "function" ? getIoFn() : null;
    sweepExpiredHolds({ io }).catch((err) => {
      console.error("[HoldSweeper] Sweep cycle failed:", err.message);
    });
  }, intervalMs);

  if (typeof holdSweepTimer.unref === "function") {
    holdSweepTimer.unref();
  }
}

function stopHoldSweeper() {
  if (holdSweepTimer) {
    clearInterval(holdSweepTimer);
    holdSweepTimer = null;
  }
}

module.exports = {
  getSweepIntervalMs,
  sweepExpiredHolds,
  expireHoldTokenLazily,
  startHoldSweeper,
  stopHoldSweeper
};
