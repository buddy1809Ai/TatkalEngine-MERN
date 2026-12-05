import { useEffect, useState } from "react";
import { Zap, CheckCircle2, Info, Train } from "lucide-react";

function formatDurationParts(msDiff) {
  if (msDiff <= 0) return null;
  const totalSec = Math.floor(msDiff / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return {
    hours: String(hours).padStart(2, "0"),
    minutes: String(minutes).padStart(2, "0"),
    seconds: String(seconds).padStart(2, "0")
  };
}

export default function TatkalSidebar({ drops = [], onSelectTrain }) {
  const [nowMs, setNowMs] = useState(Date.now());

  // Featured high-rush railway train first, otherwise first active rush drop
  const featuredDrop =
    drops.find((d) => d.category === "EXPRESS_TATKAL" && d.rushModeActive) ||
    drops.find((d) => d.rushModeActive) ||
    drops[0] ||
    null;

  const targetOpenMs = featuredDrop?.dropOpenAt ? new Date(featuredDrop.dropOpenAt).getTime() : 0;
  const isFutureDrop = Boolean(targetOpenMs && targetOpenMs > nowMs);

  useEffect(() => {
    if (!isFutureDrop) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isFutureDrop]);

  const countdown = isFutureDrop ? formatDurationParts(targetOpenMs - nowMs) : null;

  // Real aggregated seat inventory counts across currently loaded drops
  const totals = drops.reduce(
    (acc, d) => {
      acc.available += Number(d.availableCount || 0);
      acc.held += Number(d.heldCount || 0);
      acc.booked += Number(d.bookedCount || 0);
      acc.waitlist += Number(d.waitlistCount || 0);
      acc.total += Number(d.totalUnits || 0);
      return acc;
    },
    { available: 0, held: 0, booked: 0, waitlist: 0, total: 0 }
  );

  const denominator = Math.max(1, totals.total);
  const availPct = Math.round((totals.available / denominator) * 100);
  const heldPct = Math.round((totals.held / denominator) * 100);
  const bookedOrWlPct = Math.max(0, 100 - availPct - heldPct);

  // Pure SVG ring geometry (no heavy Recharts library on storefront initial load)
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const availStroke = (availPct / 100) * circumference;
  const heldStroke = (heldPct / 100) * circumference;
  const bookedStroke = (bookedOrWlPct / 100) * circumference;

  return (
    <aside
      aria-label="Tatkal Drop & Availability Insights"
      className="min-w-0 grid grid-cols-1 gap-4 md:grid-cols-2 lg:col-span-full lg:grid-cols-3 xl:sticky xl:top-[84px] xl:col-span-1 xl:grid-cols-1"
    >
      {/* 1. Next Tatkal Drop Card */}
      <section className="te-card p-5">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#2563EB]">
            <Zap className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-extrabold text-[#172033]">Tatkal Drop</h2>
            <p className="text-[11px] text-[#64748B]">
              {countdown ? "Next Tatkal booking window" : "Current drop window status"}
            </p>
          </div>
        </div>

        {countdown ? (
          <div className="mt-3.5 grid grid-cols-3 gap-2">
            {[
              { value: countdown.hours, label: "Hours" },
              { value: countdown.minutes, label: "Minutes" },
              { value: countdown.seconds, label: "Seconds" }
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-[#DBEAFE] bg-[#F5F3FF] py-2.5 text-center"
              >
                <div className="font-mono text-lg font-extrabold text-[#2563EB]">
                  {item.value}
                </div>
                <div className="text-[10px] font-medium text-[#64748B]">{item.label}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-3.5 rounded-xl border border-[#DBEAFE] bg-gradient-to-r from-[#EFF6FF] to-[#F5F3FF] p-3.5 text-center">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#2563EB]">
              Drop Window Open Now
            </div>
            <div className="mt-0.5 text-[11px] text-[#64748B]">
              {featuredDrop
                ? `Batch queue admitting ${featuredDrop.waitingRoomBatchSize} users/cycle`
                : "Connect database & seed drops"}
            </div>
          </div>
        )}

        {featuredDrop && (
          <div className="mt-3.5 rounded-xl border border-[#EDF2F7] bg-[#F8FAFC] p-3">
            <div className="flex items-start gap-2">
              <Train className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-[#172033]">{featuredDrop.title}</div>
                <div className="mt-0.5 text-[11px] text-[#64748B]">
                  {featuredDrop.availableCount} of {featuredDrop.totalUnits} units currently open.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectTrain?.(featuredDrop.slug)}
              className="mt-2.5 w-full rounded-lg border border-[#DBEAFE] bg-white py-1.5 text-xs font-bold text-[#2563EB] transition hover:bg-[#EFF6FF]"
            >
              Select Featured Train
            </button>
          </div>
        )}
      </section>

      {/* 2. Seat Availability Card (Lightweight SVG Donut) */}
      <section className="te-card p-5">
        <h2 className="text-sm font-extrabold text-[#172033]">
          Seat Availability{" "}
          <span className="font-normal text-[#64748B]">(All Loaded)</span>
        </h2>

        {totals.total === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-4 text-center text-xs text-[#64748B]">
            No inventory data loaded yet.
          </div>
        ) : (
          <div className="mt-4 flex items-center gap-3">
            <div className="relative h-24 w-24 shrink-0 min-[1440px]:h-28 min-[1440px]:w-28">
              <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
                <circle
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="transparent"
                  stroke="#EDF2F7"
                  strokeWidth="10"
                />
                {availStroke > 0 && (
                  <circle
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="transparent"
                    stroke="#16A34A"
                    strokeWidth="10"
                    strokeDasharray={`${availStroke} ${circumference}`}
                    strokeDashoffset={0}
                  />
                )}
                {heldStroke > 0 && (
                  <circle
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="transparent"
                    stroke="#D97706"
                    strokeWidth="10"
                    strokeDasharray={`${heldStroke} ${circumference}`}
                    strokeDashoffset={-availStroke}
                  />
                )}
                {bookedStroke > 0 && (
                  <circle
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="transparent"
                    stroke="#DC2626"
                    strokeWidth="10"
                    strokeDasharray={`${bookedStroke} ${circumference}`}
                    strokeDashoffset={-(availStroke + heldStroke)}
                  />
                )}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
                <span className="text-sm font-extrabold leading-none text-[#172033] min-[1440px]:text-lg">
                  {availPct}%
                </span>
                <span className="mt-0.5 text-[9px] font-medium leading-tight text-[#64748B] min-[1440px]:text-[10px]">
                  Seats Open
                </span>
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-2 text-[11px] min-[1440px]:text-xs">
              <div className="flex items-center justify-between gap-1.5">
                <span className="flex items-center gap-1.5 whitespace-nowrap text-[#172033]">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-[#16A34A]" /> Available
                </span>
                <span className="font-mono font-bold text-[#172033]">{availPct}%</span>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="flex items-center gap-1.5 whitespace-nowrap text-[#172033]">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-[#D97706]" /> Held / RAC
                </span>
                <span className="font-mono font-bold text-[#172033]">{heldPct}%</span>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="flex items-center gap-1.5 whitespace-nowrap text-[#172033]">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-[#DC2626]" /> Booked / WL
                </span>
                <span className="font-mono font-bold text-[#172033]">{bookedOrWlPct}%</span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 3. About TatkalEngine Card */}
      <section className="te-card p-5">
        <div className="flex items-center gap-2">
          <Info className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
          <h2 className="text-sm font-extrabold text-[#172033]">About TatkalEngine</h2>
        </div>

        <ul className="mt-3 space-y-2 text-xs text-[#64748B]">
          {[
            "Educational railway booking simulation",
            "FIFO virtual waiting queue",
            "Atomic inventory seat protection",
            "Simulated payments only (no real money)"
          ].map((point) => (
            <li key={point} className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#16A34A]" aria-hidden="true" />
              <span>{point}</span>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}
