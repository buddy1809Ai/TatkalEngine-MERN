import { useState } from "react";
import { BarChart3, ChevronDown, ChevronUp } from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from "recharts";
import LabTermTooltip from "./LabTermTooltip";

export default function LatencyChart({ metrics, latencyBuckets = [] }) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  const hasSamples = metrics && !metrics.insufficientSamples && latencyBuckets.length > 0;
  const total = Number(metrics?.totalRequests || 0);
  const successRate = total > 0 ? ((Number(metrics.successCount || 0) / total) * 100).toFixed(1) : "0.0";
  const rejectRate =
    total > 0
      ? (((Number(metrics.conflictCount || 0) + Number(metrics.rateLimitedCount || 0)) / total) * 100).toFixed(1)
      : "0.0";
  const failureRate = total > 0 ? ((Number(metrics.errorCount || 0) / total) * 100).toFixed(1) : "0.0";

  return (
    <section aria-labelledby="performance-heading" className="te-card p-5 sm:p-6">
      <div className="border-b border-[#EDF2F7] pb-4">
        <h2
          id="performance-heading"
          className="flex items-center gap-2 text-base font-extrabold text-[#172033]"
        >
          <BarChart3 className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
          <span>System Performance</span>
        </h2>
        <p className="mt-0.5 text-xs text-[#64748B]">
          Measured backend response times and throughput from your latest booking test.
        </p>
      </div>

      {!hasSamples ? (
        <div className="mt-4 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-[#64748B]">
          {metrics?.note ||
            "Run a booking test above to see real measured response times, P95 latency, and throughput."}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {/* Core 3 Performance Metrics Only Initially */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
              <div className="text-xs font-medium text-[#64748B]">Average Response Time</div>
              <div className="mt-1 font-mono text-xl font-extrabold text-[#172033]">
                {metrics.avgLatencyMs ?? "—"} <span className="text-xs font-semibold text-[#64748B]">ms</span>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
              <div className="flex items-center gap-1 text-xs font-medium text-[#64748B]">
                <span>P95 Response Time</span>
                <LabTermTooltip
                  term="P95 Latency"
                  definition="95% of requests completed within this time."
                />
              </div>
              <div className="mt-1 font-mono text-xl font-extrabold text-[#172033]">
                {metrics.p95Ms ?? "—"} <span className="text-xs font-semibold text-[#64748B]">ms</span>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
              <div className="text-xs font-medium text-[#64748B]">Requests Per Second</div>
              <div className="mt-1 font-mono text-xl font-extrabold text-[#2563EB]">
                {metrics.requestsPerSecond ?? "—"} <span className="text-xs font-semibold text-[#64748B]">req/s</span>
              </div>
            </div>
          </div>

          {/* One Clean Response Distribution Chart */}
          <div className="h-60 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={latencyBuckets} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="bucket" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#E2E8F0",
                    borderRadius: "10px",
                    fontSize: "12px",
                    color: "#172033",
                    boxShadow: "0 4px 12px rgba(15, 23, 42, 0.08)"
                  }}
                />
                <Bar
                  dataKey="count"
                  name="Requests"
                  fill="#2563EB"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={48}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Expandable Performance Details */}
          <div className="border-t border-[#EDF2F7] pt-3">
            <button
              type="button"
              onClick={() => setDetailsOpen((prev) => !prev)}
              aria-expanded={detailsOpen}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-[#64748B] transition hover:text-[#172033]"
            >
              {detailsOpen ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Performance Details</span>
            </button>

            {detailsOpen && (
              <div className="mt-3 space-y-3">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <div className="text-[11px] font-medium text-[#64748B]">P50 Latency</div>
                    <div className="mt-1 font-mono text-sm font-bold text-[#172033]">
                      {metrics.p50Ms} ms
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <div className="text-[11px] font-medium text-[#64748B]">P99 Latency</div>
                    <div className="mt-1 font-mono text-sm font-bold text-[#172033]">
                      {metrics.p99Ms} ms
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <div className="text-[11px] font-medium text-[#64748B]">Min / Max</div>
                    <div className="mt-1 font-mono text-xs font-bold text-[#172033]">
                      {metrics.minLatencyMs} / {metrics.maxLatencyMs} ms
                    </div>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                    <div className="text-[11px] font-medium text-[#15803D]">Success Rate</div>
                    <div className="mt-1 font-mono text-sm font-bold text-[#15803D]">
                      {successRate}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <div className="text-[11px] font-medium text-[#B45309]">Rejected (409/429)</div>
                    <div className="mt-1 font-mono text-sm font-bold text-[#B45309]">
                      {rejectRate}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3">
                    <div className="text-[11px] font-medium text-[#DC2626]">Errors (5xx)</div>
                    <div className="mt-1 font-mono text-sm font-bold text-[#DC2626]">
                      {failureRate}%
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-[#64748B]">
                  All latency percentiles and throughput values are calculated server-side from actual Express request timings across {metrics.totalRequests} executed calls ({metrics.totalElapsedMs} ms total duration).
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
