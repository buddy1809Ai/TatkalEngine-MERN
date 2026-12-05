const asyncHandler = require("../utils/asyncHandler");
const labService = require("../services/labService");
const telemetryService = require("../services/telemetryService");

function resolveLocalBaseUrl(req) {
  const configured = req.app.get("labBaseUrl");
  if (configured) return configured;

  const port = req.socket?.localPort || Number(process.env.PORT || 5000);
  const addr = req.socket?.localAddress || "";
  const host = addr === "::1" ? "[::1]" : "127.0.0.1";
  return `http://${host}:${port}`;
}

const provisionDisposableUnit = asyncHandler(async (req, res) => {
  const { dropSlug, seatCount } = req.body || {};
  const result = await labService.createDisposableUnit({
    dropSlug,
    seatCount,
    user: req.user
  });

  res.status(201).json({
    success: true,
    ...result
  });
});

const runNaiveVsSafe = asyncHandler(async (req, res) => {
  const { dropSlug, requestCount } = req.body || {};
  const result = await labService.runNaiveVsSafe({
    dropSlug,
    requestCount,
    baseUrl: resolveLocalBaseUrl(req),
    user: req.user
  });

  res.status(200).json({
    success: true,
    ...result
  });
});

const runConcurrencyStorm = asyncHandler(async (req, res) => {
  const {
    dropSlug,
    unitId,
    unitIds,
    seatCount,
    requestCount,
    concurrency,
    simultaneousUsers,
    singleIdentity,
    scenario
  } = req.body || {};
  const io = req.app.get("io") || null;

  const result = await labService.runConcurrencyStorm({
    dropSlug,
    unitId,
    unitIds,
    seatCount,
    requestCount,
    concurrency,
    simultaneousUsers,
    singleIdentity: Boolean(singleIdentity),
    scenario,
    baseUrl: resolveLocalBaseUrl(req),
    user: req.user,
    io
  });

  res.status(200).json({
    success: true,
    ...result
  });
});

const getTelemetry = asyncHandler(async (req, res) => {
  const { limit, dropSlug, action, sinceMinutes, from, to, onlyLab } = req.query || {};
  const data = await telemetryService.getTelemetryLogs({
    limit,
    dropSlug,
    action,
    sinceMinutes,
    from,
    to,
    onlyLab
  });

  res.status(200).json({
    success: true,
    ...data
  });
});

const resetLab = asyncHandler(async (req, res) => {
  const { confirm, labRunId, disposableUnitId, resetScope } = req.body || {};
  const summary = await labService.resetLabData({
    confirm,
    labRunId,
    disposableUnitId,
    resetScope,
    user: req.user
  });

  res.status(200).json({
    success: true,
    ...summary
  });
});

const runMovieConcurrencyDemo = asyncHandler(async (req, res) => {
  const { contenderCount } = req.body || {};
  const result = await labService.runMovieConcurrencyDemo({
    contenderCount,
    baseUrl: resolveLocalBaseUrl(req),
    user: req.user
  });

  res.status(200).json({
    success: true,
    ...result
  });
});

const runMovieStorm = asyncHandler(async (req, res) => {
  const {
    showId,
    seatCount,
    requestCount,
    concurrency,
    simultaneousUsers,
    singleIdentity,
    scenario
  } = req.body || {};
  const io = req.app.get("io") || null;

  const result = await labService.runMovieStorm({
    showId,
    seatCount,
    requestCount,
    concurrency,
    simultaneousUsers,
    singleIdentity: Boolean(singleIdentity),
    scenario,
    baseUrl: resolveLocalBaseUrl(req),
    user: req.user,
    io
  });

  res.status(200).json({
    success: true,
    ...result
  });
});

module.exports = {
  provisionDisposableUnit,
  runNaiveVsSafe,
  runConcurrencyStorm,
  runMovieStorm,
  runMovieConcurrencyDemo,
  getTelemetry,
  resetLab
};
