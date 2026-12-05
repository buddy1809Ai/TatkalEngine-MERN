import { apiRequest } from "./api";

export function provisionDisposableUnit(dropSlug, token, seatCount = 1, signal = undefined) {
  return apiRequest("/api/lab/disposable-unit", {
    method: "POST",
    token,
    body: { dropSlug, seatCount },
    signal
  });
}

export function runNaiveVsSafe({ dropSlug, requestCount }, token, signal = undefined) {
  return apiRequest("/api/lab/naive-vs-safe", {
    method: "POST",
    token,
    body: { dropSlug, requestCount },
    signal,
    timeoutMs: 120000
  });
}

export function runStorm(
  {
    dropSlug,
    unitId = null,
    unitIds = null,
    seatCount = 1,
    requestCount = 100,
    concurrency = 25,
    simultaneousUsers = 15,
    singleIdentity = false,
    scenario = "CONCURRENCY_STORM"
  },
  token,
  signal = undefined
) {
  return apiRequest("/api/lab/storm", {
    method: "POST",
    token,
    body: {
      dropSlug,
      ...(unitId ? { unitId } : {}),
      ...(Array.isArray(unitIds) && unitIds.length > 0 ? { unitIds } : {}),
      seatCount,
      requestCount,
      concurrency,
      simultaneousUsers,
      singleIdentity,
      scenario
    },
    signal,
    timeoutMs: 120000
  });
}

export function getTelemetry({ limit = 50, dropSlug = "", action = "", sinceMinutes = "" } = {}, token) {
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  if (dropSlug) params.set("dropSlug", dropSlug);
  if (action && action !== "ALL") params.set("action", action);
  if (sinceMinutes) params.set("sinceMinutes", String(sinceMinutes));
  return apiRequest(`/api/lab/telemetry?${params.toString()}`, { token });
}

export function resetLab({ confirm, labRunId = null, disposableUnitId = null, resetScope = null }, token) {
  return apiRequest("/api/lab/reset", {
    method: "POST",
    token,
    body: {
      confirm,
      ...(labRunId ? { labRunId } : {}),
      ...(disposableUnitId ? { disposableUnitId } : {}),
      ...(resetScope ? { resetScope } : {})
    }
  });
}

export function runMovieConcurrencyDemo({ contenderCount = 10 }, token, signal = undefined) {
  return apiRequest("/api/lab/movie-concurrency-demo", {
    method: "POST",
    token,
    body: { contenderCount },
    signal,
    timeoutMs: 120000
  });
}

export function runMovieStorm(
  {
    showId = null,
    seatCount = 10,
    requestCount = 100,
    concurrency = 25,
    simultaneousUsers = 20,
    singleIdentity = false,
    scenario = "MOVIE_MULTI_SEAT_STORM"
  },
  token,
  signal = undefined
) {
  return apiRequest("/api/lab/movie-storm", {
    method: "POST",
    token,
    body: {
      ...(showId ? { showId } : {}),
      seatCount,
      requestCount,
      concurrency,
      simultaneousUsers,
      singleIdentity,
      scenario
    },
    signal,
    timeoutMs: 120000
  });
}
