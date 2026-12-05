const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const Booking = require("../models/Booking");
const QueueTicket = require("../models/QueueTicket");
const { DROP_CATEGORIES } = require("../models/DropEvent");
const { createHttpError } = require("../middleware/errorHandler");

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function serializePublicDrop(drop, counts, waitlistCount, waitingRoom = null, sectionSummary = null) {
  return {
    id: String(drop._id),
    slug: drop.slug,
    title: drop.title,
    subtitle: drop.subtitle,
    category: drop.category,
    routeOrVenue: drop.routeOrVenue,
    scheduleText: drop.scheduleText,
    rushModeActive: Boolean(drop.rushModeActive),
    waitingRoomBatchSize: drop.waitingRoomBatchSize,
    dropOpenAt: drop.dropOpenAt,
    unitLabel: drop.unitLabel,
    sections: drop.sections || [],
    totalUnits: drop.totalUnits,
    availableCount: counts.AVAILABLE || 0,
    heldCount: counts.HELD || 0,
    bookedCount: counts.BOOKED || 0,
    waitlistCount: waitlistCount || 0,
    ...(sectionSummary ? { sectionSummary } : {}),
    ...(waitingRoom ? { waitingRoom } : {})
  };
}

/**
 * Queries drop catalog cleanly using batched aggregations (zero N+1 query loops).
 */
async function listDrops({ category, search } = {}) {
  const filter = {};

  if (category && category !== "ALL") {
    const cleanCat = String(category).trim().toUpperCase();
    if (!DROP_CATEGORIES.includes(cleanCat)) {
      throw createHttpError(
        400,
        `Invalid category '${category}'. Allowed: ${DROP_CATEGORIES.join(", ")}`,
        "INVALID_CATEGORY"
      );
    }
    filter.category = cleanCat;
  }

  if (search && String(search).trim()) {
    const pattern = new RegExp(escapeRegex(String(search).trim()), "i");
    filter.$or = [
      { title: pattern },
      { subtitle: pattern },
      { routeOrVenue: pattern },
      { slug: pattern }
    ];
  }

  const drops = await DropEvent.find(filter)
    .select("-queueSequence -waitlistSequence -__v")
    .sort({ category: 1, dropOpenAt: 1, title: 1 })
    .lean();

  if (drops.length === 0) {
    return [];
  }

  const dropIds = drops.map((d) => d._id);
  const now = new Date();

  const [inventoryAgg, sectionAgg, waitlistAgg] = await Promise.all([
    InventoryUnit.aggregate([
      { $match: { dropId: { $in: dropIds }, isLabDisposable: { $ne: true } } },
      {
        $project: {
          dropId: 1,
          effectiveStatus: {
            $cond: [
              {
                $and: [
                  { $eq: ["$status", "HELD"] },
                  { $ne: ["$holdExpiresAt", null] },
                  { $lte: ["$holdExpiresAt", now] }
                ]
              },
              "AVAILABLE",
              "$status"
            ]
          }
        }
      },
      {
        $group: {
          _id: { dropId: "$dropId", status: "$effectiveStatus" },
          count: { $sum: 1 }
        }
      }
    ]),
    InventoryUnit.aggregate([
      { $match: { dropId: { $in: dropIds }, isLabDisposable: { $ne: true } } },
      {
        $project: {
          dropId: 1,
          sectionCode: 1,
          effectiveStatus: {
            $cond: [
              {
                $and: [
                  { $eq: ["$status", "HELD"] },
                  { $ne: ["$holdExpiresAt", null] },
                  { $lte: ["$holdExpiresAt", now] }
                ]
              },
              "AVAILABLE",
              "$status"
            ]
          }
        }
      },
      {
        $group: {
          _id: { dropId: "$dropId", sectionCode: "$sectionCode", status: "$effectiveStatus" },
          count: { $sum: 1 }
        }
      }
    ]),
    Booking.aggregate([
      { $match: { dropId: { $in: dropIds }, ticketState: "WL" } },
      { $group: { _id: "$dropId", count: { $sum: 1 } } }
    ])
  ]);

  const countsMap = new Map();
  for (const row of inventoryAgg) {
    const idStr = String(row._id.dropId);
    if (!countsMap.has(idStr)) {
      countsMap.set(idStr, { AVAILABLE: 0, HELD: 0, BOOKED: 0 });
    }
    countsMap.get(idStr)[row._id.status] = row.count;
  }

  const sectionSummaryMap = new Map();
  for (const row of sectionAgg) {
    const idStr = String(row._id.dropId);
    const sec = row._id.sectionCode;
    if (!sectionSummaryMap.has(idStr)) {
      sectionSummaryMap.set(idStr, {});
    }
    const perDrop = sectionSummaryMap.get(idStr);
    if (!perDrop[sec]) {
      perDrop[sec] = { available: 0, held: 0, booked: 0 };
    }
    if (row._id.status === "AVAILABLE") perDrop[sec].available = row.count;
    else if (row._id.status === "HELD") perDrop[sec].held = row.count;
    else if (row._id.status === "BOOKED") perDrop[sec].booked = row.count;
  }

  const waitlistMap = new Map();
  for (const row of waitlistAgg) {
    waitlistMap.set(String(row._id), row.count);
  }

  return drops.map((drop) => {
    const idStr = String(drop._id);
    return serializePublicDrop(
      drop,
      countsMap.get(idStr) || { AVAILABLE: 0, HELD: 0, BOOKED: 0 },
      waitlistMap.get(idStr) || 0,
      null,
      sectionSummaryMap.get(idStr) || {}
    );
  });
}

async function getDropDetails({ slug, currentUser = null }) {
  const cleanSlug = String(slug || "").trim().toLowerCase();
  const drop = await DropEvent.findOne({ slug: cleanSlug })
    .select("-queueSequence -waitlistSequence -__v")
    .lean();

  if (!drop) {
    throw createHttpError(404, `Drop '${slug}' not found.`, "DROP_NOT_FOUND");
  }

  const now = new Date();

  const [invStats, waitlistCount, waitingInQueueCount, admittedInQueueCount] = await Promise.all([
    InventoryUnit.aggregate([
      { $match: { dropId: drop._id, isLabDisposable: { $ne: true } } },
      {
        $project: {
          effectiveStatus: {
            $cond: [
              {
                $and: [
                  { $eq: ["$status", "HELD"] },
                  { $ne: ["$holdExpiresAt", null] },
                  { $lte: ["$holdExpiresAt", now] }
                ]
              },
              "AVAILABLE",
              "$status"
            ]
          }
        }
      },
      { $group: { _id: "$effectiveStatus", count: { $sum: 1 } } }
    ]),
    Booking.countDocuments({ dropId: drop._id, ticketState: "WL" }),
    QueueTicket.countDocuments({ dropId: drop._id, status: "WAITING" }),
    QueueTicket.countDocuments({
      dropId: drop._id,
      status: "ADMITTED",
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }]
    })
  ]);

  const counts = { AVAILABLE: 0, HELD: 0, BOOKED: 0 };
  for (const row of invStats) {
    counts[row._id] = row.count;
  }

  let userQueueTicket = null;
  if (currentUser) {
    const activeTicket = await QueueTicket.findOne({
      dropId: drop._id,
      userId: currentUser._id,
      status: { $in: ["WAITING", "ADMITTED"] }
    }).lean();

    if (activeTicket) {
      if (activeTicket.status === "ADMITTED" && activeTicket.expiresAt && activeTicket.expiresAt <= now) {
        await QueueTicket.updateOne(
          { _id: activeTicket._id, status: "ADMITTED" },
          { $set: { status: "EXPIRED" } }
        );
      } else {
        const peopleAhead =
          activeTicket.status === "WAITING"
            ? await QueueTicket.countDocuments({
                dropId: drop._id,
                status: "WAITING",
                tokenNumber: { $lt: activeTicket.tokenNumber }
              })
            : 0;
        userQueueTicket = {
          ticketId: String(activeTicket._id),
          tokenNumber: activeTicket.tokenNumber,
          status: activeTicket.status,
          position: activeTicket.status === "WAITING" ? peopleAhead + 1 : 0,
          peopleAhead,
          admittedAt: activeTicket.admittedAt,
          expiresAt: activeTicket.expiresAt
        };
      }
    }
  }

  return serializePublicDrop(drop, counts, waitlistCount, {
    rushModeActive: Boolean(drop.rushModeActive),
    batchSize: drop.waitingRoomBatchSize,
    waitingCount: waitingInQueueCount,
    admittedCount: admittedInQueueCount,
    userTicket: userQueueTicket
  });
}

async function getDropUnits({ slug, section, page = 1, limit = 100 }) {
  const cleanSlug = String(slug || "").trim().toLowerCase();
  const drop = await DropEvent.findOne({ slug: cleanSlug }).select("_id slug sections").lean();

  if (!drop) {
    throw createHttpError(404, `Drop '${slug}' not found.`, "DROP_NOT_FOUND");
  }

  const filter = { dropId: drop._id, isLabDisposable: { $ne: true } };
  if (section && String(section).trim()) {
    filter.sectionCode = String(section).trim();
  }

  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const limitNum = Math.min(200, Math.max(1, Number.parseInt(limit, 10) || 100));
  const skip = (pageNum - 1) * limitNum;
  const now = new Date();

  const [rawUnits, totalCount] = await Promise.all([
    InventoryUnit.find(filter)
      .select("unitCode sectionCode rowGroup positionTag priceInr status holdExpiresAt")
      .sort({ sectionCode: 1, rowGroup: 1, unitCode: 1 })
      .skip(skip)
      .limit(limitNum)
      .lean(),
    InventoryUnit.countDocuments(filter)
  ]);

  const units = rawUnits.map((unit) => {
    const isExpiredHold =
      unit.status === "HELD" && unit.holdExpiresAt && new Date(unit.holdExpiresAt) <= now;
    const effectiveStatus = isExpiredHold ? "AVAILABLE" : unit.status;

    return {
      id: String(unit._id),
      unitCode: unit.unitCode,
      sectionCode: unit.sectionCode,
      rowGroup: unit.rowGroup,
      positionTag: unit.positionTag,
      priceInr: unit.priceInr,
      status: effectiveStatus,
      holdExpiresAt: effectiveStatus === "HELD" ? unit.holdExpiresAt : null,
      holdDisplayLabel: effectiveStatus === "HELD" ? "Temporarily Held" : null
    };
  });

  const groupedBySection = {};
  for (const unit of units) {
    if (!groupedBySection[unit.sectionCode]) {
      groupedBySection[unit.sectionCode] = [];
    }
    groupedBySection[unit.sectionCode].push(unit);
  }

  return {
    dropSlug: drop.slug,
    units,
    groupedBySection,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total: totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / limitNum))
    }
  };
}

module.exports = {
  listDrops,
  getDropDetails,
  getDropUnits
};
