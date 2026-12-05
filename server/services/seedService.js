const bcrypt = require("bcryptjs");
const User = require("../models/User");
const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const Booking = require("../models/Booking");
const QueueTicket = require("../models/QueueTicket");
const TelemetryLog = require("../models/TelemetryLog");
const { seedMoviesAndCinemas } = require("./movieSeedService");

const BAY_BERTHS_8 = ["LB", "MB", "UB", "LB", "MB", "UB", "SL", "SU"];
const BAY_BERTHS_6 = ["LB", "UB", "LB", "UB", "SL", "SU"];

const LEGACY_NON_RAILWAY_SLUGS = [
  "wankhede-t20-grand-finale",
  "coldplay-mumbai-arena-drop",
  "ycce-techfest-summit-passes",
  "ycce-campus-slot-release"
];

function buildRailwayUnits(dropId, coachPlans) {
  const units = [];
  for (const plan of coachPlans) {
    const pattern = plan.berthsPerBay === 6 ? BAY_BERTHS_6 : BAY_BERTHS_8;
    let unitSeq = 1;
    for (let bay = 1; bay <= plan.bays; bay += 1) {
      for (const berthTag of pattern) {
        const padded = String(unitSeq).padStart(2, "0");
        units.push({
          dropId,
          unitCode: `${plan.coachCode}-${padded}`,
          sectionCode: plan.tierCode,
          rowGroup: `Coach ${plan.coachCode} • Bay ${bay}`,
          positionTag: berthTag,
          priceInr: plan.priceInr,
          status: "AVAILABLE",
          version: 0
        });
        unitSeq += 1;
      }
    }
  }
  return units;
}

const DEMO_USERS = [
  { name: "Aman", email: "aman@tatkalengine.dev" },
  { name: "Priya", email: "priya@tatkalengine.dev" }
];

// Simulated illustrative Indian Railway schedules (educational concurrency demonstration only)
const DEMO_DROPS = [
  {
    slug: "12289-csmt-nagpur-duronto",
    title: "12289 CSMT-Nagpur Duronto Tatkal",
    subtitle: "Simulated 10:00 AM High-Demand Tatkal Quota Release",
    category: "EXPRESS_TATKAL",
    routeOrVenue: "Mumbai CSMT (CSMT) to Nagpur (NGP)",
    scheduleText: "Departs 20:15 • Arrives 07:20 • Duration 11h 05m • Tatkal Rush",
    rushModeActive: true,
    waitingRoomBatchSize: 10,
    unitLabel: "Berth",
    sections: [
      { name: "AC 3 Tier (3A)", tierCode: "3A", priceInr: 1240, badgeColor: "#6366f1" },
      { name: "AC 2 Tier (2A)", tierCode: "2A", priceInr: 1890, badgeColor: "#8b5cf6" },
      { name: "Sleeper (SL)", tierCode: "SL", priceInr: 480, badgeColor: "#10b981" }
    ],
    buildUnits: (dropId) =>
      buildRailwayUnits(dropId, [
        { coachCode: "B1", tierCode: "3A", priceInr: 1240, bays: 2, berthsPerBay: 8 },
        { coachCode: "A1", tierCode: "2A", priceInr: 1890, bays: 2, berthsPerBay: 6 },
        { coachCode: "S1", tierCode: "SL", priceInr: 480, bays: 2, berthsPerBay: 8 }
      ])
  },
  {
    slug: "12951-mumbai-delhi-rajdhani",
    title: "12951 Mumbai-Delhi Rajdhani Tatkal",
    subtitle: "Simulated Flagship Corridor Rush & Berth Allocation",
    category: "EXPRESS_TATKAL",
    routeOrVenue: "Mumbai Central (MMCT) to New Delhi (NDLS)",
    scheduleText: "Departs 17:00 • Arrives 08:32 • Duration 15h 32m • Superfast • Tatkal Rush",
    rushModeActive: true,
    waitingRoomBatchSize: 10,
    unitLabel: "Berth",
    sections: [
      { name: "AC 3 Tier (3A)", tierCode: "3A", priceInr: 1580, badgeColor: "#6366f1" },
      { name: "AC 2 Tier (2A)", tierCode: "2A", priceInr: 2390, badgeColor: "#8b5cf6" },
      { name: "Sleeper (SL)", tierCode: "SL", priceInr: 560, badgeColor: "#10b981" }
    ],
    buildUnits: (dropId) =>
      buildRailwayUnits(dropId, [
        { coachCode: "B1", tierCode: "3A", priceInr: 1580, bays: 2, berthsPerBay: 8 },
        { coachCode: "A1", tierCode: "2A", priceInr: 2390, bays: 2, berthsPerBay: 6 },
        { coachCode: "S1", tierCode: "SL", priceInr: 560, bays: 2, berthsPerBay: 8 }
      ])
  },
  {
    slug: "12290-nagpur-csmt-duronto",
    title: "12290 Nagpur-CSMT Duronto Express",
    subtitle: "Simulated Return Overnight Express Berth Reservation",
    category: "EXPRESS_TATKAL",
    routeOrVenue: "Nagpur (NGP) to Mumbai CSMT (CSMT)",
    scheduleText: "Departs 20:40 • Arrives 07:55 • Duration 11h 15m • Superfast",
    rushModeActive: false,
    waitingRoomBatchSize: 10,
    unitLabel: "Berth",
    sections: [
      { name: "AC 3 Tier (3A)", tierCode: "3A", priceInr: 1240, badgeColor: "#6366f1" },
      { name: "AC 2 Tier (2A)", tierCode: "2A", priceInr: 1890, badgeColor: "#8b5cf6" },
      { name: "Sleeper (SL)", tierCode: "SL", priceInr: 480, badgeColor: "#10b981" }
    ],
    buildUnits: (dropId) =>
      buildRailwayUnits(dropId, [
        { coachCode: "B1", tierCode: "3A", priceInr: 1240, bays: 2, berthsPerBay: 8 },
        { coachCode: "A1", tierCode: "2A", priceInr: 1890, bays: 2, berthsPerBay: 6 },
        { coachCode: "S1", tierCode: "SL", priceInr: 480, bays: 2, berthsPerBay: 8 }
      ])
  },
  {
    slug: "12002-delhi-bhopal-shatabdi",
    title: "12002 New Delhi-Bhopal Shatabdi Express",
    subtitle: "Simulated High-Speed Daytime Corridor Reservation",
    category: "EXPRESS_TATKAL",
    routeOrVenue: "New Delhi (NDLS) to Bhopal Junction (BPL)",
    scheduleText: "Departs 06:00 • Arrives 14:25 • Duration 08h 25m • Superfast",
    rushModeActive: false,
    waitingRoomBatchSize: 10,
    unitLabel: "Berth",
    sections: [
      { name: "AC First Class (1A)", tierCode: "1A", priceInr: 2450, badgeColor: "#ec4899" },
      { name: "AC 2 Tier (2A)", tierCode: "2A", priceInr: 1590, badgeColor: "#8b5cf6" },
      { name: "AC 3 Tier (3A)", tierCode: "3A", priceInr: 1050, badgeColor: "#6366f1" }
    ],
    buildUnits: (dropId) =>
      buildRailwayUnits(dropId, [
        { coachCode: "H1", tierCode: "1A", priceInr: 2450, bays: 2, berthsPerBay: 6 },
        { coachCode: "A1", tierCode: "2A", priceInr: 1590, bays: 2, berthsPerBay: 6 },
        { coachCode: "B1", tierCode: "3A", priceInr: 1050, bays: 2, berthsPerBay: 8 }
      ])
  },
  {
    slug: "12860-howrah-csmt-gitanjali",
    title: "12860 Howrah-CSMT Gitanjali Express",
    subtitle: "Simulated Cross-Country Eastern to Western Corridor",
    category: "EXPRESS_TATKAL",
    routeOrVenue: "Howrah Junction (HWH) to Mumbai CSMT (CSMT)",
    scheduleText: "Departs 14:05 • Arrives 21:20 • Duration 31h 15m • Express",
    rushModeActive: false,
    waitingRoomBatchSize: 10,
    unitLabel: "Berth",
    sections: [
      { name: "AC 2 Tier (2A)", tierCode: "2A", priceInr: 2680, badgeColor: "#8b5cf6" },
      { name: "AC 3 Tier (3A)", tierCode: "3A", priceInr: 1850, badgeColor: "#6366f1" },
      { name: "Sleeper (SL)", tierCode: "SL", priceInr: 720, badgeColor: "#10b981" }
    ],
    buildUnits: (dropId) =>
      buildRailwayUnits(dropId, [
        { coachCode: "A1", tierCode: "2A", priceInr: 2680, bays: 2, berthsPerBay: 6 },
        { coachCode: "B1", tierCode: "3A", priceInr: 1850, bays: 2, berthsPerBay: 8 },
        { coachCode: "S1", tierCode: "SL", priceInr: 720, bays: 2, berthsPerBay: 8 }
      ])
  },
  {
    slug: "12627-bengaluru-delhi-karnataka",
    title: "12627 Bengaluru-Delhi Karnataka Express",
    subtitle: "Simulated North-South Long-Distance Berth Reservation",
    category: "EXPRESS_TATKAL",
    routeOrVenue: "Bengaluru City (SBC) to New Delhi (NDLS)",
    scheduleText: "Departs 19:20 • Arrives 09:00 • Duration 37h 40m • Express",
    rushModeActive: false,
    waitingRoomBatchSize: 10,
    unitLabel: "Berth",
    sections: [
      { name: "AC 2 Tier (2A)", tierCode: "2A", priceInr: 2940, badgeColor: "#8b5cf6" },
      { name: "AC 3 Tier (3A)", tierCode: "3A", priceInr: 2040, badgeColor: "#6366f1" },
      { name: "Sleeper (SL)", tierCode: "SL", priceInr: 790, badgeColor: "#10b981" }
    ],
    buildUnits: (dropId) =>
      buildRailwayUnits(dropId, [
        { coachCode: "A1", tierCode: "2A", priceInr: 2940, bays: 2, berthsPerBay: 6 },
        { coachCode: "B1", tierCode: "3A", priceInr: 2040, bays: 2, berthsPerBay: 8 },
        { coachCode: "S1", tierCode: "SL", priceInr: 790, bays: 2, berthsPerBay: 8 }
      ])
  }
];

/**
 * Removes legacy non-railway demo drops (`LIVE_EVENTS`, `CAMPUS_SLOTS`, event/campus slugs)
 * safely without deleting real user accounts, movie bookings, or railway train bookings.
 */
async function cleanupLegacyDemoDrops({ includeLegacyBookings = false } = {}) {
  const legacyDrops = await DropEvent.find({
    $or: [
      { slug: { $in: LEGACY_NON_RAILWAY_SLUGS } },
      { category: { $in: ["LIVE_EVENTS", "CAMPUS_SLOTS"] } }
    ]
  })
    .select("_id slug title category")
    .lean();

  if (legacyDrops.length === 0) {
    return { dropsRemoved: 0, unitsRemoved: 0, bookingsRemoved: 0, skippedWithBookings: [] };
  }

  const removedSlugs = [];
  const skippedWithBookings = [];
  let unitsRemoved = 0;
  let bookingsRemoved = 0;

  for (const drop of legacyDrops) {
    const activeCustomerBookings = await Booking.countDocuments({
      dropId: drop._id,
      ticketState: { $ne: "CANCELLED" }
    });

    if (activeCustomerBookings > 0 && !includeLegacyBookings) {
      skippedWithBookings.push({
        slug: drop.slug,
        activeBookings: activeCustomerBookings
      });
      continue;
    }

    const [unitDel, queueDel, telemetryDel, bookingDel] = await Promise.all([
      InventoryUnit.deleteMany({ dropId: drop._id }),
      QueueTicket.deleteMany({ dropId: drop._id }),
      TelemetryLog.deleteMany({ dropId: drop._id }),
      includeLegacyBookings ? Booking.deleteMany({ dropId: drop._id }) : Promise.resolve({ deletedCount: 0 })
    ]);

    unitsRemoved += unitDel.deletedCount || 0;
    bookingsRemoved += bookingDel.deletedCount || 0;
    void queueDel;
    void telemetryDel;
    await DropEvent.deleteOne({ _id: drop._id });
    removedSlugs.push(drop.slug);
  }

  return {
    dropsRemoved: removedSlugs.length,
    removedSlugs,
    unitsRemoved,
    bookingsRemoved,
    skippedWithBookings
  };
}

/**
 * Strictly idempotent database seed:
 * - Never duplicates users, trains, or berth inventory units
 * - Never resets or overwrites existing bookings or already-booked berths
 * - Never deletes user-created records
 */
async function seedDatabase() {
  const passwordHash = await bcrypt.hash(process.env.DEMO_USER_PASSWORD || "Demo@1234", 10);
  let usersCreated = 0;

  for (const demoUser of DEMO_USERS) {
    const email = demoUser.email.toLowerCase();
    const res = await User.updateOne(
      { email },
      {
        $setOnInsert: {
          name: demoUser.name,
          email,
          passwordHash,
          isDemoPersona: true
        }
      },
      { upsert: true }
    );
    if (res.upsertedCount > 0) {
      usersCreated += 1;
    }
  }

  let dropsCreated = 0;
  let unitsInserted = 0;

  for (const def of DEMO_DROPS) {
    const existingDrop = await DropEvent.findOne({ slug: def.slug });
    let dropDoc = existingDrop;

    if (!dropDoc) {
      dropDoc = await DropEvent.create({
        slug: def.slug,
        title: def.title,
        subtitle: def.subtitle,
        category: def.category,
        routeOrVenue: def.routeOrVenue,
        scheduleText: def.scheduleText,
        rushModeActive: def.rushModeActive,
        waitingRoomBatchSize: def.waitingRoomBatchSize,
        unitLabel: def.unitLabel,
        sections: def.sections,
        totalUnits: 0
      });
      dropsCreated += 1;
    } else if (
      existingDrop.routeOrVenue !== def.routeOrVenue ||
      existingDrop.scheduleText !== def.scheduleText
    ) {
      await DropEvent.updateOne(
        { _id: existingDrop._id },
        {
          $set: {
            routeOrVenue: def.routeOrVenue,
            scheduleText: def.scheduleText,
            subtitle: def.subtitle
          }
        }
      );
    }

    const existingUnitCount = await InventoryUnit.countDocuments({
      dropId: dropDoc._id,
      isLabDisposable: { $ne: true }
    });

    if (existingUnitCount === 0) {
      const units = def.buildUnits(dropDoc._id);
      await InventoryUnit.insertMany(units, { ordered: true });
      await DropEvent.updateOne(
        { _id: dropDoc._id },
        { $set: { totalUnits: units.length } }
      );
      unitsInserted += units.length;
    }
  }

  const movieSummary = await seedMoviesAndCinemas({ moviesLimitForShows: 6 });

  return {
    usersCreated,
    dropsCreated,
    unitsInserted,
    totalDemoDrops: DEMO_DROPS.length,
    ...movieSummary
  };
}

module.exports = {
  seedDatabase,
  cleanupLegacyDemoDrops,
  LEGACY_NON_RAILWAY_SLUGS,
  DEMO_DROPS,
  DEMO_USERS
};
