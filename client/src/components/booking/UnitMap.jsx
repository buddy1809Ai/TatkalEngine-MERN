import { useMemo, useState, useEffect } from "react";
import { Train, Clock } from "lucide-react";

const RAILWAY_BERTH_LABELS = {
  LB: "Lower",
  MB: "Middle",
  UB: "Upper",
  SL: "Side Lower",
  SU: "Side Upper"
};

function getUnitTileVisuals({ unit, isSelected, isHeldByMe, remainingSeconds }) {
  if (isSelected) {
    return {
      cls: "border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8] ring-2 ring-[#2563EB]/25",
      subLabel: "Selected",
      disabled: false
    };
  }
  if (unit.status === "AVAILABLE") {
    return {
      cls: "border-emerald-300 bg-emerald-50/70 text-[#15803D] hover:border-[#16A34A] hover:bg-emerald-100/70",
      subLabel: `₹${unit.priceInr}`,
      disabled: false
    };
  }
  if (unit.status === "HELD" && isHeldByMe) {
    return {
      cls: "border-cyan-400 bg-cyan-50 text-cyan-800 ring-1 ring-cyan-300",
      subLabel: remainingSeconds > 0 ? `Your Hold • ${remainingSeconds}s` : "Your Hold",
      disabled: true
    };
  }
  if (unit.status === "HELD") {
    return {
      cls: "border-amber-300 bg-amber-50 text-[#D97706] cursor-not-allowed",
      subLabel: "Held",
      disabled: true
    };
  }
  return {
    cls: "border-[#E2E8F0] bg-[#F1F5F9] text-[#94A3B8] cursor-not-allowed",
    subLabel: "Booked",
    disabled: true
  };
}

function UnitButton({
  unit,
  isSelected,
  isHeldByMe,
  remainingSeconds,
  onSelect,
  badgeText = null
}) {
  const visual = getUnitTileVisuals({ unit, isSelected, isHeldByMe, remainingSeconds });

  return (
    <button
      type="button"
      disabled={visual.disabled}
      onClick={() => onSelect(unit)}
      aria-pressed={isSelected}
      aria-label={`${unit.unitCode}, ${unit.sectionCode}, ${unit.positionTag}, ${unit.priceInr} INR, ${
        isHeldByMe ? "held by you" : unit.status.toLowerCase()
      }`}
      className={`min-h-[48px] w-full rounded-xl border px-2.5 py-2 text-left transition ${visual.cls}`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="font-mono text-xs font-bold">{unit.unitCode}</span>
        {badgeText && (
          <span className="rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-[#172033] shadow-sm">
            {badgeText}
          </span>
        )}
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] font-medium opacity-95">
        <span className="truncate">{visual.subLabel}</span>
        {isHeldByMe && remainingSeconds > 0 && (
          <Clock className="h-3 w-3 shrink-0 text-cyan-700" aria-hidden="true" />
        )}
      </div>
    </button>
  );
}

/**
 * Light-themed Railway Coach & Berth Inventory Map:
 * Coach/class tabs + compartment & side-berth bay layout.
 */
export default function UnitMap({
  drop,
  units = [],
  selectedUnitIds = [],
  onUnitSelect,
  currentUserId = null,
  myHeldUnitIds = [],
  myHoldRemainingSeconds = 0,
  activeSection = "",
  onSectionChange = null
}) {
  const sections = drop?.sections || [];
  const [localSection, setLocalSection] = useState("");

  const currentSection = activeSection || localSection || sections[0]?.tierCode || "";
  const setSection = (code) => {
    if (onSectionChange) {
      onSectionChange(code);
    } else {
      setLocalSection(code);
    }
  };

  useEffect(() => {
    if (
      sections.length > 0 &&
      (!currentSection || !sections.some((s) => s.tierCode === currentSection))
    ) {
      setSection(sections[0].tierCode);
    }
  }, [drop?.slug]);

  const myHeldSet = useMemo(() => new Set(myHeldUnitIds.map(String)), [myHeldUnitIds]);
  const selectedSet = useMemo(() => new Set(selectedUnitIds.map(String)), [selectedUnitIds]);

  const sectionUnits = useMemo(
    () => (currentSection ? units.filter((u) => u.sectionCode === currentSection) : units),
    [units, currentSection]
  );

  const rowGroups = useMemo(() => {
    const map = new Map();
    for (const u of sectionUnits) {
      const key = u.rowGroup || "Coach Bay";
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(u);
    }
    return Array.from(map.entries());
  }, [sectionUnits]);

  const sectionAvailability = useMemo(() => {
    const counts = {};
    for (const u of units) {
      if (!counts[u.sectionCode]) counts[u.sectionCode] = { total: 0, available: 0 };
      counts[u.sectionCode].total += 1;
      if (u.status === "AVAILABLE") counts[u.sectionCode].available += 1;
    }
    return counts;
  }, [units]);

  return (
    <div className="te-card space-y-4 p-4 sm:p-5">
      {/* Header & Class Tabs */}
      <div className="flex flex-col gap-3 border-b border-[#EDF2F7] pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Train className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-[#172033]">Select Coach & Berth</h2>
          </div>

          {!currentUserId && (
            <span className="text-[11px] font-medium text-[#D97706]">
              Sign in to lock berths for 120s
            </span>
          )}
        </div>

        {/* Coach Class Tabs */}
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Train coach classes">
          {sections.map((sec) => {
            const stats = sectionAvailability[sec.tierCode] || { available: 0, total: 0 };
            const isActive = currentSection === sec.tierCode;
            return (
              <button
                key={sec.tierCode}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setSection(sec.tierCode)}
                className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-left text-xs transition ${
                  isActive
                    ? "border-[#2563EB] bg-[#EFF6FF] text-[#172033] ring-1 ring-[#BFDBFE]"
                    : "border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] hover:border-[#CBD5E1] hover:text-[#172033]"
                }`}
              >
                <div className="font-bold">{sec.name}</div>
                <div className="mt-0.5 flex items-center gap-2 text-[11px]">
                  <span className="font-mono font-semibold text-[#172033]">₹{sec.priceInr}</span>
                  <span className="text-[#94A3B8]">•</span>
                  <span
                    className={
                      stats.available > 0
                        ? "font-semibold text-[#16A34A]"
                        : "font-semibold text-[#DC2626]"
                    }
                  >
                    {stats.available} open
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Status Legend */}
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] font-medium text-[#64748B]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#16A34A]" /> Available
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#2563EB]" /> Selected
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-cyan-500" /> Held by You
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#D97706]" /> Held / RAC
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#CBD5E1]" /> Booked
          </span>
        </div>
      </div>

      {sectionUnits.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center text-xs text-[#64748B]">
          No berths loaded for class {currentSection}.
        </div>
      ) : (
        <div className="space-y-4">
          {rowGroups.map(([bayLabel, bayUnits]) => {
            const isEightBerth = bayUnits.length >= 7;
            const mainLeft = isEightBerth ? bayUnits.slice(0, 3) : bayUnits.slice(0, 2);
            const mainRight = isEightBerth ? bayUnits.slice(3, 6) : bayUnits.slice(2, 4);
            const sideBerths = isEightBerth ? bayUnits.slice(6) : bayUnits.slice(4);

            return (
              <div
                key={bayLabel}
                className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 sm:p-3.5"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-[#64748B]">
                  <span className="text-[#172033]">{bayLabel}</span>
                  <span>
                    Main Bay ({isEightBerth ? "LB • MB • UB" : "LB • UB"}) + Side (SL • SU)
                  </span>
                </div>

                <div className="flex flex-col gap-2 sm:grid sm:grid-cols-12 sm:items-center sm:gap-2.5">
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#E2E8F0] bg-white p-1.5 sm:col-span-7 sm:gap-2 sm:p-2">
                    <div className="min-w-0 space-y-1.5">
                      {mainLeft.map((u) => (
                        <UnitButton
                          key={u.id}
                          unit={u}
                          badgeText={u.positionTag}
                          isSelected={selectedSet.has(u.id)}
                          isHeldByMe={myHeldSet.has(u.id)}
                          remainingSeconds={myHoldRemainingSeconds}
                          onSelect={onUnitSelect}
                        />
                      ))}
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      {mainRight.map((u) => (
                        <UnitButton
                          key={u.id}
                          unit={u}
                          badgeText={u.positionTag}
                          isSelected={selectedSet.has(u.id)}
                          isHeldByMe={myHeldSet.has(u.id)}
                          remainingSeconds={myHoldRemainingSeconds}
                          onSelect={onUnitSelect}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-center py-0.5 sm:col-span-1 sm:h-full sm:min-h-[110px]">
                    <span className="whitespace-nowrap font-mono text-[10px] font-bold uppercase tracking-widest text-[#94A3B8] sm:rotate-90">
                      AISLE
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#E2E8F0] bg-white p-1.5 sm:col-span-4 sm:grid-cols-1 sm:gap-1.5 sm:p-2">
                    {sideBerths.map((u) => (
                      <UnitButton
                        key={u.id}
                        unit={u}
                        badgeText={`${u.positionTag} • ${RAILWAY_BERTH_LABELS[u.positionTag] || ""}`}
                        isSelected={selectedSet.has(u.id)}
                        isHeldByMe={myHeldSet.has(u.id)}
                        remainingSeconds={myHoldRemainingSeconds}
                        onSelect={onUnitSelect}
                      />
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
