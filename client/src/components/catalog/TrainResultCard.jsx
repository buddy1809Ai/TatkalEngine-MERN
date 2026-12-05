import { Train, ArrowRight, Zap, Clock } from "lucide-react";
import { parseDropMetadata, pluralizeUnit } from "../../utils/dropMetadata";

export default function TrainResultCard({
  drop,
  sectionStats = null,
  preferredClass = "ALL",
  onSelectTrain
}) {
  const meta = parseDropMetadata(drop);
  const available = Number(drop.availableCount || 0);
  const waitlist = Number(drop.waitlistCount || 0);

  const orderedSections = [...(drop.sections || [])].sort((a, b) => {
    if (preferredClass !== "ALL") {
      if (a.tierCode === preferredClass) return -1;
      if (b.tierCode === preferredClass) return 1;
    }
    return 0;
  });

  return (
    <article className="te-card w-full p-4 transition hover:border-[#CBD5E1] hover:shadow-md sm:p-5">
      {/* Row 1: Train Identity & Simulation Release Tag */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]">
            <Train className="h-5 w-5" aria-hidden="true" />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-[#DBEAFE] bg-[#EFF6FF] px-1.5 py-0.5 font-mono text-xs font-extrabold text-[#2563EB]">
                {meta.codeBadge}
              </span>
              <h3 className="text-sm font-bold text-[#172033] sm:text-base">{meta.displayName}</h3>
            </div>
            <p className="mt-0.5 text-xs text-[#64748B]">
              {meta.trainTypeLabel} • Simulated Demo Schedule
              {drop.rushModeActive && drop.waitingRoomBatchSize
                ? ` • Queue Batch ${drop.waitingRoomBatchSize}`
                : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {drop.rushModeActive ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#DDD6FE] bg-[#F5F3FF] px-2.5 py-1 text-[11px] font-semibold text-[#7C3AED]">
              <Zap className="h-3 w-3" aria-hidden="true" />
              <span>{available > 0 ? "Tatkal Rush" : "High Demand"}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-[#15803D]">
              <span>Direct Tatkal Open</span>
            </span>
          )}
        </div>
      </div>

      {/* Row 2: Departure -> Duration -> Arrival Timeline Bar */}
      <div className="mt-3.5 rounded-xl border border-[#EDF2F7] bg-[#F8FAFC] px-3.5 py-3">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(120px,auto)_minmax(120px,1fr)_minmax(120px,auto)] sm:items-center sm:gap-4">
          <div className="min-w-0">
            <div className="font-mono text-sm font-extrabold text-[#172033]">
              {meta.departureDisplay || "Scheduled"}
            </div>
            <div className="truncate text-xs font-semibold text-[#64748B]">{meta.origin}</div>
          </div>

          <div className="flex min-w-0 flex-col items-stretch justify-center">
            <span className="mb-1 flex items-center justify-center gap-1 text-center text-[11px] font-medium text-[#64748B]">
              <Clock className="h-3 w-3 shrink-0 text-[#94A3B8]" aria-hidden="true" />
              <span>{meta.durationDisplay || "Scheduled Express"}</span>
            </span>
            <div className="flex w-full items-center gap-1.5">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#2563EB]" />
              <span className="h-[2px] flex-1 rounded-full bg-gradient-to-r from-[#2563EB] to-[#7C3AED]" />
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#7C3AED]" />
            </div>
          </div>

          <div className="min-w-0 sm:text-right">
            <div className="font-mono text-sm font-extrabold text-[#172033]">
              {meta.arrivalDisplay || `${available}/${drop.totalUnits} open`}
            </div>
            <div className="truncate text-xs font-semibold text-[#64748B]">
              {meta.destination || "Destination"}
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Section Availability Matrix + Select CTA */}
      <div className="mt-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {orderedSections.map((sec) => {
            const stats = sectionStats?.[sec.tierCode];
            const secAvail = stats ? stats.available : available > 0 ? null : 0;
            const secHeld = stats ? stats.held : 0;

            let badgeText = "Check Open";
            let cardTone = "border-[#E2E8F0] bg-[#F8FAFC] text-[#172033]";
            let statusTone = "text-[#64748B]";

            if (secAvail !== null) {
              if (secAvail > 0) {
                badgeText = `Avail ${secAvail}`;
                cardTone = "border-emerald-200 bg-emerald-50/70 text-[#172033]";
                statusTone = "text-[#16A34A]";
              } else if (secHeld > 0) {
                badgeText = `RAC ${secHeld}`;
                cardTone = "border-amber-200 bg-amber-50/80 text-[#172033]";
                statusTone = "text-[#D97706]";
              } else {
                badgeText = waitlist > 0 ? `WL ${waitlist}` : "WL";
                cardTone = "border-red-200 bg-red-50/70 text-[#172033]";
                statusTone = "text-[#DC2626]";
              }
            }

            return (
              <div
                key={sec.tierCode}
                className={`min-w-[96px] rounded-xl border px-2.5 py-1.5 text-xs ${cardTone} ${
                  preferredClass === sec.tierCode ? "ring-2 ring-[#2563EB]/30" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">{sec.tierCode}</span>
                  <span className="font-mono font-semibold text-[#172033]">
                    {sec.priceInr === 0 ? "Free" : `₹${sec.priceInr.toLocaleString("en-IN")}`}
                  </span>
                </div>
                <div className={`mt-0.5 text-[11px] font-bold ${statusTone}`}>{badgeText}</div>
              </div>
            );
          })}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 sm:min-w-[164px] sm:flex-col sm:items-end">
          <div className="text-[11px] text-[#64748B]">
            <span className="font-mono font-bold text-[#15803D]">{available}</span> of{" "}
            {drop.totalUnits} {pluralizeUnit(drop.unitLabel, drop.totalUnits)} open
          </div>
          <button
            type="button"
            onClick={() => onSelectTrain(drop.slug)}
            className="te-btn-primary w-full min-w-[120px] shrink-0 px-4 sm:w-auto sm:min-w-[144px]"
          >
            <span>Select Train</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}
