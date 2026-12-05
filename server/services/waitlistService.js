const crypto = require("node:crypto");
const Booking = require("../models/Booking");
const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const { createHttpError } = require("../middleware/errorHandler");
const { validatePassengers } = require("../utils/validators");
const { recordTelemetrySafe } = require("../utils/telemetry");
const { emitInventoryDropEvent } = require("../utils/socketEmitter");
const { runWithOptionalTransaction } = require("../utils/dbTransaction");

const recompactQueueLock = new Set();

function generateWaitlistPnr() {
  return `TE-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

/**
 * Re-numbers remaining active WL bookings sequentially (1..N) per drop in deterministic FIFO order.
 */
async function recompactWaitlistPositions(dropId) {
  const key = String(dropId);
  if (recompactQueueLock.has(key)) return;
  recompactQueueLock.add(key);

  try {
    const activeWaitlist = await Booking.find({ dropId, ticketState: "WL" })
      .sort({ waitlistPosition: 1, createdAt: 1, _id: 1 })
      .select("_id waitlistPosition")
      .lean();

    const ops = [];
    activeWaitlist.forEach((entry, index) => {
      const targetPos = index + 1;
      if (entry.waitlistPosition !== targetPos) {
        ops.push({
          updateOne: {
            filter: { _id: entry._id, ticketState: "WL" },
            update: { $set: { waitlistPosition: targetPos } }
          }
        });
      }
    });

    if (ops.length > 0) {
      await Booking.bulkWrite(ops, { ordered: false });
    }
  } finally {
    recompactQueueLock.delete(key);
  }
}

/**
 * Creates a FIFO Waitlist (WL) booking when requested section inventory is unavailable.
 * Simulated payment policy: WL entries remain paymentStatus='PENDING' until auto-promotion/settlement.
 */
async function joinWaitlist({ dropSlug, sectionCode, passengers, user, now = new Date() }) {
  const startedAt = performance.now();
  const cleanSlug = String(dropSlug || "").trim().toLowerCase();
  const drop = await DropEvent.findOne({ slug: cleanSlug });

  if (!drop) {
    throw createHttpError(404, `Drop '${dropSlug}' not found.`, "DROP_NOT_FOUND");
  }

  const rawSection = String(sectionCode || "").trim();
  const matchedSection = (drop.sections || []).find(
    (s) => s.tierCode.toLowerCase() === rawSection.toLowerCase()
  );

  if (!matchedSection) {
    const allowed = (drop.sections || []).map((s) => s.tierCode).join(", ");
    throw createHttpError(
      400,
      `Invalid section '${sectionCode}' for this drop. Allowed sections: ${allowed}.`,
      "INVALID_SECTION"
    );
  }

  const sanitizedPassengers = validatePassengers(passengers);
  const requestedCount = sanitizedPassengers.length;

  // Enforce: WL only allowed when insufficient suitable (AVAILABLE or genuinely expired HELD) units exist
  const availableCount = await InventoryUnit.countDocuments({
    dropId: drop._id,
    sectionCode: matchedSection.tierCode,
    isLabDisposable: { $ne: true },
    $or: [
      { status: "AVAILABLE" },
      { status: "HELD", holdExpiresAt: { $lte: now } }
    ]
  });

  if (availableCount >= requestedCount) {
    throw createHttpError(
      409,
      `Section '${matchedSection.tierCode}' currently has ${availableCount} available unit(s). Hold available inventory directly instead of joining waitlist.`,
      "INVENTORY_STILL_AVAILABLE"
    );
  }

  // Atomic waitlist position sequence via DropEvent.$inc
  const updatedDrop = await DropEvent.findOneAndUpdate(
    { _id: drop._id },
    { $inc: { waitlistSequence: 1 } },
    { new: true }
  );

  const activeBeforeCount = await Booking.countDocuments({
    dropId: drop._id,
    ticketState: "WL",
    createdAt: { $lte: now }
  });

  // Compact display position >= 1 while keeping atomic creation sequence order safely
  const initialPos = Math.max(activeBeforeCount + 1, 1);

  let createdBooking = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      createdBooking = await Booking.create({
        pnr: generateWaitlistPnr(),
        dropId: drop._id,
        userId: user._id,
        userName: user.name,
        passengers: sanitizedPassengers,
        unitIds: [],
        unitCodes: [],
        sectionCode: matchedSection.tierCode,
        totalAmountInr: Number(matchedSection.priceInr || 0) * requestedCount,
        ticketState: "WL",
        waitlistPosition: updatedDrop.waitlistSequence,
        promoSource: "WAITLIST_AUTO",
        paymentStatus: "PENDING",
        paymentMethod: null,
        paymentModeLabel: "SIMULATED_WAITLIST_PAY_ON_CONFIRM",
        seatCount: requestedCount
      });
      break;
    } catch (err) {
      if (err.code === 11000 && err.keyPattern?.pnr && attempt < 2) {
        continue;
      }
      throw err;
    }
  }

  await recompactWaitlistPositions(drop._id);
  const refreshed = await Booking.findById(createdBooking._id).lean();
  const displayPos = refreshed?.waitlistPosition || initialPos;

  await recordTelemetrySafe({
    dropId: drop._id,
    action: "WAITLIST_JOINED",
    actorName: user.name,
    statusCode: 201,
    latencyMs: Number((performance.now() - startedAt).toFixed(2)),
    detail: `Joined WL at position #${displayPos} (${matchedSection.tierCode}, PNR ${createdBooking.pnr})`
  });

  return {
    booking: {
      id: String(createdBooking._id),
      pnr: createdBooking.pnr,
      dropSlug: drop.slug,
      dropTitle: drop.title,
      sectionCode: createdBooking.sectionCode,
      ticketState: createdBooking.ticketState,
      waitlistPosition: displayPos,
      promoSource: createdBooking.promoSource,
      paymentStatus: createdBooking.paymentStatus,
      paymentModeLabel: createdBooking.paymentModeLabel,
      totalAmountInr: createdBooking.totalAmountInr,
      seatCount: createdBooking.seatCount,
      passengers: createdBooking.passengers,
      unitCodes: [],
      createdAt: createdBooking.createdAt
    }
  };
}

/**
 * Promotes earliest eligible FIFO WL bookings for newly available inventory in a drop.
 * Uses conditional atomic booking promotion lock (promotionLockId) + conditional InventoryUnit updates
 * so two concurrent processors never promote the same booking or double-assign a unit.
 */
async function promoteForReleasedUnits({ drop, sectionCode = null, io = null, now = new Date() }) {
  if (!drop || !drop._id) return [];

  const filter = {
    dropId: drop._id,
    ticketState: "WL",
    $or: [{ promotionLockId: null }, { promotionLockId: { $exists: false } }]
  };
  if (sectionCode) {
    filter.sectionCode = sectionCode;
  }

  const candidates = await Booking.find(filter)
    .sort({ waitlistPosition: 1, createdAt: 1, _id: 1 })
    .limit(20)
    .lean();

  if (candidates.length === 0) {
    return [];
  }

  const promotedList = [];

  for (const candidate of candidates) {
    const needed = Math.max(1, Number(candidate.seatCount || candidate.passengers?.length || 1));

    // Quick pre-check before acquiring lock (customer waitlist excludes lab-disposable units)
    const availableCount = await InventoryUnit.countDocuments({
      dropId: drop._id,
      sectionCode: candidate.sectionCode,
      isLabDisposable: { $ne: true },
      status: "AVAILABLE"
    });
    if (availableCount < needed) {
      continue;
    }

    const lockToken = `PROMO-${crypto.randomUUID()}`;
    const lockedBooking = await Booking.findOneAndUpdate(
      {
        _id: candidate._id,
        ticketState: "WL",
        $or: [{ promotionLockId: null }, { promotionLockId: { $exists: false } }]
      },
      { $set: { promotionLockId: lockToken } },
      { new: true }
    );

    if (!lockedBooking) {
      // Already claimed by a concurrent promotion processor
      continue;
    }

    let promotedBooking = null;
    let promotedUnits = [];

    try {
      const txOut = await runWithOptionalTransaction(async (session) => {
        const claimed = [];
        try {
          const pool = await InventoryUnit.find({
            dropId: drop._id,
            sectionCode: lockedBooking.sectionCode,
            isLabDisposable: { $ne: true },
            status: "AVAILABLE"
          })
            .sort({ unitCode: 1 })
            .lean();

          for (const unitCandidate of pool) {
            if (claimed.length >= needed) break;
            const unitClaimed = await InventoryUnit.findOneAndUpdate(
              { _id: unitCandidate._id, dropId: drop._id, status: "AVAILABLE" },
              {
                $set: {
                  status: "BOOKED",
                  bookedBy: lockedBooking.userId,
                  bookedByName: lockedBooking.userName,
                  bookingId: lockedBooking._id,
                  heldBy: null,
                  heldByName: null,
                  holdToken: null,
                  holdExpiresAt: null,
                  holdPassengers: []
                },
                $inc: { version: 1 }
              },
              { new: true, ...(session ? { session } : {}) }
            );
            if (unitClaimed) {
              claimed.push(unitClaimed);
            }
          }

          if (claimed.length < needed) {
            if (!session && claimed.length > 0) {
              await InventoryUnit.updateMany(
                {
                  _id: { $in: claimed.map((u) => u._id) },
                  bookingId: lockedBooking._id,
                  status: "BOOKED"
                },
                {
                  $set: {
                    status: "AVAILABLE",
                    bookedBy: null,
                    bookedByName: null,
                    bookingId: null
                  },
                  $inc: { version: 1 }
                }
              );
            }
            const err = new Error("INSUFFICIENT_AVAILABLE_UNITS_FOR_PROMOTION");
            err.skipCandidate = true;
            throw err;
          }

          const totalAmountInr = claimed.reduce((sum, u) => sum + Number(u.priceInr || 0), 0);

          const updatedBooking = await Booking.findOneAndUpdate(
            { _id: lockedBooking._id, ticketState: "WL", promotionLockId: lockToken },
            {
              $set: {
                ticketState: "CNF",
                promoSource: "WAITLIST_AUTO",
                unitIds: claimed.map((u) => u._id),
                unitCodes: claimed.map((u) => u.unitCode),
                sectionCode: claimed[0].sectionCode,
                totalAmountInr,
                waitlistPosition: null,
                promotionLockId: null,
                paymentModeLabel: "SIMULATED_WAITLIST_AUTO_SETTLE"
              }
            },
            { new: true, ...(session ? { session } : {}) }
          );

          if (!updatedBooking) {
            if (!session) {
              await InventoryUnit.updateMany(
                {
                  _id: { $in: claimed.map((u) => u._id) },
                  bookingId: lockedBooking._id,
                  status: "BOOKED"
                },
                {
                  $set: {
                    status: "AVAILABLE",
                    bookedBy: null,
                    bookedByName: null,
                    bookingId: null
                  },
                  $inc: { version: 1 }
                }
              );
            }
            const err = new Error("BOOKING_STATE_CHANGED");
            err.skipCandidate = true;
            throw err;
          }

          return { updatedBooking, claimed };
        } catch (innerErr) {
          throw innerErr;
        }
      });

      promotedBooking = txOut.result.updatedBooking;
      promotedUnits = txOut.result.claimed;
    } catch (err) {
      await Booking.updateOne(
        { _id: lockedBooking._id, ticketState: "WL", promotionLockId: lockToken },
        { $set: { promotionLockId: null } }
      );
      if (err.skipCandidate) {
        continue;
      }
      throw err;
    }

    if (promotedBooking && promotedUnits.length > 0) {
      promotedList.push({
        booking: promotedBooking,
        units: promotedUnits
      });

      for (const u of promotedUnits) {
        emitInventoryDropEvent(io, drop._id, "inventory-booked", {
          dropSlug: drop.slug,
          unitCode: u.unitCode,
          sectionCode: u.sectionCode,
          status: "BOOKED"
        });
      }

      emitInventoryDropEvent(io, drop._id, "waitlist-promoted", {
        dropSlug: drop.slug,
        unitCode: promotedUnits.map((u) => u.unitCode).join(","),
        sectionCode: promotedBooking.sectionCode,
        status: "CNF"
      });

      await recordTelemetrySafe({
        dropId: drop._id,
        action: "WAITLIST_PROMOTED",
        unitCode: promotedUnits.map((u) => u.unitCode).join(","),
        actorName: promotedBooking.userName,
        statusCode: 200,
        latencyMs: 0,
        detail: `Promoted PNR ${promotedBooking.pnr} from WL to CNF`
      });
    }
  }

  if (promotedList.length > 0) {
    await recompactWaitlistPositions(drop._id);
  }

  return promotedList;
}

module.exports = {
  joinWaitlist,
  promoteForReleasedUnits,
  recompactWaitlistPositions
};
