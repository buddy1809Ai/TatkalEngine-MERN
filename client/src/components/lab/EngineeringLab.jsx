import { useState, useEffect, useCallback, useMemo } from "react";
import {
  ShieldCheck,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Trash2,
  FlaskConical,
  History
} from "lucide-react";
import * as authApi from "../../services/authApi";
import * as labApi from "../../services/labApi";
import LabTermTooltip from "./LabTermTooltip";
import ConcurrencyStormRunner from "./ConcurrencyStormRunner";
import NaiveVsSafeDemo from "./NaiveVsSafeDemo";
import LatencyChart from "./LatencyChart";
import TelemetryLog from "./TelemetryLog";
import MovieConcurrencyDemo from "./MovieConcurrencyDemo";

function buildLatestResultView({ latestKind, lastStorm, lastMovieDemo, lastNaiveSafe }) {
  if (!latestKind) return null;

  if (latestKind === "STORM" && lastStorm?.metrics) {
    const m = lastStorm.metrics;
    const integrity = lastStorm.integrity || null;
    const isMovie = lastStorm.system === "MOVIE";
    const seatCount = Number(lastStorm.seatCount || integrity?.availableSeatsConfigured || 1);
    const totalRequests = Number(m.totalRequests || 0);
    const successfulBookings = Number(m.successCount || 0);
    const conflictCount = Number(m.conflictCount || 0);
    const rateLimitedCount = Number(m.rateLimitedCount || 0);
    const errorCount = Number(m.errorCount || 0);
    const rejectedRequests = conflictCount + rateLimitedCount + errorCount;
    const duplicateBookings = Number(
      integrity?.duplicateAllocations ?? m.duplicateBookingCount ?? 0
    );
    const remainingSeats =
      integrity?.remainingAvailableInDb !== undefined
        ? Number(integrity.remainingAvailableInDb)
        : Math.max(0, seatCount - successfulBookings);
    const durationMs = Number(m.totalElapsedMs || 0);

    const verifiedPrevented =
      Boolean(integrity?.consistencyVerified) &&
      duplicateBookings === 0 &&
      !integrity?.inventoryMismatch &&
      errorCount === 0;

    const unitWord = isMovie
      ? seatCount === 1
        ? "movie seat"
        : "movie seats"
      : seatCount === 1
      ? "train berth"
      : "train berths";
    const resWord = successfulBookings === 1 ? "reservation" : "reservations";
    const summaryText = verifiedPrevented
      ? `${totalRequests} requests competed for ${seatCount} ${unitWord}. Only ${successfulBookings} ${resWord} succeeded. No ${isMovie ? "seat" : "berth"} was booked twice.`
      : `${totalRequests} requests competed for ${seatCount} ${unitWord}. ${successfulBookings} ${resWord} completed, ${duplicateBookings} duplicate allocation(s) and ${errorCount} error(s) were recorded.`;

    return {
      runId: lastStorm.labRunId,
      systemLabel: isMovie ? "Movie Booking" : "Railway Booking",
      scenarioLabel: lastStorm.scenario,
      targetContext: isMovie
        ? `${lastStorm.movieTitle || "Movie Show"} (${lastStorm.showCode || ""})`
        : lastStorm.dropSlug,
      unitCode: lastStorm.unitCode,
      concurrencyUsed: lastStorm.concurrencyUsed,
      reservedVerifiedInDb: integrity?.reservedVerifiedInDb ?? successfulBookings,
      totalRequests,
      successfulBookings,
      rejectedRequests,
      duplicateBookings,
      remainingSeats,
      durationLabel: `${durationMs} ms`,
      verifiedPrevented,
      summaryText,
      metrics: m,
      buckets: lastStorm.latencyBuckets || []
    };
  }

  if (latestKind === "MOVIE" && lastMovieDemo) {
    const totalRequests = Number(lastMovieDemo.contenderCount || 0);
    const successfulBookings = Number(lastMovieDemo.safeSuccessfulHolds || 0);
    const rejectedRequests =
      Number(lastMovieDemo.safeConflicts || 0) +
      Number(lastMovieDemo.safeRateLimited || 0) +
      Number(lastMovieDemo.safeErrors || 0);
    const duplicateBookings = Number(lastMovieDemo.safeDuplicateCount || 0);
    const remainingSeats = Math.max(0, 1 - successfulBookings);
    const durationMs = Number(lastMovieDemo.metrics?.totalElapsedMs || 0);

    const verifiedPrevented =
      duplicateBookings === 0 &&
      successfulBookings <= 1 &&
      Number(lastMovieDemo.safeErrors || 0) === 0;

    const summaryText = verifiedPrevented
      ? `${totalRequests} requests competed for 1 cinema seat (${lastMovieDemo.seatLabel || "F10"}). Only ${successfulBookings} reservation succeeded. No seat was booked twice.`
      : `${totalRequests} requests competed for 1 cinema seat. Integrity check recorded ${duplicateBookings} duplicate(s) and ${lastMovieDemo.safeErrors || 0} error(s).`;

    return {
      runId: lastMovieDemo.labRunId,
      systemLabel: "Movie Booking",
      scenarioLabel: lastMovieDemo.scenario || "MOVIE_SEAT_RACE",
      targetContext: lastMovieDemo.showCode || "Multiplex Show",
      unitCode: lastMovieDemo.disposableSeatCode || "F10",
      concurrencyUsed: totalRequests,
      reservedVerifiedInDb: successfulBookings,
      totalRequests,
      successfulBookings,
      rejectedRequests,
      duplicateBookings,
      remainingSeats,
      durationLabel: `${durationMs} ms`,
      verifiedPrevented,
      summaryText,
      metrics: lastMovieDemo.metrics || null,
      buckets: lastMovieDemo.latencyBuckets || []
    };
  }

  if (latestKind === "NAIVE_SAFE" && lastNaiveSafe) {
    const totalRequests = Number(lastNaiveSafe.safeRequestCount || 0);
    const successfulBookings = Number(lastNaiveSafe.safeSuccessfulHolds || 0);
    const rejectedRequests =
      Number(lastNaiveSafe.safeConflicts || 0) +
      Number(lastNaiveSafe.safeRateLimited || 0) +
      Number(lastNaiveSafe.safeErrors || 0);
    const duplicateBookings = Number(lastNaiveSafe.safeDuplicateBookingCount || 0);
    const remainingSeats = Math.max(0, 1 - successfulBookings);
    const durationMs = Number(lastNaiveSafe.executionDurationMs || 0);

    const verifiedPrevented =
      duplicateBookings === 0 &&
      successfulBookings <= 1 &&
      Number(lastNaiveSafe.safeErrors || 0) === 0;

    const summaryText = verifiedPrevented
      ? `${totalRequests} requests competed for 1 berth in Safe Booking mode. Only ${successfulBookings} reservation succeeded (no berth was booked twice), while the Naive simulation allowed ${lastNaiveSafe.naiveSimulatedWinners} winners.`
      : `${totalRequests} requests ran in Naive vs Safe mode, reporting ${duplicateBookings} safe duplicate(s).`;

    return {
      runId: lastNaiveSafe.labRunId,
      systemLabel: "Railway Booking",
      scenarioLabel: "NAIVE_VS_SAFE_TOCTOU",
      targetContext: lastNaiveSafe.dropSlug,
      unitCode: "1 disposable berth",
      concurrencyUsed: totalRequests,
      reservedVerifiedInDb: successfulBookings,
      totalRequests,
      successfulBookings,
      rejectedRequests,
      duplicateBookings,
      remainingSeats,
      durationLabel: `${durationMs} ms`,
      verifiedPrevented,
      summaryText,
      metrics: lastNaiveSafe.safeMetrics || null,
      buckets: []
    };
  }

  return null;
}

export default function EngineeringLab({
  drops = [],
  selectedDrop,
  onSelectSlug,
  token,
  isAuthenticated,
  onRequireAuth,
  healthData: initialHealth = null
}) {
  const [bookingSystem, setBookingSystem] = useState("RAILWAY");
  const [targetSlug, setTargetSlug] = useState(selectedDrop?.slug || "");
  const [latestKind, setLatestKind] = useState(null);
  const [lastStorm, setLastStorm] = useState(null);
  const [lastNaiveSafe, setLastNaiveSafe] = useState(null);
  const [lastMovieDemo, setLastMovieDemo] = useState(null);
  const [experimentHistory, setExperimentHistory] = useState([]);

  const [dbOverview, setDbOverview] = useState({
    activeHolds: 0,
    expiredPendingHolds: 0,
    totalBooked: 0,
    disposableLabUnits: 0
  });
  const [isExperimentRunning, setIsExperimentRunning] = useState(false);
  const [telemetryRefreshTick, setTelemetryRefreshTick] = useState(0);

  const [health, setHealth] = useState(initialHealth);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [systemDetailsOpen, setSystemDetailsOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);

  const [resetConfirmChecked, setResetConfirmChecked] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetNotice, setResetNotice] = useState("");
  const [resetError, setResetError] = useState("");

  useEffect(() => {
    if (initialHealth) setHealth(initialHealth);
  }, [initialHealth]);

  const refreshSystemHealth = useCallback(async () => {
    setCheckingHealth(true);
    try {
      const res = await authApi.getHealth();
      setHealth(res);
    } catch {
      setHealth({
        ready: false,
        status: "unreachable",
        api: { status: "down" },
        database: { connected: false, status: "unreachable" },
        socket: { status: "standby" },
        movieCatalog: { provider: "UNKNOWN", tmdbConfigured: false }
      });
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    if (!health) refreshSystemHealth();
  }, [health, refreshSystemHealth]);

  useEffect(() => {
    if (selectedDrop?.slug) {
      setTargetSlug(selectedDrop.slug);
    } else if (!targetSlug && drops.length > 0) {
      setTargetSlug(drops[0].slug);
    }
  }, [selectedDrop?.slug, drops, targetSlug]);

  useEffect(() => {
    if (!isAuthenticated || !token) return undefined;
    let cancelled = false;
    labApi
      .getTelemetry({ limit: 10 }, token)
      .then((res) => {
        if (!cancelled && res?.overview) {
          setDbOverview({
            activeHolds: Number(res.overview.activeHolds || 0),
            expiredPendingHolds: Number(res.overview.expiredPendingHolds || 0),
            totalBooked: Number(res.overview.totalBooked || 0),
            disposableLabUnits: Number(res.overview.disposableLabUnits || 0)
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, token, telemetryRefreshTick]);

  const recordExperiment = useCallback((entry) => {
    setExperimentHistory((prev) => [entry, ...prev].slice(0, 25));
  }, []);

  const handleStormCompleted = useCallback(
    (res) => {
      setLastStorm(res);
      setLatestKind("STORM");
      const m = res.metrics || {};
      const rejected =
        Number(m.conflictCount || 0) +
        Number(m.rateLimitedCount || 0) +
        Number(m.errorCount || 0);
      const passed =
        Boolean(res.integrity?.consistencyVerified) &&
        Number(res.integrity?.duplicateAllocations ?? m.duplicateBookingCount ?? 0) === 0 &&
        Number(m.errorCount || 0) === 0;

      recordExperiment({
        id: res.labRunId,
        systemLabel: res.system === "MOVIE" ? "Movies" : "Railway",
        timestamp: res.finishedAt || new Date().toISOString(),
        requestCount: Number(m.totalRequests || 0),
        successCount: Number(m.successCount || 0),
        rejectedCount: rejected,
        durationMs: Number(m.totalElapsedMs || 0),
        integrityOk: passed
      });
      setTelemetryRefreshTick((prev) => prev + 1);
    },
    [recordExperiment]
  );

  const handleNaiveSafeCompleted = useCallback(
    (res) => {
      if (res?._kind === "MOVIE") {
        setLastMovieDemo(res);
        setLatestKind("MOVIE");
        const rejected =
          Number(res.safeConflicts || 0) +
          Number(res.safeRateLimited || 0) +
          Number(res.safeErrors || 0);
        const passed =
          Number(res.safeDuplicateCount || 0) === 0 &&
          Number(res.safeSuccessfulHolds || 0) <= 1 &&
          Number(res.safeErrors || 0) === 0;

        recordExperiment({
          id: res.labRunId,
          systemLabel: "Movies",
          timestamp: new Date().toISOString(),
          requestCount: Number(res.contenderCount || 0),
          successCount: Number(res.safeSuccessfulHolds || 0),
          rejectedCount: rejected,
          durationMs: Number(res.metrics?.totalElapsedMs || 0),
          integrityOk: passed
        });
        setTelemetryRefreshTick((prev) => prev + 1);
        return;
      }

      setLastNaiveSafe(res);
      setLatestKind("NAIVE_SAFE");
      const rejected =
        Number(res.safeConflicts || 0) +
        Number(res.safeRateLimited || 0) +
        Number(res.safeErrors || 0);
      const passed =
        Number(res.safeDuplicateBookingCount || 0) === 0 &&
        Number(res.safeSuccessfulHolds || 0) <= 1 &&
        Number(res.safeErrors || 0) === 0;

      recordExperiment({
        id: res.labRunId,
        systemLabel: "Railway",
        timestamp: new Date().toISOString(),
        requestCount: Number(res.safeRequestCount || 0),
        successCount: Number(res.safeSuccessfulHolds || 0),
        rejectedCount: rejected,
        durationMs: Number(res.executionDurationMs || 0),
        integrityOk: passed
      });
      setTelemetryRefreshTick((prev) => prev + 1);
    },
    [recordExperiment]
  );

  const handleMovieRaceCompleted = useCallback(
    (res) => {
      setLastMovieDemo(res);
      setLatestKind("MOVIE");
      const rejected =
        Number(res.safeConflicts || 0) +
        Number(res.safeRateLimited || 0) +
        Number(res.safeErrors || 0);
      const passed =
        Number(res.safeDuplicateCount || 0) === 0 &&
        Number(res.safeSuccessfulHolds || 0) <= 1 &&
        Number(res.safeErrors || 0) === 0;

      recordExperiment({
        id: res.labRunId,
        systemLabel: "Movies",
        timestamp: new Date().toISOString(),
        requestCount: Number(res.contenderCount || 0),
        successCount: Number(res.safeSuccessfulHolds || 0),
        rejectedCount: rejected,
        durationMs: Number(res.metrics?.totalElapsedMs || 0),
        integrityOk: passed
      });
      setTelemetryRefreshTick((prev) => prev + 1);
    },
    [recordExperiment]
  );

  const handleOverviewLoaded = useCallback((overview) => {
    setDbOverview({
      activeHolds: Number(overview?.activeHolds || 0),
      expiredPendingHolds: Number(overview?.expiredPendingHolds || 0),
      totalBooked: Number(overview?.totalBooked || 0),
      disposableLabUnits: Number(overview?.disposableLabUnits || 0)
    });
  }, []);

  const handleReset = async () => {
    if (!token || !resetConfirmChecked || resetting || isExperimentRunning) return;
    setResetting(true);
    setResetError("");
    setResetNotice("");

    try {
      const res = await labApi.resetLab(
        {
          confirm: true,
          resetScope: "ALL_DISPOSABLE"
        },
        token
      );
      setResetNotice(
        `Sandbox reset complete: removed ${res.disposableUnitsDeleted} temporary test record(s) and ${res.labTelemetryDeleted} telemetry log(s). Customer bookings and schedules were left untouched.`
      );
      setResetConfirmChecked(false);
      setLatestKind(null);
      setLastStorm(null);
      setLastNaiveSafe(null);
      setLastMovieDemo(null);
      setExperimentHistory([]);
      setTelemetryRefreshTick((prev) => prev + 1);
    } catch (err) {
      setResetError(err.message || "Failed to reset disposable sandbox.");
    } finally {
      setResetting(false);
    }
  };

  const latestResult = useMemo(
    () =>
      buildLatestResultView({
        latestKind,
        lastStorm,
        lastMovieDemo,
        lastNaiveSafe
      }),
    [latestKind, lastStorm, lastMovieDemo, lastNaiveSafe]
  );

  const apiOnline = health?.api?.status === "up";
  const dbReady = Boolean(health?.database?.connected);

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-3xl">
        <section className="te-card p-6 text-center sm:p-10">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
            <FlaskConical className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-[#172033]">
            Engineering Proof Lab
          </h1>
          <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[#64748B] sm:text-sm">
            See how TatkalEngine prevents double booking in both Railway and Movie ticketing when multiple users compete for the same seats. Sign in to run live concurrency tests safely.
          </p>
          {onRequireAuth && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="te-btn-primary mt-6 px-6 text-sm"
            >
              Sign In to Run Booking Tests
            </button>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* SECTION A — PAGE INTRODUCTION */}
      <section aria-labelledby="lab-page-title" className="te-card p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1
              id="lab-page-title"
              className="text-2xl font-extrabold tracking-tight text-[#172033]"
            >
              Engineering Proof Lab
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#64748B] sm:text-sm">
              See how TatkalEngine prevents double booking across both Railway and Movie booking engines when multiple users compete for the same seats.
            </p>
          </div>

          {/* Only two small status indicators */}
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#172033]">
              <span
                className={`h-2 w-2 rounded-full ${apiOnline ? "bg-[#16A34A]" : "bg-[#DC2626]"}`}
                aria-hidden="true"
              />
              <span>{apiOnline ? "System Online" : "System Offline"}</span>
            </span>

            <span className="inline-flex items-center gap-2 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#172033]">
              <span
                className={`h-2 w-2 rounded-full ${dbReady ? "bg-[#16A34A]" : "bg-[#DC2626]"}`}
                aria-hidden="true"
              />
              <span>{dbReady ? "Database Connected" : "Database Disconnected"}</span>
            </span>
          </div>
        </div>

        <div className="mt-4 border-t border-[#EDF2F7] pt-3">
          <button
            type="button"
            onClick={() => setSystemDetailsOpen((prev) => !prev)}
            aria-expanded={systemDetailsOpen}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-[#64748B] transition hover:text-[#172033]"
          >
            {systemDetailsOpen ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
            <span>System Details</span>
          </button>

          {systemDetailsOpen && (
            <div className="mt-3 space-y-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
                <div>
                  <div className="text-[11px] text-[#64748B]">Express API</div>
                  <div className="mt-0.5 font-semibold text-[#172033]">
                    {apiOnline ? "Online" : "Offline"}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B]">MongoDB Status</div>
                  <div className="mt-0.5 font-semibold capitalize text-[#172033]">
                    {health?.database?.status || "unknown"}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B]">Socket.io</div>
                  <div className="mt-0.5 font-semibold text-[#172033]">
                    {health?.socket?.status === "active"
                      ? `Active (${health.socket.connectedClients ?? 0} live)`
                      : "Standby"}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B]">Movie Catalog</div>
                  <div className="mt-0.5 font-semibold text-[#172033]">
                    {health?.movieCatalog?.provider === "TMDB" ? "TMDB Live" : "Local Fallback"}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B]">Active DB Holds</div>
                  <div className="mt-0.5 font-mono font-bold text-[#172033]">
                    {dbOverview.activeHolds}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B]">Disposable Records</div>
                  <div className="mt-0.5 font-mono font-bold text-[#172033]">
                    {dbOverview.disposableLabUnits}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3">
                <span className="text-[11px] text-[#64748B]">
                  Readiness:{" "}
                  <strong className="text-[#172033]">
                    {health?.ready ? "READY (HTTP 200)" : "DEGRADED (503)"}
                  </strong>{" "}
                  • Expired holds waiting cleanup:{" "}
                  <strong className="font-mono text-[#172033]">{dbOverview.expiredPendingHolds}</strong>
                </span>
                <button
                  type="button"
                  onClick={refreshSystemHealth}
                  disabled={checkingHealth}
                  className="te-btn-secondary min-h-[36px] px-3 text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingHealth ? "animate-spin" : ""}`} />
                  <span>Refresh Health</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* SECTION B — MAIN EXPERIMENT */}
      <ConcurrencyStormRunner
        bookingSystem={bookingSystem}
        onChangeBookingSystem={setBookingSystem}
        drops={drops}
        dropSlug={targetSlug}
        onSelectDropSlug={(slug) => {
          setTargetSlug(slug);
          onSelectSlug?.(slug);
        }}
        token={token}
        disabledByParent={resetting}
        onRunningChange={setIsExperimentRunning}
        onStormCompleted={handleStormCompleted}
        onNaiveSafeCompleted={handleNaiveSafeCompleted}
        onMovieRaceCompleted={handleMovieRaceCompleted}
        onTelemetryRefresh={() => setTelemetryRefreshTick((prev) => prev + 1)}
      />

      {/* SECTION C — RESULTS */}
      <section aria-labelledby="results-heading" className="te-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-4">
          <div>
            <h2 id="results-heading" className="text-base font-extrabold text-[#172033]">
              Experiment Results
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Verified directly against database state after concurrent requests finish.
            </p>
          </div>
          {latestResult?.runId && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-0.5 font-semibold text-[#172033]">
                {latestResult.systemLabel}
              </span>
              <span className="font-mono text-[#64748B]">Run ID: {latestResult.runId}</span>
            </div>
          )}
        </div>

        {!latestResult ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-[#64748B]">
            Choose <strong className="text-[#172033]">Railway Booking</strong> or{" "}
            <strong className="text-[#172033]">Movie Booking</strong> above and click{" "}
            <strong className="text-[#172033]">RUN BOOKING TEST</strong> to test concurrent reservations.
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Prominent Backend-Verified Integrity Banner */}
            <div
              role="status"
              className={`flex flex-col gap-2 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
                latestResult.verifiedPrevented
                  ? "border-emerald-200 bg-emerald-50 text-[#15803D]"
                  : "border-red-200 bg-red-50 text-[#DC2626]"
              }`}
            >
              <div className="flex items-start gap-3">
                {latestResult.verifiedPrevented ? (
                  <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-[#16A34A]" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-[#DC2626]" aria-hidden="true" />
                )}
                <div>
                  <div className="text-sm font-extrabold tracking-tight sm:text-base">
                    {latestResult.verifiedPrevented
                      ? "DOUBLE BOOKING PREVENTED"
                      : "INTEGRITY CHECK FAILED"}
                  </div>
                  <p className="mt-0.5 text-xs font-medium opacity-95 sm:text-sm">
                    {latestResult.summaryText}
                  </p>
                </div>
              </div>
            </div>

            {/* Required 6 Metrics Grid */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                <div className="text-xs font-medium text-[#64748B]">Total Requests</div>
                <div className="mt-1 font-mono text-lg font-extrabold text-[#172033]">
                  {latestResult.totalRequests}
                </div>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                <div className="text-xs font-medium text-[#15803D]">Successful Bookings</div>
                <div className="mt-1 font-mono text-lg font-extrabold text-[#15803D]">
                  {latestResult.successfulBookings}
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                <div className="text-xs font-medium text-[#B45309]">Rejected Requests</div>
                <div className="mt-1 font-mono text-lg font-extrabold text-[#B45309]">
                  {latestResult.rejectedRequests}
                </div>
              </div>

              <div
                className={`rounded-xl border p-3.5 ${
                  latestResult.duplicateBookings === 0
                    ? "border-emerald-200 bg-emerald-50/70"
                    : "border-red-200 bg-red-50"
                }`}
              >
                <div
                  className={`text-xs font-medium ${
                    latestResult.duplicateBookings === 0 ? "text-[#15803D]" : "text-[#DC2626]"
                  }`}
                >
                  Duplicate Bookings
                </div>
                <div
                  className={`mt-1 font-mono text-lg font-extrabold ${
                    latestResult.duplicateBookings === 0 ? "text-[#15803D]" : "text-[#DC2626]"
                  }`}
                >
                  {latestResult.duplicateBookings}
                </div>
              </div>

              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                <div className="text-xs font-medium text-[#64748B]">Remaining Seats</div>
                <div className="mt-1 font-mono text-lg font-extrabold text-[#172033]">
                  {latestResult.remainingSeats}
                </div>
              </div>

              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                <div className="text-xs font-medium text-[#64748B]">Test Duration</div>
                <div className="mt-1 font-mono text-lg font-extrabold text-[#172033]">
                  {latestResult.durationLabel}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[#64748B]">
              <span className="inline-flex items-center gap-1">
                <span>
                  <strong className="text-[#172033]">Atomic Booking:</strong> Reserving a seat as one protected database operation.
                </span>
                <LabTermTooltip
                  term="Atomic Booking"
                  definition="Reserving a seat as one protected database operation."
                />
              </span>
              <span className="inline-flex items-center gap-1">
                <span>
                  <strong className="text-[#172033]">Idempotency:</strong> Retrying the same checkout request does not create another booking.
                </span>
                <LabTermTooltip
                  term="Idempotency"
                  definition="Retrying the same checkout request does not create another booking."
                />
              </span>
            </div>
          </div>
        )}
      </section>

      {/* SECTION D — NAIVE VS SAFE COMPARISON */}
      <NaiveVsSafeDemo
        bookingSystem={bookingSystem}
        dropSlug={targetSlug}
        token={token}
        externalResult={lastNaiveSafe}
        disabledByParent={isExperimentRunning || resetting}
        onCompleted={handleNaiveSafeCompleted}
      />

      {/* SECTION E — PERFORMANCE */}
      <LatencyChart
        metrics={latestResult?.metrics || null}
        latencyBuckets={latestResult?.buckets || []}
      />

      {/* SECTION F — TEST HISTORY */}
      <section aria-labelledby="history-heading" className="te-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-4">
          <div>
            <h2
              id="history-heading"
              className="flex items-center gap-2 text-base font-extrabold text-[#172033]"
            >
              <History className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
              <span>Test History</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Railway and Movie concurrency tests executed during this session.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#64748B]">
            {experimentHistory.length} run(s)
          </span>
        </div>

        {experimentHistory.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-[#64748B]">
            No experiments recorded yet. Results from each run will appear here.
          </div>
        ) : (
          <>
            <div className="mt-4 space-y-2.5 md:hidden">
              {experimentHistory.map((item) => (
                <article
                  key={item.id}
                  className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-[#172033] ring-1 ring-[#E2E8F0]">
                        {item.systemLabel || "Railway"}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-[#64748B]">
                        {new Date(item.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        item.integrityOk
                          ? "bg-emerald-50 text-[#15803D]"
                          : "bg-red-50 text-[#DC2626]"
                      }`}
                    >
                      {item.integrityOk ? "DOUBLE BOOKING PREVENTED" : "INTEGRITY CHECK FAILED"}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <div>
                      <div className="text-[11px] text-[#64748B]">Requests</div>
                      <div className="font-mono font-bold text-[#172033]">{item.requestCount}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#64748B]">Successful</div>
                      <div className="font-mono font-bold text-[#15803D]">{item.successCount}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#64748B]">Rejected</div>
                      <div className="font-mono font-bold text-[#B45309]">{item.rejectedCount}</div>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <div className="mt-4 hidden overflow-x-auto rounded-xl border border-[#E2E8F0] md:block">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-bold text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">System</th>
                    <th className="px-4 py-3">Requests</th>
                    <th className="px-4 py-3">Successful Bookings</th>
                    <th className="px-4 py-3">Rejected Requests</th>
                    <th className="px-4 py-3">Integrity Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2F7] bg-white">
                  {experimentHistory.map((item) => (
                    <tr key={item.id} className="hover:bg-[#F8FAFC]">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-[#64748B]">
                        {new Date(item.timestamp).toLocaleString()}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-md bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-bold text-[#172033] ring-1 ring-[#E2E8F0]">
                          {item.systemLabel || "Railway"}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-[#172033]">
                        {item.requestCount}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-[#15803D]">
                        {item.successCount}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-[#B45309]">
                        {item.rejectedCount}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            item.integrityOk
                              ? "bg-emerald-50 text-[#15803D]"
                              : "bg-red-50 text-[#DC2626]"
                          }`}
                        >
                          {item.integrityOk ? "DOUBLE BOOKING PREVENTED" : "INTEGRITY CHECK FAILED"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* SECTION G — ADVANCED DIAGNOSTICS (Collapsed by Default) */}
      <section aria-labelledby="diagnostics-heading" className="te-card p-5 sm:p-6">
        <button
          type="button"
          onClick={() => setDiagnosticsOpen((prev) => !prev)}
          aria-expanded={diagnosticsOpen}
          className="flex w-full items-center justify-between gap-3 text-left"
        >
          <div>
            <h2 id="diagnostics-heading" className="text-base font-extrabold text-[#172033]">
              Advanced Diagnostics
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Raw telemetry event stream, cinema seat race demo, and technical backend metadata.
            </p>
          </div>
          <span className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-semibold text-[#172033]">
            {diagnosticsOpen ? (
              <>
                <span>Hide</span>
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              </>
            ) : (
              <>
                <span>Expand</span>
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </span>
        </button>

        {diagnosticsOpen && (
          <div className="mt-5 space-y-5 border-t border-[#EDF2F7] pt-5">
            {latestResult && (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                <h3 className="text-xs font-bold text-[#172033]">Latest Backend Verification Snapshot</h3>
                <dl className="mt-2.5 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                  <div>
                    <dt className="text-[11px] text-[#64748B]">Run ID</dt>
                    <dd className="font-mono font-semibold text-[#172033]">{latestResult.runId}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#64748B]">System / Mode</dt>
                    <dd className="font-mono font-semibold text-[#172033]">
                      {latestResult.systemLabel} ({latestResult.scenarioLabel})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#64748B]">Target Context</dt>
                    <dd className="font-mono font-semibold text-[#172033]">
                      {latestResult.unitCode} ({latestResult.targetContext})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#64748B]">DB Holds Verified</dt>
                    <dd className="font-mono font-semibold text-[#172033]">
                      {latestResult.reservedVerifiedInDb} (workers: {latestResult.concurrencyUsed})
                    </dd>
                  </div>
                </dl>
              </div>
            )}

            <MovieConcurrencyDemo
              token={token}
              externalResult={lastMovieDemo}
              disabledByParent={isExperimentRunning || resetting}
              onCompleted={handleMovieRaceCompleted}
            />

            <TelemetryLog
              drops={drops}
              token={token}
              refreshTick={telemetryRefreshTick}
              onOverviewLoaded={handleOverviewLoaded}
            />
          </div>
        )}
      </section>

      {/* SECTION H — RESET SANDBOX (Visually Secondary) */}
      <section aria-labelledby="reset-heading" className="te-card p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="reset-heading" className="text-sm font-bold text-[#172033]">
              Reset Sandbox
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Clears only temporary disposable test records and lab telemetry logs. Real bookings and schedules remain protected.
            </p>
            {isExperimentRunning && (
              <p className="mt-1 text-xs font-medium text-[#B45309]">
                Sandbox reset is disabled while a test is currently running.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-xs font-medium text-[#172033]">
              <input
                type="checkbox"
                disabled={isExperimentRunning || resetting}
                checked={resetConfirmChecked}
                onChange={(e) => setResetConfirmChecked(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBD5E1] accent-[#2563EB]"
              />
              <span>Confirm sandbox reset</span>
            </label>

            <button
              type="button"
              disabled={!resetConfirmChecked || resetting || isExperimentRunning || !token}
              onClick={handleReset}
              className="te-btn-secondary min-h-[40px] border-red-200 px-4 text-[#DC2626] hover:bg-red-50 disabled:border-[#E2E8F0] disabled:text-[#64748B]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{resetting ? "Resetting..." : "Reset Sandbox"}</span>
            </button>
          </div>
        </div>

        {resetNotice && (
          <div
            role="status"
            className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-[#15803D]"
          >
            {resetNotice}
          </div>
        )}
        {resetError && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-[#DC2626]"
          >
            {resetError}
          </div>
        )}
      </section>
    </div>
  );
}
