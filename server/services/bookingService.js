const crypto = require("node:crypto");
const mongoose = require("mongoose");
const Booking = require("../models/Booking");
const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const { createHttpError } = require("../middleware/errorHandler");
const { runWithOptionalTransaction } = require("../utils/dbTransaction");
const {
  assertValidObjectId,
  validateHoldToken,
  validateIdempotencyKey,
  validatePaymentMethod,
  normalizeAndValidatePnr
} = require("../utils/validators");
const { recordTelemetrySafe } = require("../utils/telemetry");
const { emitInventoryDropEvent } = require("../utils/socketEmitter");
const paymentService = require("./paymentService");
const holdExpiryService = require("./holdExpiryService");
const inventoryService = require("./inventoryService");
const waitlistService = require("./waitlistService");

function generatePnr() {
  return `TE-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

function computeIdempotencyRequestHash({ holdToken, paymentMethod }) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify({ holdToken, paymentMethod }))
    .digest("hex");
}

function serializeDropSummary(drop) {
  if (!drop) return null;
  return {
    slug: drop.slug,
    title: drop.title,
    category: drop.category,
    routeOrVenue: drop.routeOrVenue,
    scheduleText: drop.scheduleText,
    unitLabel: drop.unitLabel
  };
}

function serializeBookingForOwner(booking, drop = null) {
  return {
    id: String(booking._id),
    pnr: booking.pnr,
    drop: drop ? serializeDropSummary(drop) : undefined,
    dropSlug: drop?.slug,
    passengers: booking.passengers || [],
    unitCodes: booking.unitCodes || [],
    seatCount: booking.seatCount || booking.unitCodes?.length || booking.passengers?.length || 1,
    sectionCode: booking.sectionCode || "",
    totalAmountInr: booking.totalAmountInr,
    ticketState: booking.ticketState,
    waitlistPosition: booking.waitlistPosition ?? null,
    promoSource: booking.promoSource,
    paymentStatus: booking.paymentStatus,
    paymentMethod: booking.paymentMethod ?? null,
    paymentRef: booking.paymentRef ?? null,
    paymentModeLabel: booking.paymentModeLabel || "SIMULATED_DEMO",
    paidAt: booking.paidAt ?? null,
    cancelledAt: booking.cancelledAt ?? null,
    createdAt: booking.createdAt
  };
}

function serializePublicPnrSummary(booking, drop = null) {
  return {
    pnr: booking.pnr,
    isOwner: false,
    drop: drop ? serializeDropSummary(drop) : undefined,
    ticketState: booking.ticketState,
    waitlistPosition: booking.waitlistPosition ?? null,
    promoSource: booking.promoSource,
    sectionCode: booking.sectionCode || "",
    unitCodes: booking.unitCodes || [],
    seatCount: booking.seatCount || booking.unitCodes?.length || 1,
    paymentStatus: booking.paymentStatus,
    createdAt: booking.createdAt
  };
}

async function resolveReplayResponse(userId, cleanKey, requestHash) {
  const existing = await Booking.findOne({ userId, idempotencyKey: cleanKey }).lean();
  if (!existing) return null;

  if (existing.idempotencyRequestHash && existing.idempotencyRequestHash !== requestHash) {
    throw createHttpError(
      409,
      "Idempotency-Key was already used for a different booking request payload.",
      "IDEMPOTENCY_KEY_CONFLICT"
    );
  }

  const drop = await DropEvent.findById(existing.dropId).lean();
  return {
    idempotentReplay: true,
    booking: serializeBookingForOwner(existing, drop)
  };
}

/**
 * Confirms held inventory into a BOOKED booking with user-scoped idempotency & simulated payment.
 */
async function confirmBooking({
  holdToken,
  paymentMethod,
  idempotencyKey,
  extraBody = {},
  user,
  io = null,
  now: nowOverride = null
}) {
  const now = nowOverride || new Date();
  const startedAt = performance.now();
  const cleanKey = validateIdempotencyKey(idempotencyKey);
  const cleanHoldToken = validateHoldToken(holdToken);
  const cleanMethod = validatePaymentMethod(paymentMethod);
  const requestHash = computeIdempotencyRequestHash({
    holdToken: cleanHoldToken,
    paymentMethod: cleanMethod
  });

  // 1. Check existing idempotent booking BEFORE mutating any state
  const immediateReplay = await resolveReplayResponse(user._id, cleanKey, requestHash);
  if (immediateReplay) {
    return immediateReplay;
  }

  // 2. Fetch units carrying this holdToken cleanly
  const heldUnits = await InventoryUnit.find({ holdToken: cleanHoldToken })
    .sort({ unitCode: 1 })
    .lean();

  if (heldUnits.length === 0) {
    // Handle narrow concurrent race where winning request finished just before step 2
    await new Promise((resolve) => setTimeout(resolve, 25));
    const concurrentReplay = await resolveReplayResponse(user._id, cleanKey, requestHash);
    if (concurrentReplay) {
      return concurrentReplay;
    }
    throw createHttpError(
      404,
      "Inventory hold not found, expired, or already completed.",
      "HOLD_NOT_FOUND"
    );
  }

  const unauthorizedUnit = heldUnits.some((u) => String(u.heldBy) !== user.id);
  if (unauthorizedUnit) {
    throw createHttpError(403, "You are not authorized to confirm another user's hold.", "HOLD_OWNERSHIP_MISMATCH");
  }

  // 3. Lazy expiry check BEFORE allowing payment or confirmation
  const anyExpiredOrNotHeld = heldUnits.some(
    (u) => u.status !== "HELD" || !u.holdExpiresAt || new Date(u.holdExpiresAt) <= now
  );
  if (anyExpiredOrNotHeld) {
    await holdExpiryService.expireHoldTokenLazily({
      holdToken: cleanHoldToken,
      userId: user._id,
      io,
      now
    });
    throw createHttpError(
      409,
      "Your inventory hold has expired. Please acquire a fresh hold before checkout.",
      "HOLD_EXPIRED"
    );
  }

  const dropId = heldUnits[0].dropId;
  const drop = await DropEvent.findById(dropId).lean();
  if (!drop) {
    throw createHttpError(404, "Drop event for held inventory no longer exists.", "DROP_NOT_FOUND");
  }

  const totalAmountInr = heldUnits.reduce((sum, u) => sum + Number(u.priceInr || 0), 0);
  const storedPassengers = Array.isArray(heldUnits[0]?.holdPassengers) ? heldUnits[0].holdPassengers : [];
  if (storedPassengers.length > 0 && heldUnits.length !== storedPassengers.length) {
    await inventoryService.releaseUnitsByHoldToken(heldUnits[0].dropId, cleanHoldToken, user._id);
    throw createHttpError(
      409,
      "Part of your multi-unit hold expired before checkout. Please re-select and hold your units.",
      "HOLD_PARTIALLY_EXPIRED"
    );
  }
  const passengers =
    storedPassengers.length === heldUnits.length
      ? storedPassengers
      : heldUnits.map((u, idx) => ({
          name: `${user.name} #${idx + 1}`,
          age: 22,
          preference: u.positionTag || "NA"
        }));

  // 4. Simulate server-side payment verification BEFORE booking confirmation
  const payment = paymentService.processSimulatedPayment({
    paymentMethod: cleanMethod,
    amountInr: totalAmountInr,
    simulateFailure: Boolean(extraBody?.simulateFailure),
    simulateOutcome: extraBody?.simulateOutcome,
    extraPayload: extraBody
  });

  if (payment.paymentStatus === "FAILED") {
    await recordTelemetrySafe({
      dropId: drop._id,
      action: "PAYMENT_FAILED",
      unitCode: heldUnits.map((u) => u.unitCode).join(","),
      actorName: user.name,
      statusCode: 402,
      latencyMs: Number((performance.now() - startedAt).toFixed(2)),
      detail: `Simulated ${cleanMethod} payment failed; inventory hold left unconfirmed`
    });

    const payErr = createHttpError(
      402,
      "Simulated demo payment failed. Booking was not confirmed.",
      "PAYMENT_FAILED"
    );
    payErr.paymentStatus = "FAILED";
    throw payErr;
  }

  // 5. Commit booking + mark held units as BOOKED (Replica Set TX or atomic conditional update + compensation)
  const heldUnitIds = heldUnits.map((u) => u._id);
  let createdBooking = null;

  try {
    const txOut = await runWithOptionalTransaction(async (session) => {
      const bookingId = new mongoose.Types.ObjectId();

      const confirmNow = nowOverride || new Date();
      const updateRes = await InventoryUnit.updateMany(
        {
          _id: { $in: heldUnitIds },
          dropId: drop._id,
          status: "HELD",
          heldBy: user._id,
          holdToken: cleanHoldToken,
          holdExpiresAt: { $gt: confirmNow }
        },
        {
          $set: {
            status: "BOOKED",
            bookedBy: user._id,
            bookedByName: user.name,
            bookingId,
            heldBy: null,
            heldByName: null,
            holdToken: null,
            holdExpiresAt: null,
            holdPassengers: []
          },
          $inc: { version: 1 }
        },
        session ? { session } : {}
      );

      if ((updateRes.modifiedCount || 0) !== heldUnitIds.length) {
        if (!session && (updateRes.modifiedCount || 0) > 0) {
          await InventoryUnit.updateMany(
            { _id: { $in: heldUnitIds }, bookingId, bookedBy: user._id, status: "BOOKED" },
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
        throw createHttpError(
          409,
          "Hold expired or changed state before confirmation could complete.",
          "HOLD_CONFLICT_OR_EXPIRED"
        );
      }

      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const docs = await Booking.create(
            [
              {
                _id: bookingId,
                pnr: generatePnr(),
                dropId: drop._id,
                userId: user._id,
                userName: user.name,
                passengers,
                unitIds: heldUnitIds,
                unitCodes: heldUnits.map((u) => u.unitCode),
                sectionCode: heldUnits[0].sectionCode,
                totalAmountInr,
                ticketState: "CNF",
                promoSource: "DIRECT",
                paymentStatus: payment.paymentStatus,
                paymentMethod: payment.paymentMethod,
                paymentRef: payment.paymentRef,
                paymentModeLabel: payment.paymentModeLabel,
                paidAt: payment.paidAt,
                holdToken: cleanHoldToken,
                idempotencyKey: cleanKey,
                idempotencyRequestHash: requestHash,
                seatCount: heldUnits.length
              }
            ],
            session ? { session } : {}
          );
          return docs[0];
        } catch (err) {
          if (err.code === 11000 && err.keyPattern?.pnr && attempt < 2) {
            continue;
          }
          if (!session) {
            // Standalone safety rollback of partial unit mutation if Booking insertion failed
            await InventoryUnit.updateMany(
              { _id: { $in: heldUnitIds }, bookingId, bookedBy: user._id, status: "BOOKED" },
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
          throw err;
        }
      }
      throw createHttpError(500, "Failed to allocate unique PNR.", "PNR_ALLOCATION_FAILED");
    });

    createdBooking = txOut.result;
  } catch (err) {
    // Handle concurrent duplicate-key idempotency races cleanly (11000 or concurrent unit consumption)
    if (err.code === 11000 || err.code === "HOLD_CONFLICT_OR_EXPIRED") {
      await new Promise((resolve) => setTimeout(resolve, 25));
      const raceReplay = await resolveReplayResponse(user._id, cleanKey, requestHash);
      if (raceReplay) {
        return raceReplay;
      }
    }
    throw err;
  }

  for (const unit of heldUnits) {
    emitInventoryDropEvent(io, drop._id, "inventory-booked", {
      dropSlug: drop.slug,
      unitCode: unit.unitCode,
      sectionCode: unit.sectionCode,
      status: "BOOKED"
    });
  }

  await recordTelemetrySafe({
    dropId: drop._id,
    action: "BOOKING_CONFIRMED",
    unitCode: createdBooking.unitCodes.join(","),
    actorName: user.name,
    statusCode: 201,
    latencyMs: Number((performance.now() - startedAt).toFixed(2)),
    detail: `Confirmed PNR ${createdBooking.pnr} via ${cleanMethod} (${createdBooking.totalAmountInr} INR)`
  });

  return {
    idempotentReplay: false,
    booking: serializeBookingForOwner(createdBooking, drop)
  };
}

async function getMyBookings({ user }) {
  const bookings = await Booking.find({ userId: user._id }).sort({ createdAt: -1 }).lean();
  if (bookings.length === 0) {
    return [];
  }

  const dropIds = [...new Set(bookings.map((b) => String(b.dropId)))];
  const drops = await DropEvent.find({ _id: { $in: dropIds } }).lean();
  const dropMap = new Map(drops.map((d) => [String(d._id), d]));

  return bookings.map((b) => serializeBookingForOwner(b, dropMap.get(String(b.dropId))));
}

async function getBookingByPnr({ pnr, currentUser = null }) {
  const cleanPnr = normalizeAndValidatePnr(pnr);
  const booking = await Booking.findOne({ pnr: cleanPnr }).lean();

  if (!booking) {
    throw createHttpError(404, `No booking found for PNR '${cleanPnr}'.`, "BOOKING_NOT_FOUND");
  }

  const drop = await DropEvent.findById(booking.dropId).lean();
  const isOwner = Boolean(currentUser && String(booking.userId) === currentUser.id);

  if (isOwner) {
    return {
      isOwner: true,
      booking: serializeBookingForOwner(booking, drop)
    };
  }

  return {
    isOwner: false,
    booking: serializePublicPnrSummary(booking, drop)
  };
}

/**
 * Cancels an owned booking safely using conditional state transitions so duplicate requests
 * never double-release booked units or double-trigger waitlist promotions.
 */
async function cancelBooking({ bookingId, user, io = null, now = new Date() }) {
  const startedAt = performance.now();
  const cleanBookingId = assertValidObjectId(bookingId, "bookingId");

  const existing = await Booking.findById(cleanBookingId).lean();
  if (!existing) {
    throw createHttpError(404, "Booking not found.", "BOOKING_NOT_FOUND");
  }

  if (String(existing.userId) !== user.id) {
    throw createHttpError(403, "You are not authorized to cancel another user's booking.", "FORBIDDEN_BOOKING_ACCESS");
  }

  if (existing.ticketState === "CANCELLED") {
    throw createHttpError(409, "Booking is already cancelled.", "BOOKING_ALREADY_CANCELLED");
  }

  if (!["CNF", "RAC", "WL"].includes(existing.ticketState)) {
    throw createHttpError(
      409,
      `Bookings in state '${existing.ticketState}' cannot be cancelled.`,
      "UNSUPPORTED_CANCELLATION_STATE"
    );
  }

  const nextPaymentStatus = existing.paymentStatus === "SUCCESS" ? "REFUNDED" : existing.paymentStatus;

  const { result: txRes } = await runWithOptionalTransaction(async (session) => {
    const cancelledBooking = await Booking.findOneAndUpdate(
      {
        _id: existing._id,
        userId: user._id,
        ticketState: { $in: ["CNF", "RAC", "WL"] }
      },
      {
        $set: {
          ticketState: "CANCELLED",
          paymentStatus: nextPaymentStatus,
          cancelledAt: now,
          waitlistPosition: null,
          promotionLockId: null
        }
      },
      { new: true, ...(session ? { session } : {}) }
    );

    if (!cancelledBooking) {
      throw createHttpError(409, "Booking has already been cancelled.", "BOOKING_ALREADY_CANCELLED");
    }

    let releasedUnits = [];
    if (existing.ticketState !== "WL" && Array.isArray(existing.unitIds) && existing.unitIds.length > 0) {
      releasedUnits = await InventoryUnit.find({
        _id: { $in: existing.unitIds },
        status: "BOOKED",
        bookingId: existing._id
      })
        .session(session || null)
        .lean();

      if (releasedUnits.length > 0) {
        await InventoryUnit.updateMany(
          {
            _id: { $in: releasedUnits.map((u) => u._id) },
            status: "BOOKED",
            bookingId: existing._id
          },
          {
            $set: {
              status: "AVAILABLE",
              bookedBy: null,
              bookedByName: null,
              bookingId: null
            },
            $inc: { version: 1 }
          },
          session ? { session } : {}
        );
      }
    }

    return { cancelledBooking, releasedUnits };
  });

  const { cancelledBooking, releasedUnits } = txRes;
  const drop = await DropEvent.findById(cancelledBooking.dropId).lean();

  if (existing.ticketState === "WL") {
    await waitlistService.recompactWaitlistPositions(cancelledBooking.dropId);
  }

  if (drop && releasedUnits.length > 0) {
    for (const unit of releasedUnits) {
      emitInventoryDropEvent(io, drop._id, "inventory-released", {
        dropSlug: drop.slug,
        unitCode: unit.unitCode,
        sectionCode: unit.sectionCode,
        status: "AVAILABLE"
      });
    }
  }

  let promotedBookings = [];
  if (drop && releasedUnits.length > 0) {
    const distinctSections = [...new Set(releasedUnits.map((u) => u.sectionCode))];
    for (const sectionCode of distinctSections) {
      const promoted = await waitlistService.promoteForReleasedUnits({ drop, sectionCode, io, now });
      promotedBookings = promotedBookings.concat(promoted);
    }
  }

  await recordTelemetrySafe({
    dropId: cancelledBooking.dropId,
    action: "BOOKING_CANCELLED",
    unitCode: releasedUnits.map((u) => u.unitCode).join(",") || null,
    actorName: user.name,
    statusCode: 200,
    latencyMs: Number((performance.now() - startedAt).toFixed(2)),
    detail: `Cancelled PNR ${cancelledBooking.pnr}; released ${releasedUnits.length} unit(s), promoted ${promotedBookings.length} WL booking(s)`
  });

  return {
    booking: serializeBookingForOwner(cancelledBooking, drop),
    releasedUnitCodes: releasedUnits.map((u) => u.unitCode),
    promotedCount: promotedBookings.length
  };
}

module.exports = {
  confirmBooking,
  getMyBookings,
  getBookingByPnr,
  cancelBooking,
  serializeBookingForOwner
};
