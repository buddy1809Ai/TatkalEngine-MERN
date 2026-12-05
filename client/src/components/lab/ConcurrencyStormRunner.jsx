import { useState, useEffect, useRef } from "react";
import {
  Play,
  Square,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Loader2,
  AlertCircle,
  Train,
  Clapperboard
} from "lucide-react";
import * as labApi from "../../services/labApi";
import LabTermTooltip from "./LabTermTooltip";

const RAILWAY_PRESETS = [
  {
    id: "MULTI_SEAT_FLASH_DROP",
    label: "10 Berths vs 100 Requests (Standard Proof)",
    defaultSeats: 10,
    defaultRequests: 100,
    defaultUsers: 20,
    locksSeatsToOne: false,
    description:
      "Creates disposable train berths and sends concurrent hold requests from multiple users at once."
  },
  {
    id: "SINGLE_SEAT_CONTENTION",
    label: "Single Berth Race (1 Berth vs Many Users)",
    defaultSeats: 1,
    defaultRequests: 100,
    defaultUsers: 15,
    locksSeatsToOne: true,
    description:
      "Puts all contenders onto one train berth so exactly 1 succeeds and all others receive a safe conflict."
  },
  {
    id: "RATE_LIMIT_BURST",
    label: "Rate Limiter Test (Single User HTTP 429)",
    defaultSeats: 1,
    defaultRequests: 60,
    defaultUsers: 1,
    locksSeatsToOne: true,
    description:
      "Sends a rapid burst from one user identity to verify sliding-window throttling."
  },
  {
    id: "NAIVE_VS_SAFE_TOCTOU",
    label: "Naive Simulation vs Safe Atomic Comparison",
    defaultSeats: 1,
    defaultRequests: 25,
    defaultUsers: 15,
    locksSeatsToOne: true,
    description:
      "Compares an unsafe read-then-write simulation directly against TatkalEngine's atomic berth lock."
  }
];

const MOVIE_PRESETS = [
  {
    id: "MOVIE_MULTI_SEAT_STORM",
    label: "10 Seats vs 100 Requests (Multiplex Proof)",
    defaultSeats: 10,
    defaultRequests: 100,
    defaultUsers: 20,
    locksSeatsToOne: false,
    description:
      "Creates disposable auditorium seats and sends parallel movie seat hold requests to prove zero double booking."
  },
  {
    id: "MOVIE_SINGLE_SEAT_RACE",
    label: "Single Seat F10 Race (1 Seat vs Many Users)",
    defaultSeats: 1,
    defaultRequests: 100,
    defaultUsers: 15,
    locksSeatsToOne: true,
    description:
      "Focuses all concurrent cinema patrons onto 1 disposable seat so at most 1 reservation succeeds."
  },
  {
    id: "MOVIE_RATE_LIMIT_BURST",
    label: "Movie Hold Rate Limiter Test (HTTP 429)",
    defaultSeats: 1,
    defaultRequests: 60,
    defaultUsers: 1,
    locksSeatsToOne: true,
    description:
      "Sends a rapid single-user movie hold burst to test route abuse throttling."
  },
  {
    id: "MOVIE_CONCURRENCY_DEMO",
    label: "Naive Simulation vs Safe Movie Seat F10",
    defaultSeats: 1,
    defaultRequests: 25,
    defaultUsers: 15,
    locksSeatsToOne: true,
    description:
      "Runs an in-memory race demo side-by-side against atomic MongoDB MovieSeat locking."
  }
];

export default function ConcurrencyStormRunner({
  bookingSystem = "RAILWAY",
  onChangeBookingSystem,
  drops = [],
  dropSlug,
  onSelectDropSlug,
  token,
  disabledByParent = false,
  onRunningChange,
  onStormCompleted,
  onNaiveSafeCompleted,
  onMovieRaceCompleted,
  onTelemetryRefresh
}) {
  const presets = bookingSystem === "MOVIE" ? MOVIE_PRESETS : RAILWAY_PRESETS;
  const [scenario, setScenario] = useState(presets[0].id);
  const [availableSeats, setAvailableSeats] = useState(10);
  const [simultaneousUsers, setSimultaneousUsers] = useState(20);
  const [requestCount, setRequestCount] = useState(100);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [running, setRunning] = useState(false);
  const [stageLabel, setStageLabel] = useState("");
  const [completedCount, setCompletedCount] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState("");

  const abortRef = useRef(null);
  const activeRunIdRef = useRef("");
  const tickRef = useRef(null);

  useEffect(() => {
    const nextDefault = bookingSystem === "MOVIE" ? MOVIE_PRESETS[0] : RAILWAY_PRESETS[0];
    setScenario(nextDefault.id);
    setAvailableSeats(nextDefault.defaultSeats);
    setSimultaneousUsers(nextDefault.defaultUsers);
    setRequestCount(nextDefault.defaultRequests);
    setError("");
  }, [bookingSystem]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (tickRef.current) clearInterval(tickRef.current);
    };
  }, []);

  const stopTimers = () => {
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  };

  const activePreset = presets.find((s) => s.id === scenario) || presets[0];
  const isMovieSystem = bookingSystem === "MOVIE";

  const handleScenarioChange = (nextId) => {
    if (running) return;
    setScenario(nextId);
    const preset = presets.find((p) => p.id === nextId);
    if (preset) {
      setAvailableSeats(preset.defaultSeats);
      setRequestCount(preset.defaultRequests);
      setSimultaneousUsers(preset.defaultUsers);
    }
  };

  const handleStop = async () => {
    if (!running) return;
    abortRef.current?.abort();
    stopTimers();
    setStageLabel("Stopping test and cleaning up temporary holds...");
    const abortedRunId = activeRunIdRef.current;
    if (abortedRunId && token) {
      await labApi.resetLab({ confirm: true, labRunId: abortedRunId }, token).catch(() => {});
      onTelemetryRefresh?.();
    }
    setRunning(false);
    onRunningChange?.(false);
    setStageLabel("Test stopped. Temporary sandbox records cleaned.");
  };

  const handleResetControls = () => {
    if (running) return;
    const preset = presets[0];
    setScenario(preset.id);
    setAvailableSeats(preset.defaultSeats);
    setRequestCount(preset.defaultRequests);
    setSimultaneousUsers(preset.defaultUsers);
    setCompletedCount(0);
    setElapsedMs(0);
    setStageLabel("");
    setError("");
  };

  const handleStart = async (e) => {
    e.preventDefault();
    if (!token || running || disabledByParent) return;
    if (!isMovieSystem && !dropSlug) return;

    const controller = new AbortController();
    abortRef.current = controller;
    activeRunIdRef.current = "";

    const startedWall = performance.now();
    setRunning(true);
    onRunningChange?.(true);
    setError("");
    setCompletedCount(0);
    setElapsedMs(0);
    stopTimers();
    tickRef.current = setInterval(() => {
      setElapsedMs(Math.round(performance.now() - startedWall));
    }, 100);

    try {
      if (scenario === "NAIVE_VS_SAFE_TOCTOU") {
        const boundedReq = Math.min(100, Math.max(5, Number(requestCount) || 25));
        setStageLabel(`Comparing Naive vs Safe across ${boundedReq} railway requests...`);
        const res = await labApi.runNaiveVsSafe(
          { dropSlug, requestCount: boundedReq },
          token,
          controller.signal
        );
        if (controller.signal.aborted) return;
        setCompletedCount(res.safeRequestCount || boundedReq);
        setStageLabel(`Railway comparison finished in ${res.executionDurationMs} ms.`);
        onNaiveSafeCompleted?.(res);
        return;
      }

      if (scenario === "MOVIE_CONCURRENCY_DEMO") {
        const boundedContenders = Math.min(25, Math.max(2, Number(simultaneousUsers) || 15));
        setStageLabel(`Comparing Naive vs Safe movie seat F10 race (${boundedContenders} users)...`);
        const res = await labApi.runMovieConcurrencyDemo(
          { contenderCount: boundedContenders },
          token,
          controller.signal
        );
        if (controller.signal.aborted) return;
        setCompletedCount(res.contenderCount || boundedContenders);
        setStageLabel(
          `Movie comparison finished: ${res.safeSuccessfulHolds} reserved, ${res.safeConflicts} safely rejected.`
        );
        onMovieRaceCompleted?.(res);
        return;
      }

      const boundedSeats = activePreset.locksSeatsToOne
        ? 1
        : Math.min(25, Math.max(1, Number(availableSeats) || 10));
      const boundedRequests = Math.min(300, Math.max(10, Number(requestCount) || 100));
      const isBurst = scenario === "RATE_LIMIT_BURST" || scenario === "MOVIE_RATE_LIMIT_BURST";
      const boundedUsers = isBurst ? 1 : Math.min(25, Math.max(1, Number(simultaneousUsers) || 20));
      const workerSockets = Math.min(60, Math.max(1, Math.min(boundedRequests, boundedUsers * 2)));

      if (isMovieSystem) {
        setStageLabel(
          `Sending ${boundedRequests} parallel movie hold requests across ${boundedUsers} users for ${boundedSeats} disposable seat(s)...`
        );
        const res = await labApi.runMovieStorm(
          {
            seatCount: boundedSeats,
            requestCount: boundedRequests,
            concurrency: workerSockets,
            simultaneousUsers: boundedUsers,
            singleIdentity: isBurst,
            scenario
          },
          token,
          controller.signal
        );
        if (controller.signal.aborted) return;

        activeRunIdRef.current = res.labRunId || "";
        setCompletedCount(res.metrics?.totalRequests || boundedRequests);
        setStageLabel(
          `Movie verification finished in ${res.metrics?.totalElapsedMs} ms (${res.showCode}).`
        );
        onStormCompleted?.({ ...res, system: "MOVIE" });
        return;
      }

      setStageLabel(`1/3 Creating ${boundedSeats} disposable train berth(s)...`);
      const disposable = await labApi.provisionDisposableUnit(
        dropSlug,
        token,
        boundedSeats,
        controller.signal
      );
      if (controller.signal.aborted) return;
      activeRunIdRef.current = disposable.labRunId;

      setStageLabel(
        `2/3 Sending ${boundedRequests} concurrent requests from ${boundedUsers} user(s)...`
      );

      const res = await labApi.runStorm(
        {
          dropSlug,
          unitId: disposable.unitId,
          unitIds: disposable.unitIds,
          seatCount: boundedSeats,
          requestCount: boundedRequests,
          concurrency: workerSockets,
          simultaneousUsers: boundedUsers,
          singleIdentity: isBurst,
          scenario
        },
        token,
        controller.signal
      );
      if (controller.signal.aborted) return;

      setCompletedCount(res.metrics?.totalRequests || boundedRequests);
      setStageLabel(`3/3 Railway verification finished in ${res.metrics?.totalElapsedMs} ms.`);
      onStormCompleted?.({ ...res, system: "RAILWAY" });
    } catch (err) {
      if (err?.name === "AbortError") {
        setStageLabel("Experiment aborted cleanly.");
      } else {
        setError(err.message || "Could not complete booking experiment.");
        setStageLabel("");
      }
    } finally {
      stopTimers();
      if (!controller.signal.aborted) {
        setRunning(false);
        onRunningChange?.(false);
      }
    }
  };

  const targetReqDisplay =
    scenario === "MOVIE_CONCURRENCY_DEMO"
      ? Math.min(25, Math.max(2, Number(simultaneousUsers) || 15))
      : scenario === "NAIVE_VS_SAFE_TOCTOU"
      ? Math.min(100, Math.max(5, Number(requestCount) || 25))
      : Math.min(300, Math.max(10, Number(requestCount) || 100));

  const maxReqLimit =
    scenario === "NAIVE_VS_SAFE_TOCTOU" ? 100 : scenario === "MOVIE_CONCURRENCY_DEMO" ? 25 : 300;
  const minReqLimit =
    scenario === "NAIVE_VS_SAFE_TOCTOU" ? 5 : scenario === "MOVIE_CONCURRENCY_DEMO" ? 2 : 10;

  return (
    <section aria-labelledby="main-experiment-heading" className="te-card p-5 sm:p-7">
      <div className="flex flex-col gap-4 border-b border-[#EDF2F7] pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-2xl">
          <h2
            id="main-experiment-heading"
            className="text-lg font-extrabold tracking-tight text-[#172033] sm:text-xl"
          >
            Can 100 Users Book 10 Seats Without Double Booking?
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#64748B] sm:text-sm">
            We send simultaneous booking requests to real {isMovieSystem ? "Movie" : "Railway"} hold APIs and verify that each {isMovieSystem ? "seat" : "berth"} can only be reserved once.
          </p>
        </div>

        {/* Clean Unified System Switcher */}
        <div
          className="grid grid-cols-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1 sm:inline-grid"
          role="tablist"
          aria-label="Booking System Under Test"
        >
          <button
            type="button"
            role="tab"
            disabled={running}
            aria-selected={bookingSystem === "RAILWAY"}
            onClick={() => onChangeBookingSystem?.("RAILWAY")}
            className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-4 text-xs font-bold transition ${
              bookingSystem === "RAILWAY"
                ? "bg-[#2563EB] text-white shadow-sm"
                : "text-[#64748B] hover:text-[#172033]"
            }`}
          >
            <Train className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Railway Booking</span>
          </button>
          <button
            type="button"
            role="tab"
            disabled={running}
            aria-selected={bookingSystem === "MOVIE"}
            onClick={() => onChangeBookingSystem?.("MOVIE")}
            className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-4 text-xs font-bold transition ${
              bookingSystem === "MOVIE"
                ? "bg-[#6035E8] text-white shadow-sm"
                : "text-[#64748B] hover:text-[#172033]"
            }`}
          >
            <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Movie Booking</span>
          </button>
        </div>
      </div>

      <form onSubmit={handleStart} className="mt-5 space-y-5">
        {/* Clean 3-field Primary Configuration */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
            <label htmlFor="sim-seats" className="block text-xs font-semibold text-[#172033]">
              Available Seats
            </label>
            <input
              id="sim-seats"
              type="number"
              min={1}
              max={25}
              disabled={running || activePreset.locksSeatsToOne}
              value={activePreset.locksSeatsToOne ? 1 : availableSeats}
              onChange={(e) => setAvailableSeats(Number(e.target.value))}
              className="te-input mt-2 font-mono text-sm font-bold text-[#172033] disabled:bg-[#F1F5F9] disabled:text-[#64748B]"
            />
            <span className="mt-1.5 block text-[11px] text-[#64748B]">
              {activePreset.locksSeatsToOne
                ? `Fixed at 1 ${isMovieSystem ? "seat" : "berth"} for selected mode`
                : `1 to 25 disposable test ${isMovieSystem ? "seats" : "berths"}`}
            </span>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
            <div className="flex items-center gap-1">
              <label htmlFor="sim-users" className="block text-xs font-semibold text-[#172033]">
                Users
              </label>
              <LabTermTooltip
                term="Concurrency"
                definition="Multiple booking requests are processed at the same time."
              />
            </div>
            <input
              id="sim-users"
              type="number"
              min={1}
              max={25}
              disabled={
                running || scenario === "RATE_LIMIT_BURST" || scenario === "MOVIE_RATE_LIMIT_BURST"
              }
              value={
                scenario === "RATE_LIMIT_BURST" || scenario === "MOVIE_RATE_LIMIT_BURST"
                  ? 1
                  : simultaneousUsers
              }
              onChange={(e) => setSimultaneousUsers(Number(e.target.value))}
              className="te-input mt-2 font-mono text-sm font-bold text-[#172033] disabled:bg-[#F1F5F9] disabled:text-[#64748B]"
            />
            <span className="mt-1.5 block text-[11px] text-[#64748B]">
              {scenario === "RATE_LIMIT_BURST" || scenario === "MOVIE_RATE_LIMIT_BURST"
                ? "1 user burst tests rate limiting"
                : "Concurrent competing buyers (1–25)"}
            </span>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
            <label htmlFor="sim-requests" className="block text-xs font-semibold text-[#172033]">
              Booking Requests
            </label>
            <input
              id="sim-requests"
              type="number"
              min={minReqLimit}
              max={maxReqLimit}
              disabled={running || scenario === "MOVIE_CONCURRENCY_DEMO"}
              value={scenario === "MOVIE_CONCURRENCY_DEMO" ? targetReqDisplay : requestCount}
              onChange={(e) => setRequestCount(Number(e.target.value))}
              className="te-input mt-2 font-mono text-sm font-bold text-[#172033] disabled:bg-[#F1F5F9] disabled:text-[#64748B]"
            />
            <span className="mt-1.5 block text-[11px] text-[#64748B]">
              {scenario === "MOVIE_CONCURRENCY_DEMO"
                ? "Matches concurrent user count"
                : `${minReqLimit} to ${maxReqLimit} live HTTP hold requests`}
            </span>
          </div>
        </div>

        {/* Prominent Run Action + Safety Assurance */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={running || disabledByParent || (!isMovieSystem && !dropSlug) || !token}
              className={`inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-bold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto ${
                isMovieSystem
                  ? "bg-[#6035E8] hover:bg-[#4B25C9]"
                  : "bg-[#2563EB] hover:bg-[#1D4ED8]"
              }`}
            >
              {running ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Running Booking Test...</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>RUN BOOKING TEST</span>
                </>
              )}
            </button>

            {running && (
              <button
                type="button"
                onClick={handleStop}
                className="te-btn-secondary w-full border-red-200 bg-red-50 px-5 text-[#DC2626] hover:bg-red-100 sm:w-auto"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Stop Test</span>
              </button>
            )}

            {running && (
              <span className="font-mono text-xs font-semibold text-[#64748B]">
                Elapsed: {elapsedMs} ms
              </span>
            )}
          </div>

          <p className="text-xs text-[#64748B]">
            This test uses disposable {isMovieSystem ? "auditorium seat" : "railway berth"} records and does not affect actual user bookings.
          </p>
        </div>

        {(running || stageLabel) && (
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-[#172033]">{stageLabel}</span>
              <span className="font-mono font-bold text-[#2563EB]">
                {completedCount} / {targetReqDisplay} completed
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
              <div
                className={`h-full transition-all duration-300 ${
                  running ? "animate-pulse bg-[#2563EB]" : "bg-[#16A34A]"
                }`}
                style={{
                  width: running
                    ? "65%"
                    : `${Math.min(100, Math.round((completedCount / Math.max(1, targetReqDisplay)) * 100))}%`
                }}
              />
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-[#DC2626]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Collapsed Advanced Settings */}
        <div className="border-t border-[#EDF2F7] pt-3.5">
          <button
            type="button"
            onClick={() => setAdvancedOpen((prev) => !prev)}
            aria-expanded={advancedOpen}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-[#64748B] transition hover:text-[#172033]"
          >
            {advancedOpen ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Advanced Settings</span>
          </button>

          {advancedOpen && (
            <div className="mt-3 space-y-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
              <div className={`grid grid-cols-1 gap-3 ${!isMovieSystem ? "md:grid-cols-2" : ""}`}>
                <div>
                  <label
                    htmlFor="sim-scenario"
                    className="mb-1.5 block text-xs font-semibold text-[#172033]"
                  >
                    Experiment Scenario Mode
                  </label>
                  <select
                    id="sim-scenario"
                    value={scenario}
                    disabled={running}
                    onChange={(e) => handleScenarioChange(e.target.value)}
                    className="te-input"
                  >
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1.5 text-[11px] text-[#64748B]">{activePreset.description}</p>
                </div>

                {!isMovieSystem && (
                  <div>
                    <label
                      htmlFor="lab-drop-select"
                      className="mb-1.5 block text-xs font-semibold text-[#172033]"
                    >
                      Target Train Drop Context
                    </label>
                    <select
                      id="lab-drop-select"
                      value={dropSlug}
                      disabled={running}
                      onChange={(e) => onSelectDropSlug?.(e.target.value)}
                      className="te-input"
                    >
                      {drops.map((d) => (
                        <option key={d.slug} value={d.slug}>
                          {d.title} ({d.slug})
                        </option>
                      ))}
                    </select>
                    <p className="mt-1.5 text-[11px] text-[#64748B]">
                      Provisions isolated disposable berths linked to the selected train schedule.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3">
                <span className="inline-flex items-center gap-1 text-xs text-[#64748B]">
                  <span>
                    <strong className="text-[#172033]">Atomic Booking:</strong> Reserving a seat as
                    one protected database operation.
                  </span>
                  <LabTermTooltip
                    term="Atomic Booking"
                    definition="Reserving a seat as one protected database operation."
                  />
                </span>

                <button
                  type="button"
                  onClick={handleResetControls}
                  disabled={running}
                  className="te-btn-secondary px-3.5 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset Defaults (10 / 20 / 100)</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </form>
    </section>
  );
}
