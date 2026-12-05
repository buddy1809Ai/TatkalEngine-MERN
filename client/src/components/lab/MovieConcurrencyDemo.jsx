import { useState } from "react";
import { Clapperboard, ShieldCheck, AlertTriangle, RefreshCw } from "lucide-react";
import * as labApi from "../../services/labApi";

export default function MovieConcurrencyDemo({
  token,
  externalResult = null,
  disabledByParent = false,
  onCompleted
}) {
  const [contenderCount, setContenderCount] = useState(10);
  const [running, setRunning] = useState(false);
  const [localResult, setLocalResult] = useState(null);
  const [error, setError] = useState("");

  const result = externalResult || localResult;

  const handleRun = async () => {
    if (!token || running || disabledByParent) return;
    setRunning(true);
    setError("");
    try {
      const res = await labApi.runMovieConcurrencyDemo(
        { contenderCount: Number(contenderCount) },
        token
      );
      setLocalResult(res);
      onCompleted?.(res);
    } catch (err) {
      setError(err.message || "Failed to execute cinema seat concurrency demo.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3.5">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#172033]">
            <Clapperboard className="h-4 w-4 text-[#6035E8]" aria-hidden="true" />
            <span>Cinema Seat F10 Isolation Race</span>
          </h3>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Sends concurrent requests for a disposable multiplex seat (`F10`) inside an isolated showtime.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Cinema race contender count"
            value={contenderCount}
            disabled={running || disabledByParent}
            onChange={(e) => setContenderCount(Number(e.target.value))}
            className="min-h-[38px] rounded-xl border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#172033] outline-none focus:border-[#2563EB]"
          >
            <option value={2}>2 Users</option>
            <option value={10}>10 Users</option>
            <option value={20}>20 Users</option>
          </select>

          <button
            type="button"
            disabled={running || disabledByParent || !token}
            onClick={handleRun}
            className="te-btn-secondary min-h-[38px] px-3.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#6035E8] ${running ? "animate-spin" : ""}`} />
            <span>{running ? "Running..." : "Run Cinema Seat Race"}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]"
        >
          {error}
        </div>
      )}

      {result && (
        <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-red-200 bg-white p-3.5">
            <div className="flex items-center justify-between text-xs font-bold text-[#DC2626]">
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                Naive Check Simulation
              </span>
              <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px]">OVERSOLD</span>
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg bg-[#F8FAFC] p-2">
                <div className="text-[10px] text-[#64748B]">Requests</div>
                <div className="font-mono font-bold text-[#172033]">{result.contenderCount}</div>
              </div>
              <div className="rounded-lg bg-red-50 p-2">
                <div className="text-[10px] text-[#DC2626]">Winners</div>
                <div className="font-mono font-bold text-[#DC2626]">{result.naiveSimulatedWinners}</div>
              </div>
              <div className="rounded-lg bg-red-50 p-2">
                <div className="text-[10px] text-[#DC2626]">Duplicates</div>
                <div className="font-mono font-bold text-[#DC2626]">{result.naiveDuplicates}</div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-white p-3.5">
            <div className="flex items-center justify-between text-xs font-bold text-[#15803D]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Safe MovieSeat Lock
              </span>
              <span className="font-mono text-[10px] text-[#64748B]">{result.labRunId}</span>
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg bg-emerald-50 p-2">
                <div className="text-[10px] text-[#15803D]">Reserved</div>
                <div className="font-mono font-bold text-[#15803D]">{result.safeSuccessfulHolds}</div>
              </div>
              <div className="rounded-lg bg-amber-50 p-2">
                <div className="text-[10px] text-[#B45309]">409 Conflicts</div>
                <div className="font-mono font-bold text-[#B45309]">{result.safeConflicts}</div>
              </div>
              <div className="rounded-lg bg-emerald-50 p-2">
                <div className="text-[10px] text-[#15803D]">Duplicates</div>
                <div className="font-mono font-bold text-[#15803D]">{result.safeDuplicateCount}</div>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-[#64748B]">
              Winner: <strong className="text-[#172033]">{result.safeWinner || "None"}</strong> • Show{" "}
              <span className="font-mono">{result.showCode}</span> • Avg {result.avgLatencyMs} ms
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
