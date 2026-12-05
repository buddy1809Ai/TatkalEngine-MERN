const DropEvent = require("../models/DropEvent");
const QueueTicket = require("../models/QueueTicket");
const TelemetryLog = require("../models/TelemetryLog");
const { createHttpError } = require("../middleware/errorHandler");

const activeDropProcessors = new Set();
let periodicTimer = null;

function getAdmissionWindowSeconds() {
  return Math.max(30, Number(process.env.QUEUE_ADMISSION_WINDOW_SECONDS || 300));
}

function getBatchIntervalSeconds() {
  return Math.max(1, Number(process.env.QUEUE_BATCH_INTERVAL_SECONDS || 3));
}

async function recordTelemetrySafe(entry) {
  try {
    await TelemetryLog.create(entry);
  } catch (err) {
    console.warn("[TelemetryLog] Write skipped:", err.message);
  }
}

async function expireOverdueTicketsForDrop(drop, { io = null, now = new Date() } = {}) {
  const overdue = await QueueTicket.find({
    dropId: drop._id,
    status: "ADMITTED",
    expiresAt: { $lte: now }
  }).lean();

  if (overdue.length === 0) return [];

  const expiredList = [];
  for (const candidate of overdue) {
    const updated = await QueueTicket.findOneAndUpdate(
      { _id: candidate._id, status: "ADMITTED", expiresAt: { $lte: now } },
      { $set: { status: "EXPIRED" } },
      { new: true }
    );
    if (updated) {
      expiredList.push(updated);
      if (io) {
        io.to(`drop:${drop._id}:user:${updated.userId}`).emit("queue-expired", {
          dropSlug: drop.slug,
          status: "EXPIRED"
        });
      }
    }
  }

  return expiredList;
}

async function formatQueueSnapshot(drop, ticket) {
  if (ticket.status === "ADMITTED") {
    return {
      ticketId: String(ticket._id),
      dropSlug: drop.slug,
      tokenNumber: ticket.tokenNumber,
      status: ticket.status,
      position: 0,
      peopleAhead: 0,
      estimatedWaitSeconds: 0,
      admittedAt: ticket.admittedAt,
      expiresAt: ticket.expiresAt
    };
  }

  if (ticket.status === "EXPIRED") {
    return {
      ticketId: String(ticket._id),
      dropSlug: drop.slug,
      tokenNumber: ticket.tokenNumber,
      status: "EXPIRED",
      position: null,
      peopleAhead: null,
      admittedAt: ticket.admittedAt,
      expiresAt: ticket.expiresAt
    };
  }

  const peopleAhead = await QueueTicket.countDocuments({
    dropId: drop._id,
    status: "WAITING",
    tokenNumber: { $lt: ticket.tokenNumber }
  });

  const position = peopleAhead + 1;
  const batchSize = Math.max(1, drop.waitingRoomBatchSize || 10);
  const estimatedWaitSeconds = Math.ceil(position / batchSize) * getBatchIntervalSeconds();

  return {
    ticketId: String(ticket._id),
    dropSlug: drop.slug,
    tokenNumber: ticket.tokenNumber,
    status: ticket.status,
    position,
    peopleAhead,
    estimatedWaitSeconds,
    admittedAt: null,
    expiresAt: null
  };
}

/**
 * Joins or returns the user's active FIFO waiting room ticket for a drop.
 * Token numbers come strictly from DropEvent.$inc.queueSequence in MongoDB.
 */
async function joinQueue({ dropSlug, user }) {
  const startedAt = performance.now();
  const cleanSlug = String(dropSlug || "").trim().toLowerCase();
  const drop = await DropEvent.findOne({ slug: cleanSlug });

  if (!drop) {
    throw createHttpError(404, `Drop '${dropSlug}' not found.`, "DROP_NOT_FOUND");
  }

  const now = new Date();
  await expireOverdueTicketsForDrop(drop, { now });

  // Return existing active ticket if already waiting or admitted
  const existingActive = await QueueTicket.findOne({
    dropId: drop._id,
    userId: user._id,
    status: { $in: ["WAITING", "ADMITTED"] }
  });

  if (existingActive) {
    const snapshot = await formatQueueSnapshot(drop, existingActive);
    return { created: false, ticket: snapshot };
  }

  // Atomic token generation using DropEvent.queueSequence $inc
  const updatedDrop = await DropEvent.findOneAndUpdate(
    { _id: drop._id },
    { $inc: { queueSequence: 1 } },
    { new: true }
  );

  const tokenNumber = updatedDrop.queueSequence;
  let ticket;
  let created = false;

  try {
    ticket = await QueueTicket.create({
      dropId: drop._id,
      userId: user._id,
      userName: user.name,
      tokenNumber,
      status: "WAITING"
    });
    created = true;
  } catch (err) {
    // Concurrent double-join hits the partial unique active-ticket index gracefully
    if (err.code === 11000) {
      ticket = await QueueTicket.findOne({
        dropId: drop._id,
        userId: user._id,
        status: { $in: ["WAITING", "ADMITTED"] }
      });
      if (!ticket) {
        throw err;
      }
      created = false;
    } else {
      throw err;
    }
  }

  await recordTelemetrySafe({
    dropId: drop._id,
    action: created ? "QUEUE_JOINED" : "QUEUE_ACTIVE_RETURNED",
    actorName: user.name,
    statusCode: created ? 201 : 200,
    latencyMs: Number((performance.now() - startedAt).toFixed(2)),
    detail: `Token #${ticket.tokenNumber} (${ticket.status})`
  });

  const snapshot = await formatQueueSnapshot(drop, ticket);
  return { created, ticket: snapshot };
}

async function getQueueStatus({ dropSlug, user }) {
  const cleanSlug = String(dropSlug || "").trim().toLowerCase();
  const drop = await DropEvent.findOne({ slug: cleanSlug });

  if (!drop) {
    throw createHttpError(404, `Drop '${dropSlug}' not found.`, "DROP_NOT_FOUND");
  }

  const now = new Date();
  await expireOverdueTicketsForDrop(drop, { now });

  // Prefer active ticket, otherwise inspect latest historical ticket
  const ticket =
    (await QueueTicket.findOne({
      dropId: drop._id,
      userId: user._id,
      status: { $in: ["WAITING", "ADMITTED"] }
    })) ||
    (await QueueTicket.findOne({ dropId: drop._id, userId: user._id }).sort({ createdAt: -1 }));

  if (!ticket) {
    throw createHttpError(404, "You have not joined the waiting room for this drop.", "QUEUE_TICKET_NOT_FOUND");
  }

  if (ticket.status === "EXPIRED") {
    const err = createHttpError(
      410,
      "Your queue ticket has expired. Join the waiting room again for a new token.",
      "QUEUE_TICKET_EXPIRED"
    );
    throw err;
  }

  return formatQueueSnapshot(drop, ticket);
}

/**
 * Leaves a WAITING queue ticket by transitioning it cleanly to EXPIRED (compatible with existing enum).
 */
async function leaveQueue({ dropSlug, user, io = null }) {
  const cleanSlug = String(dropSlug || "").trim().toLowerCase();
  const drop = await DropEvent.findOne({ slug: cleanSlug });

  if (!drop) {
    throw createHttpError(404, `Drop '${dropSlug}' not found.`, "DROP_NOT_FOUND");
  }

  const now = new Date();
  await expireOverdueTicketsForDrop(drop, { io, now });

  const ticket =
    (await QueueTicket.findOne({
      dropId: drop._id,
      userId: user._id,
      status: { $in: ["WAITING", "ADMITTED"] }
    })) ||
    (await QueueTicket.findOne({ dropId: drop._id, userId: user._id }).sort({ createdAt: -1 }));

  if (!ticket) {
    throw createHttpError(404, "No queue ticket found for this drop.", "QUEUE_TICKET_NOT_FOUND");
  }

  if (ticket.status === "ADMITTED") {
    throw createHttpError(
      409,
      "Admitted queue tickets cannot be cancelled; let the admission window lapse naturally.",
      "ADMITTED_TICKET_LOCKED"
    );
  }

  if (ticket.status === "EXPIRED") {
    return {
      dropSlug: drop.slug,
      tokenNumber: ticket.tokenNumber,
      status: "EXPIRED",
      alreadyExpired: true
    };
  }

  const leftTicket = await QueueTicket.findOneAndUpdate(
    { _id: ticket._id, userId: user._id, status: "WAITING" },
    { $set: { status: "EXPIRED", expiresAt: now } },
    { new: true }
  );

  if (io && leftTicket) {
    io.to(`drop:${drop._id}:user:${user.id}`).emit("queue-expired", {
      dropSlug: drop.slug,
      status: "EXPIRED"
    });
    await emitWaitingPositions(drop, io);
  }

  return {
    dropSlug: drop.slug,
    tokenNumber: ticket.tokenNumber,
    status: "EXPIRED",
    alreadyExpired: false
  };
}

async function emitWaitingPositions(drop, io) {
  if (!io) return;
  const waiting = await QueueTicket.find({ dropId: drop._id, status: "WAITING" })
    .sort({ tokenNumber: 1 })
    .lean();

  waiting.forEach((ticket, index) => {
    io.to(`drop:${drop._id}:user:${ticket.userId}`).emit("queue-position", {
      dropSlug: drop.slug,
      tokenNumber: ticket.tokenNumber,
      position: index + 1,
      peopleAhead: index,
      status: "WAITING"
    });
  });
}

/**
 * Deterministic FIFO Batch Admission per drop:
 * - Safe against overlapping runs inside this process instance via activeDropProcessors lock
 * - Expires overdue ADMITTED tickets first
 * - Admits at most drop.waitingRoomBatchSize WAITING tickets ordered by ascending tokenNumber
 * - Uses conditional atomic findOneAndUpdate(status: 'WAITING') so no ticket is admitted twice
 */
async function processBatchAdmission(dropIdOrSlug, { io = null, now = new Date(), batchSize = null } = {}) {
  const drop =
    typeof dropIdOrSlug === "string" && !dropIdOrSlug.match(/^[0-9a-fA-F]{24}$/)
      ? await DropEvent.findOne({ slug: dropIdOrSlug.toLowerCase() })
      : await DropEvent.findById(dropIdOrSlug);

  if (!drop) {
    throw createHttpError(404, "Drop not found for queue batch processing.", "DROP_NOT_FOUND");
  }

  const dropKey = String(drop._id);
  if (activeDropProcessors.has(dropKey)) {
    return { dropSlug: drop.slug, skipped: true, admittedCount: 0, admittedTickets: [] };
  }

  activeDropProcessors.add(dropKey);
  try {
    await expireOverdueTicketsForDrop(drop, { io, now });

    const limit = Math.max(1, batchSize || drop.waitingRoomBatchSize || 10);
    const waitingCandidates = await QueueTicket.find({
      dropId: drop._id,
      status: "WAITING"
    })
      .sort({ tokenNumber: 1 })
      .limit(limit)
      .lean();

    if (waitingCandidates.length === 0) {
      return { dropSlug: drop.slug, skipped: false, admittedCount: 0, admittedTickets: [] };
    }

    const windowMs = getAdmissionWindowSeconds() * 1000;
    const expiresAt = new Date(now.getTime() + windowMs);
    const admittedTickets = [];

    for (const candidate of waitingCandidates) {
      const admitted = await QueueTicket.findOneAndUpdate(
        { _id: candidate._id, status: "WAITING" },
        {
          $set: {
            status: "ADMITTED",
            admittedAt: now,
            expiresAt
          }
        },
        { new: true }
      );

      if (admitted) {
        admittedTickets.push(admitted);
        if (io) {
          io.to(`drop:${drop._id}:user:${admitted.userId}`).emit("queue-admitted", {
            dropSlug: drop.slug,
            tokenNumber: admitted.tokenNumber,
            status: "ADMITTED",
            admittedAt: admitted.admittedAt,
            expiresAt: admitted.expiresAt
          });
        }
      }
    }

    if (admittedTickets.length > 0) {
      await recordTelemetrySafe({
        dropId: drop._id,
        action: "QUEUE_BATCH_ADMITTED",
        statusCode: 200,
        latencyMs: 0,
        detail: `Admitted batch of ${admittedTickets.length} FIFO ticket(s)`
      });

      if (io) {
        io.to(`drop:${drop._id}`).emit("queue-batch-admitted", {
          dropSlug: drop.slug,
          admittedCount: admittedTickets.length
        });
        await emitWaitingPositions(drop, io);
      }
    }

    return {
      dropSlug: drop.slug,
      skipped: false,
      admittedCount: admittedTickets.length,
      admittedTickets
    };
  } finally {
    activeDropProcessors.delete(dropKey);
  }
}

async function processAllPendingQueues({ io = null } = {}) {
  const pendingDropIds = await QueueTicket.distinct("dropId", {
    status: { $in: ["WAITING", "ADMITTED"] }
  });

  const results = [];
  for (const dropId of pendingDropIds) {
    const res = await processBatchAdmission(dropId, { io });
    results.push(res);
  }
  return results;
}

function startQueueProcessor(getIoFn) {
  if (periodicTimer) return;
  const intervalMs = getBatchIntervalSeconds() * 1000;

  periodicTimer = setInterval(() => {
    const io = typeof getIoFn === "function" ? getIoFn() : null;
    processAllPendingQueues({ io }).catch((err) => {
      console.error("[QueueProcessor] Batch cycle failed:", err.message);
    });
  }, intervalMs);

  if (typeof periodicTimer.unref === "function") {
    periodicTimer.unref();
  }
}

function stopQueueProcessor() {
  if (periodicTimer) {
    clearInterval(periodicTimer);
    periodicTimer = null;
  }
}

module.exports = {
  joinQueue,
  getQueueStatus,
  leaveQueue,
  processBatchAdmission,
  processAllPendingQueues,
  startQueueProcessor,
  stopQueueProcessor,
  emitWaitingPositions,
  formatQueueSnapshot
};
