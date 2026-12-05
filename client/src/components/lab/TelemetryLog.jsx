import { useState, useEffect, useCallback, useMemo } from "react";
import { Search, ScrollText, RefreshCw } from "lucide-react";
import * as labApi from "../../services/labApi";

export default function TelemetryLog({ drops = [], token, refreshTick, onOverviewLoaded }) {
  const [logs, setLogs] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterDropSlug, setFilterDropSlug] = useState("");
  const [filterAction, setFilterAction] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [limit, setLimit] = useState(50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadTelemetry = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await labApi.getTelemetry(
        { limit, dropSlug: filterDropSlug, action: filterAction },
        token
      );
      setLogs(res.logs || []);
      if (res.overview) {
        onOverviewLoaded?.(res.overview);
      }
      setError("");
    } catch (err) {
      setError(err.message || "Failed to fetch backend telemetry.");
    } finally {
      setLoading(false);
    }
  }, [token, limit, filterDropSlug, filterAction, onOverviewLoaded]);

  useEffect(() => {
    loadTelemetry();
  }, [loadTelemetry, refreshTick]);

  const visibleLogs = useMemo(() => {
    const cleanQuery = searchTerm.trim().toLowerCase();
    return logs.filter((row) => {
      if (statusFilter === "SUCCESS" && row.statusCode >= 400) return false;
      if (statusFilter === "CONFLICT" && row.statusCode !== 409) return false;
      if (statusFilter === "ERROR" && (row.statusCode < 400 || row.statusCode === 409)) return false;

      if (cleanQuery) {
        const haystack = `${row.action} ${row.unitCode || ""} ${row.detail || ""} ${row.actorLabel || ""}`.toLowerCase();
        if (!haystack.includes(cleanQuery)) return false;
      }
      return true;
    });
  }, [logs, statusFilter, searchTerm]);

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
      <div className="flex flex-col gap-3 border-b border-[#E2E8F0] pb-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#172033]">
              <ScrollText className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
              <span>Backend Audit Telemetry Stream</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Sanitized MongoDB event logs (7-day TTL; secrets and holdTokens excluded).
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={loadTelemetry}
            className="te-btn-secondary min-h-[38px] px-3.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>{loading ? "Syncing..." : "Refresh Logs"}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search action, unit, actor, or detail..."
              aria-label="Search telemetry logs"
              className="te-input min-h-[38px] pl-8 text-xs"
            />
          </div>

          <select
            aria-label="Filter telemetry by drop"
            value={filterDropSlug}
            onChange={(e) => setFilterDropSlug(e.target.value)}
            className="min-h-[38px] rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs font-semibold text-[#172033] outline-none focus:border-[#2563EB]"
          >
            <option value="">All Drops / Shows</option>
            {drops.map((d) => (
              <option key={d.slug} value={d.slug}>
                {d.title}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter telemetry by action"
            value={filterAction}
            onChange={(e) => setFilterAction(e.target.value)}
            className="min-h-[38px] rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs font-semibold text-[#172033] outline-none focus:border-[#2563EB]"
          >
            <option value="ALL">All Actions</option>
            <option value="INVENTORY_HOLD_ACQUIRED">INVENTORY_HOLD_ACQUIRED</option>
            <option value="INVENTORY_HOLD_CONFLICT">INVENTORY_HOLD_CONFLICT</option>
            <option value="LAB_STORM_SUMMARY">LAB_STORM_SUMMARY</option>
            <option value="LAB_NAIVE_VS_SAFE">LAB_NAIVE_VS_SAFE</option>
            <option value="BOOKING_CONFIRMED">BOOKING_CONFIRMED</option>
            <option value="BOOKING_CANCELLED">BOOKING_CANCELLED</option>
            <option value="MOVIE_HOLD_ACQUIRED">MOVIE_HOLD_ACQUIRED</option>
            <option value="MOVIE_HOLD_CONFLICT">MOVIE_HOLD_CONFLICT</option>
            <option value="MOVIE_BOOKING_CONFIRMED">MOVIE_BOOKING_CONFIRMED</option>
            <option value="MOVIE_BOOKING_CANCELLED">MOVIE_BOOKING_CANCELLED</option>
            <option value="LAB_MOVIE_STORM_SUMMARY">LAB_MOVIE_STORM_SUMMARY</option>
            <option value="LAB_MOVIE_CONCURRENCY_DEMO">LAB_MOVIE_CONCURRENCY_DEMO</option>
          </select>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Filter telemetry by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-[38px] rounded-xl border border-[#E2E8F0] bg-white px-2 text-xs font-semibold text-[#172033] outline-none focus:border-[#2563EB]"
            >
              <option value="ALL">All Statuses</option>
              <option value="SUCCESS">2xx OK</option>
              <option value="CONFLICT">409 Conflict</option>
              <option value="ERROR">Other Errors</option>
            </select>

            <select
              aria-label="Telemetry limit"
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="min-h-[38px] rounded-xl border border-[#E2E8F0] bg-white px-2 text-xs font-semibold text-[#172033] outline-none focus:border-[#2563EB]"
            >
              <option value={25}>25 rows</option>
              <option value={50}>50 rows</option>
              <option value={100}>100 rows</option>
            </select>
          </div>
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

      <div className="mt-3.5 max-h-80 overflow-auto rounded-xl border border-[#E2E8F0] bg-white">
        {visibleLogs.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#64748B]">
            No matching telemetry logs found.
          </div>
        ) : (
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="sticky top-0 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-bold text-[#64748B]">
              <tr>
                <th className="px-3.5 py-2.5">Timestamp</th>
                <th className="px-3.5 py-2.5">Event Action</th>
                <th className="px-3.5 py-2.5">Status</th>
                <th className="px-3.5 py-2.5">Unit / Seat</th>
                <th className="px-3.5 py-2.5">Latency</th>
                <th className="px-3.5 py-2.5">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7] bg-white">
              {visibleLogs.map((row, idx) => (
                <tr key={`${row.action}-${row.createdAt}-${idx}`} className="hover:bg-[#F8FAFC]">
                  <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[10px] text-[#64748B]">
                    {new Date(row.createdAt).toLocaleTimeString()}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-[11px] font-bold text-[#172033]">
                    {row.action}
                    {row.isLabTelemetry && (
                      <span className="ml-1.5 rounded bg-[#EFF6FF] px-1.5 py-0.5 text-[9px] font-bold text-[#2563EB]">
                        LAB
                      </span>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono font-bold">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] ${
                        row.statusCode < 400
                          ? "bg-emerald-50 text-[#15803D]"
                          : row.statusCode === 409
                          ? "bg-amber-50 text-[#B45309]"
                          : "bg-red-50 text-[#DC2626]"
                      }`}
                    >
                      {row.statusCode}
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-[11px] font-semibold text-[#172033]">
                    {row.unitCode || "—"}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#172033]">
                    {row.latencyMs} ms
                  </td>
                  <td className="max-w-xs truncate px-3.5 py-2.5 text-[11px] text-[#64748B]" title={row.detail}>
                    {row.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
