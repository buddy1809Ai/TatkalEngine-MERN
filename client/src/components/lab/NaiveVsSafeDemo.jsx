import { useState } from "react";
import { AlertTriangle, ShieldCheck, Play } from "lucide-react";
import * as labApi from "../../services/labApi";
import LabTermTooltip from "./LabTermTooltip";

export default function NaiveVsSafeDemo({
  bookingSystem = "RAILWAY",
  dropSlug,
  token,
  externalResult = null,
  disabledByParent = false,
  onCompleted
}) {
  const [requestCount, setRequestCount] = useState(25);
  const [running, setRunning] = useState(false);
  const [localResult, setLocalResult] = useState(null);
  const [error, setError] = useState("");

  const isMovie = bookingSystem === "MOVIE";
  const result = externalResult || localResult;

  const handleRun = async () => {
    if (!token || running || disabledByParent) return;
    if (!isMovie && !dropSlug) return;
    setRunning(true);
    setError("");
    try {
      if (isMovie) {
        const res = await labApi.runMovieConcurrencyDemo(
          { contenderCount: Math.min(25, Math.max(2, Number(requestCount) || 20)) },
          token
        );
        setLocalResult({
          system: "MOVIE",
          naiveRequestCount: res.contenderCount,
          naiveSimulatedWinners: res.naiveSimulatedWinners,
          naiveDuplicateCount: res.naiveDuplicates,
          safeRequestCount: res.contenderCount,
          safeSuccessfulHolds: res.safeSuccessfulHolds,
          safeConflicts: res.safeConflicts,
          safeDuplicateBookingCount: res.safeDuplicateCount,
          labRunId: res.labRunId
        });
        onCompleted?.({ ...res, _kind: "MOVIE" });
      } else {
        const res = await labApi.runNaiveVsSafe(
          { dropSlug, requestCount: Number(requestCount) },
          token
        );
        setLocalResult({ ...res, system: "RAILWAY" });
        onCompleted?.({ ...res, _kind: "NAIVE_SAFE" });
      }
    } catch (err) {
      setError(err.message || "Failed to execute comparison.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <section aria-labelledby="naive-safe-heading" className="te-card p-5 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-[#EDF2F7] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="naive-safe-heading" className="text-base font-extrabold text-[#172033]">
            Why Atomic Booking Matters{" "}
            <span className="font-normal text-[#64748B]">
              ({isMovie ? "Movie Seat Mode" : "Railway Berth Mode"})
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Compare how an unsafe read-then-write race fails next to TatkalEngine&apos;s protected{" "}
            {isMovie ? "movie seat" : "railway berth"} database update.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Comparison request count"
            value={requestCount}
            disabled={running || disabledByParent}
            onChange={(e) => setRequestCount(Number(e.target.value))}
            className="min-h-[40px] rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-semibold text-[#172033] outline-none focus:border-[#2563EB]"
          >
            <option value={10}>10 Requests</option>
            <option value={25}>25 Requests</option>
            {!isMovie && <option value={50}>50 Requests</option>}
            {!isMovie && <option value={100}>100 Requests</option>}
          </select>

          <button
            type="button"
            disabled={running || disabledByParent || (!isMovie && !dropSlug) || !token}
            onClick={handleRun}
            className="te-btn-secondary min-h-[40px] px-4"
          >
            <Play className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
            <span>{running ? "Running..." : "Run Comparison"}</span>
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Naive Booking Card */}
        <article className="flex flex-col justify-between rounded-xl border border-red-200 bg-white p-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-[#DC2626]">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                NAIVE BOOKING
              </h3>
              <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[10px] font-semibold text-[#DC2626]">
                Educational Simulation
              </span>
            </div>

            <ul className="mt-3 space-y-1.5 text-xs text-[#172033]">
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#DC2626]" aria-hidden="true" />
                <span>Checks availability separately.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#DC2626]" aria-hidden="true" />
                <span>Multiple users may see the same seat as available.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#DC2626]" aria-hidden="true" />
                <span>Can cause race conditions.</span>
              </li>
            </ul>

            <p className="mt-3 rounded-lg bg-[#F8FAFC] px-3 py-2 text-[11px] leading-relaxed text-[#64748B]">
              Educational simulation only — runs an in-memory race model, never a real production benchmark.
            </p>
          </div>

          {result && (
            <div className="mt-4 border-t border-[#EDF2F7] pt-3">
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2">
                  <div className="text-[10px] text-[#64748B]">Requests</div>
                  <div className="font-mono text-sm font-bold text-[#172033]">
                    {result.naiveRequestCount}
                  </div>
                </div>
                <div className="rounded-lg border border-red-200 bg-red-50 p-2">
                  <div className="text-[10px] text-[#DC2626]">Winners</div>
                  <div className="font-mono text-sm font-bold text-[#DC2626]">
                    {result.naiveSimulatedWinners}
                  </div>
                </div>
                <div className="rounded-lg border border-red-200 bg-red-50 p-2">
                  <div className="text-[10px] text-[#DC2626]">Duplicates</div>
                  <div className="font-mono text-sm font-bold text-[#DC2626]">
                    {result.naiveDuplicateCount}
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[11px] font-semibold text-[#DC2626]">
                Simulated Result: 1 {result.system === "MOVIE" ? "seat" : "berth"} overwritten{" "}
                {result.naiveSimulatedWinners} times.
              </p>
            </div>
          )}
        </article>

        {/* Safe Booking Card */}
        <article className="flex flex-col justify-between rounded-xl border border-emerald-200 bg-white p-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-[#15803D]">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                SAFE BOOKING
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-[#15803D]">
                Real Backend Lock
              </span>
            </div>

            <ul className="mt-3 space-y-1.5 text-xs text-[#172033]">
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#15803D]" aria-hidden="true" />
                <span className="inline-flex items-center gap-1">
                  <span>Uses protected database reservation operations.</span>
                  <LabTermTooltip
                    term="Atomic Booking"
                    definition="Reserving a seat as one protected database operation."
                  />
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#15803D]" aria-hidden="true" />
                <span>Competing requests cannot successfully reserve the same seat.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#15803D]" aria-hidden="true" />
                <span>Preserves inventory consistency.</span>
              </li>
            </ul>

            <p className="mt-3 rounded-lg bg-[#F8FAFC] px-3 py-2 text-[11px] leading-relaxed text-[#64748B]">
              Uses MongoDB conditional updates (<code className="font-mono text-[#172033]">findOneAndUpdate</code>) on an isolated disposable{" "}
              {isMovie ? "MovieSeat" : "InventoryUnit"} record.
            </p>
          </div>

          {result && (
            <div className="mt-4 border-t border-[#EDF2F7] pt-3">
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2">
                  <div className="text-[10px] text-[#64748B]">Requests</div>
                  <div className="font-mono text-sm font-bold text-[#172033]">
                    {result.safeRequestCount}
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2">
                  <div className="text-[10px] text-[#15803D]">Reserved</div>
                  <div className="font-mono text-sm font-bold text-[#15803D]">
                    {result.safeSuccessfulHolds}
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2">
                  <div className="text-[10px] text-[#15803D]">Duplicates</div>
                  <div className="font-mono text-sm font-bold text-[#15803D]">
                    {result.safeDuplicateBookingCount}
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[11px] font-semibold text-[#15803D]">
                Verified Result: Exactly {result.safeSuccessfulHolds} reservation,{" "}
                {result.safeConflicts} safely rejected (HTTP 409).
              </p>
            </div>
          )}
        </article>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-[#DC2626]"
        >
          {error}
        </div>
      )}
    </section>
  );
}
