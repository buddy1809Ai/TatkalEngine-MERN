const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const DropEvent = require("../models/DropEvent");
const InventoryUnit = require("../models/InventoryUnit");
const MovieShow = require("../models/MovieShow");
const MovieSeat = require("../models/MovieSeat");
const TelemetryLog = require("../models/TelemetryLog");
const User = require("../models/User");
const { createHttpError } = require("../middleware/errorHandler");
const { signAuthToken } = require("../utils/jwt");
const { assertValidObjectId } = require("../utils/validators");
const { recordTelemetrySafe } = require("../utils/telemetry");
const { calculateBenchmarkMetrics } = require("../utils/benchmarkMetrics");
const { runHttpHoldStorm, buildLatencyBuckets } = require("./concurrencyRunner");

const MIN_STORM_REQUESTS = 10;
const MAX_STORM_REQUESTS = 300;
const MIN_NAIVE_SAFE_REQUESTS = 5;
const MAX_NAIVE_SAFE_REQUESTS = 100;
const LAB_CONTENDER_POOL_SIZE = 15;

let cachedLabPasswordHash = null;

async function getLabPasswordHash() {
  if (!cachedLabPasswordHash) {
    cachedLabPasswordHash = await bcrypt.hash(crypto.randomBytes(16).toString("hex"), 4);
  }
  return cachedLabPasswordHash;
}

/**
 * Lazily ensures a bounded pool of isolated lab contender accounts (never seeded as demo customer personas).
 */
async function ensureLabContenderPool(poolSize = LAB_CONTENDER_POOL_SIZE) {
  const count = Math.min(25, Math.max(1, poolSize));
  const hash = await getLabPasswordHash();
  const existing = await User.find({ isLabPersona: true })
    .sort({ email: 1 })
    .limit(count)
    .select("_id name email")
    .lean();

  if (existing.length < count) {
    const bulkOps = [];
    for (let i = 1; i <= count; i += 1) {
      const num = String(i).padStart(2, "0");
      const email = `lab-contender-${num}@tatkalengine.local`;
      bulkOps.push({
        updateOne: {
          filter: { email },
          update: {
            $setOnInsert: {
              name: `Lab Contender ${num}`,
              email,
              passwordHash: hash,
              isDemoPersona: false,
              isLabPersona: true
            }
          },
          upsert: true
        }
      });
    }
    await User.bulkWrite(bulkOps, { ordered: false });
  }

  const users =
    existing.length >= count
      ? existing
      : await User.find({ isLabPersona: true })
          .sort({ email: 1 })
          .limit(count)
          .select("_id name email")
          .lean();

  return users.map((u) => ({
    userId: String(u._id),
    label: u.name,
    token: signAuthToken(u._id)
  }));
}

/**
 * Releases ONLY HELD units whose holdToken & heldBy match holds created by this lab run in one bulk batch.
 * Never touches BOOKED inventory or holds belonging to unrelated users/tokens.
 */
async function releaseLabRunHolds({ dropId, unitId, winningHolds = [] }) {
  if (!Array.isArray(winningHolds) || winningHolds.length === 0) {
    return 0;
  }

  const bulkOps = [];
  for (const win of winningHolds) {
    if (!win?.holdToken || !win?.userId) continue;
    const targetUnitId = win.unitId || unitId;
    if (!targetUnitId) continue;
    bulkOps.push({
      updateOne: {
        filter: {
          _id: targetUnitId,
          dropId,
          status: "HELD",
          holdToken: win.holdToken,
          heldBy: win.userId
        },
        update: {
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
      }
    });
  }

  if (bulkOps.length === 0) return 0;
  const res = await InventoryUnit.bulkWrite(bulkOps, { ordered: false });
  return res.modifiedCount || 0;
}

async function releaseLabMovieSeatHolds({ showId, winningHolds = [] }) {
  if (!Array.isArray(winningHolds) || winningHolds.length === 0) {
    return 0;
  }

  const bulkOps = [];
  for (const win of winningHolds) {
    if (!win?.holdToken || !win?.userId || !win?.unitId) continue;
    bulkOps.push({
      updateOne: {
        filter: {
          _id: win.unitId,
          showId,
          status: "HELD",
          holdToken: win.holdToken,
          heldBy: win.userId
        },
        update: {
          $set: {
            status: "AVAILABLE",
            heldBy: null,
            heldByName: null,
            holdToken: null,
            holdExpiresAt: null
          },
          $inc: { version: 1 }
        }
      }
    });
  }

  if (bulkOps.length === 0) return 0;
  const res = await MovieSeat.bulkWrite(bulkOps, { ordered: false });
  return res.modifiedCount || 0;
}

/**
 * Provisions a dedicated lab-owned disposable unit for storm demonstrations.
 * Marked isLabDisposable: true so customer Drop Catalog & waitlist flows ignore it completely.
 */
async function createDisposableUnit({ dropSlug, user, seatCount = 1 }) {
  const cleanSlug = String(dropSlug || "").trim().toLowerCase();
  const drop = await DropEvent.findOne({ slug: cleanSlug });

  if (!drop) {
    throw createHttpError(404, `Drop '${dropSlug}' not found.`, "DROP_NOT_FOUND");
  }

  const boundedSeats = Math.min(25, Math.max(1, Number.parseInt(seatCount, 10) || 1));
  const labRunId = `LAB-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const defaultSection = drop.sections?.[0] || { tierCode: "LAB", priceInr: 100 };

  const docs = Array.from({ length: boundedSeats }, (_, idx) => ({
    dropId: drop._id,
    unitCode: `${labRunId}-U${idx + 1}`,
    sectionCode: defaultSection.tierCode,
    rowGroup: "Lab Sandbox",
    positionTag: "DISPOSABLE",
    priceInr: Number(defaultSection.priceInr || 0),
    status: "AVAILABLE",
    version: 0,
    isLabDisposable: true,
    labRunId
  }));

  const createdUnits = await InventoryUnit.insertMany(docs);
  const primaryUnit = createdUnits[0];

  await recordTelemetrySafe({
    dropId: drop._id,
    action: "LAB_UNIT_PROVISIONED",
    unitCode: createdUnits.map((u) => u.unitCode).join(","),
    actorName: user?.name || "Lab Runner",
    statusCode: 201,
    latencyMs: 0,
    detail: `Created ${createdUnits.length} disposable sandbox unit(s) (${labRunId})`,
    isLabTelemetry: true,
    labRunId
  });

  return {
    labRunId,
    dropSlug: drop.slug,
    dropTitle: drop.title,
    seatCount: createdUnits.length,
    unitId: String(primaryUnit._id),
    unitCode: primaryUnit.unitCode,
    unitIds: createdUnits.map((u) => String(u._id)),
    unitCodes: createdUnits.map((u) => u.unitCode),
    sectionCode: primaryUnit.sectionCode,
    priceInr: primaryUnit.priceInr,
    isLabDisposable: true
  };
}

/**
 * Demonstrates an intentionally unsafe naive in-memory check-then-act race (TOCTOU)
 * side-by-side against the real TatkalEngine atomic hold engine on a disposable DB unit.
 */
async function runNaiveVsSafe({
  dropSlug = "12289-csmt-nagpur-duronto",
  requestCount = 25,
  baseUrl,
  user
}) {
  const reqNum = Number(requestCount);
  if (!Number.isInteger(reqNum) || reqNum < MIN_NAIVE_SAFE_REQUESTS || reqNum > MAX_NAIVE_SAFE_REQUESTS) {
    throw createHttpError(
      400,
      `requestCount for naive-vs-safe must be an integer between ${MIN_NAIVE_SAFE_REQUESTS} and ${MAX_NAIVE_SAFE_REQUESTS}.`,
      "INVALID_REQUEST_COUNT"
    );
  }

  const cleanSlug = String(dropSlug || "").trim().toLowerCase();
  const drop = await DropEvent.findOne({ slug: cleanSlug });
  if (!drop) {
    throw createHttpError(404, `Drop '${dropSlug}' not found.`, "DROP_NOT_FOUND");
  }

  const startedAt = performance.now();

  // 1. Intentionally Unsafe Naive In-Memory Read-Then-Write (NEVER touches production MongoDB data)
  const naiveDemoState = {
    unitCode: "NAIVE-DEMO-ONLY",
    status: "AVAILABLE",
    winners: []
  };

  async function runUnsafeNaiveContender(idx) {
    const start = performance.now();
    // Unsafe read before async microtask yield (TOCTOU gap)
    const observedAvailable = naiveDemoState.status === "AVAILABLE";
    await Promise.resolve();

    if (observedAvailable) {
      naiveDemoState.status = "HELD";
      const winnerName = `Naive Contender #${idx + 1}`;
      naiveDemoState.winners.push(winnerName);
      return { outcome: "SUCCESS", latencyMs: Number((performance.now() - start).toFixed(2)), winnerName };
    }
    return { outcome: "CONFLICT", latencyMs: Number((performance.now() - start).toFixed(2)) };
  }

  const naiveStart = performance.now();
  const naiveResults = await Promise.all(
    Array.from({ length: reqNum }, (_, idx) => runUnsafeNaiveContender(idx))
  );
  const naiveElapsedMs = Number((performance.now() - naiveStart).toFixed(2));
  const naiveWinners = naiveDemoState.winners.length;
  const naiveDuplicates = Math.max(0, naiveWinners - 1);

  // 2. Real TatkalEngine Safe Atomic Comparison using an isolated disposable DB unit
  const disposable = await createDisposableUnit({ dropSlug: drop.slug, user });
  const identities = await ensureLabContenderPool(Math.min(LAB_CONTENDER_POOL_SIZE, reqNum));

  let stormResult = null;
  try {
    stormResult = await runHttpHoldStorm({
      baseUrl,
      dropSlug: drop.slug,
      unitId: disposable.unitId,
      requestCount: reqNum,
      concurrency: Math.min(20, reqNum),
      identities,
      labRunId: disposable.labRunId
    });
  } finally {
    if (stormResult?.winningHolds?.length) {
      await releaseLabRunHolds({
        dropId: drop._id,
        unitId: disposable.unitId,
        winningHolds: stormResult.winningHolds
      });
    }
    await InventoryUnit.deleteOne({
      _id: disposable.unitId,
      isLabDisposable: true,
      status: { $ne: "BOOKED" }
    });
  }

  const totalElapsedMs = Number((performance.now() - startedAt).toFixed(2));

  await recordTelemetrySafe({
    dropId: drop._id,
    action: "LAB_NAIVE_VS_SAFE",
    unitCode: disposable.unitCode,
    actorName: user?.name || "Lab Runner",
    statusCode: 200,
    latencyMs: totalElapsedMs,
    detail: `Naive winners=${naiveWinners} (dup=${naiveDuplicates}) vs Safe holds=${stormResult.metrics.successCount} (conflicts=${stormResult.metrics.conflictCount})`,
    isLabTelemetry: true,
    labRunId: disposable.labRunId
  });

  return {
    simulationLabel: "EDUCATIONAL_SIMULATION",
    dropSlug: drop.slug,
    dropTitle: drop.title,
    labRunId: disposable.labRunId,
    naiveRequestCount: reqNum,
    naiveSimulatedWinners: naiveWinners,
    naiveDuplicateCount: naiveDuplicates,
    naiveWinnerSample: naiveDemoState.winners.slice(0, 8),
    naiveElapsedMs,
    naiveNotice:
      "Intentionally unsafe in-memory TOCTOU simulation ONLY. Never runs against production inventory.",
    safeRequestCount: stormResult.metrics.totalRequests,
    safeSuccessfulHolds: stormResult.metrics.successCount,
    safeConflicts: stormResult.metrics.conflictCount,
    safeRateLimited: stormResult.metrics.rateLimitedCount,
    safeErrors: stormResult.metrics.errorCount,
    safeDuplicateBookingCount: stormResult.metrics.duplicateBookingCount,
    safeWinner: stormResult.winningHolds[0]?.contenderLabel || null,
    safeMetrics: stormResult.metrics,
    executionDurationMs: totalElapsedMs
  };
}

/**
 * Executes a bounded real HTTP concurrency storm targeting one MongoDB InventoryUnit
 * via the live /api/bookings/hold API and cleans up only holds acquired by this storm.
 */
async function runConcurrencyStorm({
  dropSlug,
  unitId = null,
  unitIds = null,
  seatCount = 1,
  requestCount = 100,
  concurrency = 25,
  simultaneousUsers = null,
  singleIdentity = false,
  scenario = "CONCURRENCY_STORM",
  baseUrl,
  user,
  io = null
}) {
  const reqCountNum = Number(requestCount);
  if (!Number.isInteger(reqCountNum) || reqCountNum < MIN_STORM_REQUESTS || reqCountNum > MAX_STORM_REQUESTS) {
    throw createHttpError(
      400,
      `requestCount must be an integer between ${MIN_STORM_REQUESTS} and ${MAX_STORM_REQUESTS}.`,
      "INVALID_REQUEST_COUNT"
    );
  }

  const cleanSlug = String(dropSlug || "").trim().toLowerCase();
  const drop = await DropEvent.findOne({ slug: cleanSlug });
  if (!drop) {
    throw createHttpError(404, `Drop '${dropSlug}' not found.`, "DROP_NOT_FOUND");
  }

  const rawUnitList =
    Array.isArray(unitIds) && unitIds.length > 0 ? unitIds : unitId ? [unitId] : [];
  if (rawUnitList.length === 0) {
    throw createHttpError(400, "Valid unitId or unitIds array is required.", "MISSING_TARGET_UNIT");
  }

  const cleanUnitIds = rawUnitList.map((id) => assertValidObjectId(id, "unitId"));
  const targetUnits = await InventoryUnit.find({ _id: { $in: cleanUnitIds } }).lean();
  if (targetUnits.length !== cleanUnitIds.length) {
    throw createHttpError(404, "Target inventory unit not found.", "INVENTORY_UNIT_NOT_FOUND");
  }

  if (targetUnits.some((u) => String(u.dropId) !== String(drop._id))) {
    throw createHttpError(
      400,
      "Target inventory unit does not belong to the requested drop.",
      "UNIT_DROP_MISMATCH"
    );
  }

  const targetUnit = targetUnits[0];
  const labRunId = targetUnit.labRunId || `STORM-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const poolSize = Math.min(25, Math.max(1, Number.parseInt(simultaneousUsers, 10) || LAB_CONTENDER_POOL_SIZE));

  const identities = singleIdentity
    ? [{ userId: user.id, label: user.name, token: signAuthToken(user._id) }]
    : await ensureLabContenderPool(poolSize);

  if (io) {
    io.to(`user:${user.id}`).emit("lab:run-started", {
      labRunId,
      dropSlug: drop.slug,
      unitCode: targetUnit.unitCode,
      requestCount: reqCountNum,
      timestamp: new Date().toISOString()
    });
  }

  const startedAtIso = new Date().toISOString();
  let stormResult = null;
  let cleanupReleasedCount = 0;
  let integrityReport = null;

  try {
    stormResult = await runHttpHoldStorm({
      baseUrl,
      dropSlug: drop.slug,
      unitId: targetUnit._id,
      unitIds: cleanUnitIds,
      requestCount: reqCountNum,
      concurrency: Number(concurrency || 25),
      identities,
      labRunId,
      onProgress: io
        ? ({ completed, total }) => {
            io.to(`user:${user.id}`).emit("lab:request-completed", {
              labRunId,
              completed,
              total,
              timestamp: new Date().toISOString()
            });
          }
        : null
    });

    const postRunUnits = await InventoryUnit.find({ _id: { $in: cleanUnitIds } })
      .select("_id status holdToken")
      .lean();
    const runHoldTokens = new Set((stormResult.winningHolds || []).map((w) => w.holdToken));
    const reservedByThisRun = postRunUnits.filter(
      (u) => u.status === "HELD" && u.holdToken && runHoldTokens.has(u.holdToken)
    ).length;
    const remainingAvailable = postRunUnits.filter((u) => u.status === "AVAILABLE").length;
    const occupiedTotal = postRunUnits.filter((u) => u.status !== "AVAILABLE").length;
    const overAllocated = stormResult.metrics.successCount > targetUnits.length || occupiedTotal > targetUnits.length;

    integrityReport = {
      availableSeatsConfigured: targetUnits.length,
      seatsWonByStorm: stormResult.metrics.successCount,
      reservedVerifiedInDb: reservedByThisRun,
      remainingAvailableInDb: remainingAvailable,
      occupiedTotalInDb: occupiedTotal,
      duplicateAllocations: stormResult.metrics.duplicateBookingCount,
      inventoryMismatch:
        overAllocated || stormResult.metrics.duplicateBookingCount > 0 || remainingAvailable < 0,
      consistencyVerified:
        !overAllocated && stormResult.metrics.duplicateBookingCount === 0 && remainingAvailable >= 0
    };
  } finally {
    if (stormResult?.winningHolds?.length) {
      cleanupReleasedCount = await releaseLabRunHolds({
        dropId: drop._id,
        unitId: targetUnit._id,
        winningHolds: stormResult.winningHolds
      });
    }
  }

  const finishedAtIso = new Date().toISOString();

  await recordTelemetrySafe({
    dropId: drop._id,
    action: "LAB_STORM_SUMMARY",
    unitCode: targetUnits.length === 1 ? targetUnit.unitCode : `${targetUnits.length} units`,
    actorName: user?.name || "Lab Runner",
    statusCode: 200,
    latencyMs: stormResult.metrics.p95Ms || 0,
    detail: `${scenario || "STORM"} seats=${targetUnits.length} n=${reqCountNum}: ok=${stormResult.metrics.successCount}, 409=${stormResult.metrics.conflictCount}, 429=${stormResult.metrics.rateLimitedCount}, err=${stormResult.metrics.errorCount}, avg=${stormResult.metrics.avgLatencyMs}ms, rps=${stormResult.metrics.requestsPerSecond}`,
    isLabTelemetry: true,
    labRunId
  });

  if (io) {
    io.to(`user:${user.id}`).emit("lab:run-finished", {
      labRunId,
      dropSlug: drop.slug,
      unitCode: targetUnit.unitCode,
      metrics: stormResult.metrics,
      timestamp: finishedAtIso
    });
  }

  return {
    simulationLabel: "BOUNDED_HTTP_STORM",
    scenario: scenario || (targetUnits.length > 1 ? "MULTI_SEAT_FLASH_DROP" : "SINGLE_SEAT_CONTENTION"),
    startedAt: startedAtIso,
    finishedAt: finishedAtIso,
    labRunId,
    dropSlug: drop.slug,
    dropTitle: drop.title,
    seatCount: targetUnits.length,
    simultaneousUsersUsed: identities.length,
    unitId: String(targetUnit._id),
    unitCode: targetUnit.unitCode,
    unitIds: cleanUnitIds,
    isLabDisposable: targetUnits.every((u) => Boolean(u.isLabDisposable)),
    concurrencyUsed: stormResult.concurrencyUsed,
    metrics: stormResult.metrics,
    integrity: integrityReport,
    latencyBuckets: stormResult.latencyBuckets || buildLatencyBuckets([]),
    statusBreakdown: stormResult.statusBreakdown,
    cleanupReleasedCount
  };
}

/**
 * Safely deletes ONLY lab-owned disposable InventoryUnits and lab-tagged TelemetryLog entries.
 * Strictly requires explicit confirmation and a valid identifier (labRunId, disposableUnitId, or explicit ALL_DISPOSABLE scope).
 */
async function resetLabData({
  confirm,
  labRunId = null,
  disposableUnitId = null,
  resetScope = null,
  user
}) {
  if (confirm !== true) {
    throw createHttpError(
      400,
      "Explicit confirm: true confirmation is required to reset lab data.",
      "RESET_CONFIRMATION_REQUIRED"
    );
  }

  const cleanRunId = labRunId ? String(labRunId).trim() : "";
  const cleanUnitId = disposableUnitId ? String(disposableUnitId).trim() : "";
  const cleanScope = resetScope ? String(resetScope).trim().toUpperCase() : "";

  if (!cleanRunId && !cleanUnitId && cleanScope !== "ALL_DISPOSABLE") {
    throw createHttpError(
      400,
      "Provide a valid labRunId, disposableUnitId, or resetScope='ALL_DISPOSABLE'.",
      "MISSING_RESET_TARGET"
    );
  }

  if (cleanRunId && !/^[A-Za-z0-9_-]{4,64}$/.test(cleanRunId)) {
    throw createHttpError(400, "Invalid labRunId format.", "INVALID_LAB_RUN_ID");
  }

  const unitFilter = { isLabDisposable: true, status: { $ne: "BOOKED" } };
  const telemetryFilter = { isLabTelemetry: true };

  if (cleanUnitId) {
    const validId = assertValidObjectId(cleanUnitId, "disposableUnitId");
    const target = await InventoryUnit.findById(validId).select("_id isLabDisposable labRunId").lean();
    if (target && !target.isLabDisposable) {
      throw createHttpError(
        403,
        "Refused: Only lab-owned disposable inventory units can be reset. Customer inventory is protected.",
        "PRODUCTION_INVENTORY_PROTECTED"
      );
    }
    unitFilter._id = validId;
    if (target?.labRunId) {
      telemetryFilter.labRunId = target.labRunId;
    }
  } else if (cleanRunId) {
    unitFilter.labRunId = cleanRunId;
    telemetryFilter.labRunId = cleanRunId;
  }

  const [unitRes, movieSeatRes, telemetryRes] = await Promise.all([
    InventoryUnit.deleteMany(unitFilter),
    MovieSeat.deleteMany({ isLabDisposable: true, status: { $ne: "BOOKED" }, ...(cleanRunId ? { labRunId: cleanRunId } : {}) }),
    cleanUnitId && !telemetryFilter.labRunId
      ? Promise.resolve({ deletedCount: 0 })
      : TelemetryLog.deleteMany(telemetryFilter)
  ]);

  return {
    resetScope: cleanUnitId ? "DISPOSABLE_UNIT" : cleanRunId ? "LAB_RUN" : "ALL_DISPOSABLE",
    labRunId: cleanRunId || null,
    disposableUnitsDeleted: (unitRes.deletedCount || 0) + (movieSeatRes.deletedCount || 0),
    labTelemetryDeleted: telemetryRes.deletedCount || 0,
    triggeredBy: user?.name || "Lab Operator"
  };
}

/**
 * Student-friendly Movie Seat Concurrency Demo:
 * Proves on a disposable MovieSeat (e.g., F10) why naive read-then-write allows double booking,
 * while MongoDB conditional findOneAndUpdate enforces exact single-winner locking.
 */
async function runMovieConcurrencyDemo({
  contenderCount = 10,
  baseUrl,
  user
} = {}) {
  const count = Math.min(25, Math.max(2, Number.parseInt(contenderCount, 10) || 10));
  const startedAt = performance.now();

  let show = await MovieShow.findOne({}).sort({ dateIso: 1 }).lean();
  if (!show) {
    const { seedMoviesAndCinemas } = require("./movieSeedService");
    await seedMoviesAndCinemas({ moviesLimitForShows: 1 });
    show = await MovieShow.findOne({}).sort({ dateIso: 1 }).lean();
  }
  if (!show) {
    throw createHttpError(404, "No movie show available for concurrency demonstration.", "SHOW_NOT_FOUND");
  }

  const labRunId = `MVLAB-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const seatCode = `F10-${labRunId}`;
  const disposableSeat = await MovieSeat.create({
    showId: show._id,
    movieId: show.movieId,
    seatCode,
    rowLabel: "Z",
    colNumber: 99,
    category: "PREMIUM",
    priceInr: 350,
    status: "AVAILABLE",
    version: 0,
    isLabDisposable: true,
    labRunId
  });

  // 1. Naive TOCTOU in-memory simulation (read-check-sleep-write)
  let naiveSeatAvailable = true;
  const naiveWinners = [];
  await Promise.all(
    Array.from({ length: count }, async (_, idx) => {
      if (naiveSeatAvailable) {
        await new Promise((resolve) => setTimeout(resolve, 6));
        naiveSeatAvailable = false;
        naiveWinners.push(`Patron #${idx + 1}`);
      }
    })
  );

  // 2. Real TatkalEngine atomic hold race via HTTP against the disposable MovieSeat
  const contenders = await ensureLabContenderPool(Math.min(15, count));
  const holdUrl = `${baseUrl}/api/movies/shows/${String(show._id)}/hold`;
  const raceStartMs = performance.now();

  let responses = [];
  let winners = [];
  let conflicts = 0;
  let rateLimited = 0;
  let errors = 0;

  try {
    responses = await Promise.all(
      Array.from({ length: count }, async (_, idx) => {
        const contender = contenders[idx % contenders.length];
        const reqStart = performance.now();
        try {
          const res = await fetch(holdUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${contender.token}`
            },
            body: JSON.stringify({
              seatIds: [String(disposableSeat._id)]
            })
          });
          const body = await res.json().catch(() => ({}));
          return {
            status: res.status,
            outcome:
              res.status === 201 || res.status === 200
                ? "SUCCESS"
                : res.status === 409
                ? "CONFLICT"
                : res.status === 429
                ? "RATE_LIMITED"
                : "ERROR",
            latencyMs: Number((performance.now() - reqStart).toFixed(2)),
            winnerLabel: contender.label,
            holdToken: body?.holdToken || null,
            userId: contender.userId
          };
        } catch {
          return {
            status: 0,
            outcome: "ERROR",
            latencyMs: Number((performance.now() - reqStart).toFixed(2))
          };
        }
      })
    );

    winners = responses.filter((r) => r.status === 201);
    conflicts = responses.filter((r) => r.status === 409).length;
    rateLimited = responses.filter((r) => r.status === 429).length;
    errors = responses.filter((r) => r.status !== 201 && r.status !== 409 && r.status !== 429).length;
  } finally {
    for (const w of winners) {
      if (w.holdToken && w.userId) {
        await MovieSeat.updateOne(
          { _id: disposableSeat._id, holdToken: w.holdToken, heldBy: w.userId },
          {
            $set: {
              status: "AVAILABLE",
              heldBy: null,
              heldByName: null,
              holdToken: null,
              holdExpiresAt: null
            },
            $inc: { version: 1 }
          }
        );
      }
    }
  }

  const raceElapsedMs = performance.now() - raceStartMs;
  const metrics = calculateBenchmarkMetrics(responses, raceElapsedMs);
  const latencyBuckets = buildLatencyBuckets(responses);

  await recordTelemetrySafe({
    action: "LAB_MOVIE_CONCURRENCY_DEMO",
    unitCode: disposableSeat.seatCode,
    actorName: user?.name || "Lab Operator",
    statusCode: 200,
    latencyMs: Number((performance.now() - startedAt).toFixed(2)),
    detail: `Movie seat race (${count} requests): Naive=${naiveWinners.length} winners vs Safe=${winners.length} winner, ${conflicts} conflicts, avg=${metrics.avgLatencyMs}ms`,
    isLabTelemetry: true,
    labRunId
  });

  return {
    labRunId,
    scenario: "MOVIE_SEAT_RACE",
    seatLabel: "F10 (Disposable Sandbox Seat)",
    disposableSeatCode: disposableSeat.seatCode,
    showCode: show.showCode,
    contenderCount: count,
    naiveSimulatedWinners: naiveWinners.length,
    naiveDuplicates: Math.max(0, naiveWinners.length - 1),
    safeSuccessfulHolds: winners.length,
    safeConflicts: conflicts,
    safeRateLimited: rateLimited,
    safeErrors: errors,
    safeDuplicateCount: Math.max(0, winners.length - 1),
    safeWinner: winners[0]?.winnerLabel || null,
    avgLatencyMs: metrics.avgLatencyMs ?? 0,
    metrics,
    latencyBuckets
  };
}

/**
 * Executes a bounded real HTTP concurrency storm targeting disposable MovieSeat records
 * via the live /api/movies/shows/:showId/hold endpoint and verifies DB consistency.
 */
async function runMovieStorm({
  showId = null,
  seatCount = 10,
  requestCount = 100,
  concurrency = 25,
  simultaneousUsers = 20,
  singleIdentity = false,
  scenario = "MOVIE_MULTI_SEAT_STORM",
  baseUrl,
  user,
  io = null
} = {}) {
  const reqCountNum = Number(requestCount);
  if (!Number.isInteger(reqCountNum) || reqCountNum < MIN_STORM_REQUESTS || reqCountNum > MAX_STORM_REQUESTS) {
    throw createHttpError(
      400,
      `requestCount must be an integer between ${MIN_STORM_REQUESTS} and ${MAX_STORM_REQUESTS}.`,
      "INVALID_REQUEST_COUNT"
    );
  }

  let show = showId
    ? await MovieShow.findById(assertValidObjectId(showId, "showId")).lean()
    : await MovieShow.findOne({}).sort({ dateIso: 1 }).lean();

  if (!show && !showId) {
    const { seedMoviesAndCinemas } = require("./movieSeedService");
    await seedMoviesAndCinemas({ moviesLimitForShows: 1 });
    show = await MovieShow.findOne({}).sort({ dateIso: 1 }).lean();
  }
  if (!show) {
    throw createHttpError(404, "No movie show available for concurrency test.", "SHOW_NOT_FOUND");
  }

  const Movie = require("../models/Movie");
  const movieDoc = await Movie.findById(show.movieId).select("title").lean();
  const movieTitle = movieDoc?.title || "Multiplex Show";

  const boundedSeats = Math.min(25, Math.max(1, Number.parseInt(seatCount, 10) || 10));
  const labRunId = `MVST-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

  const seatDocs = Array.from({ length: boundedSeats }, (_, idx) => ({
    showId: show._id,
    movieId: show.movieId,
    seatCode: `${labRunId}-S${idx + 1}`,
    rowLabel: "LAB",
    colNumber: idx + 1,
    category: "STANDARD",
    priceInr: 220,
    status: "AVAILABLE",
    version: 0,
    isLabDisposable: true,
    labRunId
  }));

  const createdSeats = await MovieSeat.insertMany(seatDocs);
  const cleanSeatIds = createdSeats.map((s) => String(s._id));
  const poolSize = Math.min(25, Math.max(1, Number.parseInt(simultaneousUsers, 10) || LAB_CONTENDER_POOL_SIZE));

  const identities = singleIdentity
    ? [{ userId: user.id, label: user.name, token: signAuthToken(user._id) }]
    : await ensureLabContenderPool(poolSize);

  if (io) {
    io.to(`user:${user.id}`).emit("lab:run-started", {
      labRunId,
      system: "MOVIE",
      showCode: show.showCode,
      requestCount: reqCountNum,
      timestamp: new Date().toISOString()
    });
  }

  const startedAtIso = new Date().toISOString();
  let stormResult = null;
  let cleanupReleasedCount = 0;
  let integrityReport = null;

  try {
    stormResult = await runHttpHoldStorm({
      baseUrl,
      targetType: "MOVIE",
      showId: String(show._id),
      unitIds: cleanSeatIds,
      requestCount: reqCountNum,
      concurrency: Number(concurrency || 25),
      identities,
      labRunId,
      onProgress: io
        ? ({ completed, total }) => {
            io.to(`user:${user.id}`).emit("lab:request-completed", {
              labRunId,
              completed,
              total,
              timestamp: new Date().toISOString()
            });
          }
        : null
    });

    const postRunSeats = await MovieSeat.find({ _id: { $in: createdSeats.map((s) => s._id) } })
      .select("_id status holdToken")
      .lean();
    const runHoldTokens = new Set((stormResult.winningHolds || []).map((w) => w.holdToken));
    const reservedByThisRun = postRunSeats.filter(
      (s) => s.status === "HELD" && s.holdToken && runHoldTokens.has(s.holdToken)
    ).length;
    const remainingAvailable = postRunSeats.filter((s) => s.status === "AVAILABLE").length;
    const occupiedTotal = postRunSeats.filter((s) => s.status !== "AVAILABLE").length;
    const overAllocated =
      stormResult.metrics.successCount > createdSeats.length || occupiedTotal > createdSeats.length;

    integrityReport = {
      availableSeatsConfigured: createdSeats.length,
      seatsWonByStorm: stormResult.metrics.successCount,
      reservedVerifiedInDb: reservedByThisRun,
      remainingAvailableInDb: remainingAvailable,
      occupiedTotalInDb: occupiedTotal,
      duplicateAllocations: stormResult.metrics.duplicateBookingCount,
      inventoryMismatch:
        overAllocated || stormResult.metrics.duplicateBookingCount > 0 || remainingAvailable < 0,
      consistencyVerified:
        !overAllocated && stormResult.metrics.duplicateBookingCount === 0 && remainingAvailable >= 0
    };
  } finally {
    if (stormResult?.winningHolds?.length) {
      cleanupReleasedCount = await releaseLabMovieSeatHolds({
        showId: show._id,
        winningHolds: stormResult.winningHolds
      });
    }
  }

  const finishedAtIso = new Date().toISOString();

  await recordTelemetrySafe({
    action: "LAB_MOVIE_STORM_SUMMARY",
    unitCode: createdSeats.length === 1 ? createdSeats[0].seatCode : `${createdSeats.length} seats`,
    actorName: user?.name || "Lab Runner",
    statusCode: 200,
    latencyMs: stormResult.metrics.p95Ms || 0,
    detail: `Movie storm (${movieTitle}) seats=${createdSeats.length} n=${reqCountNum}: ok=${stormResult.metrics.successCount}, 409=${stormResult.metrics.conflictCount}, 429=${stormResult.metrics.rateLimitedCount}, err=${stormResult.metrics.errorCount}`,
    isLabTelemetry: true,
    labRunId
  });

  if (io) {
    io.to(`user:${user.id}`).emit("lab:run-finished", {
      labRunId,
      system: "MOVIE",
      showCode: show.showCode,
      metrics: stormResult.metrics,
      timestamp: finishedAtIso
    });
  }

  return {
    simulationLabel: "BOUNDED_HTTP_MOVIE_STORM",
    system: "MOVIE",
    scenario,
    startedAt: startedAtIso,
    finishedAt: finishedAtIso,
    labRunId,
    movieTitle,
    showCode: show.showCode,
    showId: String(show._id),
    seatCount: createdSeats.length,
    simultaneousUsersUsed: identities.length,
    unitCode: createdSeats.length === 1 ? createdSeats[0].seatCode : `${createdSeats.length} disposable seats`,
    isLabDisposable: true,
    concurrencyUsed: stormResult.concurrencyUsed,
    metrics: stormResult.metrics,
    integrity: integrityReport,
    latencyBuckets: stormResult.latencyBuckets || buildLatencyBuckets([]),
    statusBreakdown: stormResult.statusBreakdown,
    cleanupReleasedCount
  };
}

module.exports = {
  MIN_STORM_REQUESTS,
  MAX_STORM_REQUESTS,
  MIN_NAIVE_SAFE_REQUESTS,
  MAX_NAIVE_SAFE_REQUESTS,
  ensureLabContenderPool,
  releaseLabRunHolds,
  releaseLabMovieSeatHolds,
  createDisposableUnit,
  runNaiveVsSafe,
  runConcurrencyStorm,
  runMovieStorm,
  runMovieConcurrencyDemo,
  resetLabData
};
