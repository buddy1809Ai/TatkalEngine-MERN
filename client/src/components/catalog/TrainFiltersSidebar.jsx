import { useState, useEffect } from "react";
import { SlidersHorizontal, ChevronDown, ChevronUp, X } from "lucide-react";

const TIME_SLOTS = [
  { id: "EARLY_MORNING", label: "Early Morning (00:00 – 06:00)" },
  { id: "MORNING", label: "Morning (06:00 – 12:00)" },
  { id: "AFTERNOON", label: "Afternoon (12:00 – 18:00)" },
  { id: "EVENING", label: "Evening (18:00 – 24:00)" }
];

const TRAIN_TYPES = [
  { id: "SUPERFAST", label: "Rajdhani / Shatabdi / Superfast" },
  { id: "EXPRESS", label: "Duronto / Express" }
];

const CLASS_FILTERS = [
  { id: "1A", label: "1A — AC First Class" },
  { id: "2A", label: "2A — AC 2 Tier" },
  { id: "3A", label: "3A — AC 3 Tier" },
  { id: "SL", label: "SL — Sleeper" }
];

const AVAILABILITY_FILTERS = [
  { id: "AVAILABLE", label: "Available" },
  { id: "RAC", label: "RAC / Held Queue" },
  { id: "WL", label: "Waitlist" }
];

function FilterGroup({ title, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-t border-[#EDF2F7] pt-3 first:border-t-0 first:pt-0">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-expanded={open}
        className="flex min-h-[36px] w-full items-center justify-between text-left text-xs font-bold text-[#172033]"
      >
        <span>{title}</span>
        {open ? (
          <ChevronUp className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
        )}
      </button>
      {open && <div className="mt-2 space-y-2">{children}</div>}
    </div>
  );
}

function toggleArrayValue(list, value) {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

export default function TrainFiltersSidebar({
  filters,
  onChangeFilters,
  onClearAll,
  mobileOpen = false,
  onCloseMobile
}) {
  const activeCount =
    filters.timeSlots.length +
    filters.trainTypes.length +
    filters.classes.length +
    filters.availability.length +
    (filters.minFare > 0 || filters.maxFare < 8000 ? 1 : 0);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onCloseMobile?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const filterContent = (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
          <h2 className="text-sm font-bold text-[#172033]">
            Filters{activeCount > 0 ? ` (${activeCount})` : ""}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClearAll}
          className="text-xs font-semibold text-[#7C3AED] hover:text-[#6D28D9]"
        >
          Clear All
        </button>
      </div>

      <FilterGroup title="Departure Time">
        {TIME_SLOTS.map((slot) => (
          <label
            key={slot.id}
            className="flex min-h-[32px] cursor-pointer items-center gap-2.5 text-xs text-[#172033]"
          >
            <input
              type="checkbox"
              checked={filters.timeSlots.includes(slot.id)}
              onChange={() =>
                onChangeFilters({
                  ...filters,
                  timeSlots: toggleArrayValue(filters.timeSlots, slot.id)
                })
              }
              className="h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] accent-[#2563EB]"
            />
            <span>{slot.label}</span>
          </label>
        ))}
      </FilterGroup>

      <FilterGroup title="Train Type">
        {TRAIN_TYPES.map((t) => (
          <label
            key={t.id}
            className="flex min-h-[32px] cursor-pointer items-center gap-2.5 text-xs text-[#172033]"
          >
            <input
              type="checkbox"
              checked={filters.trainTypes.includes(t.id)}
              onChange={() =>
                onChangeFilters({
                  ...filters,
                  trainTypes: toggleArrayValue(filters.trainTypes, t.id)
                })
              }
              className="h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] accent-[#2563EB]"
            />
            <span>{t.label}</span>
          </label>
        ))}
      </FilterGroup>

      <FilterGroup title="Classes">
        {CLASS_FILTERS.map((cls) => (
          <label
            key={cls.id}
            className="flex min-h-[32px] cursor-pointer items-center gap-2.5 text-xs text-[#172033]"
          >
            <input
              type="checkbox"
              checked={filters.classes.includes(cls.id)}
              onChange={() =>
                onChangeFilters({
                  ...filters,
                  classes: toggleArrayValue(filters.classes, cls.id)
                })
              }
              className="h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] accent-[#2563EB]"
            />
            <span>{cls.label}</span>
          </label>
        ))}
      </FilterGroup>

      <FilterGroup title="Availability">
        {AVAILABILITY_FILTERS.map((av) => (
          <label
            key={av.id}
            className="flex min-h-[32px] cursor-pointer items-center gap-2.5 text-xs text-[#172033]"
          >
            <input
              type="checkbox"
              checked={filters.availability.includes(av.id)}
              onChange={() =>
                onChangeFilters({
                  ...filters,
                  availability: toggleArrayValue(filters.availability, av.id)
                })
              }
              className="h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] accent-[#2563EB]"
            />
            <span>{av.label}</span>
          </label>
        ))}
      </FilterGroup>

      <FilterGroup title="Fare Range (₹)">
        <div className="space-y-2.5">
          <input
            type="range"
            min={0}
            max={8000}
            step={100}
            aria-label="Maximum fare filter"
            value={filters.maxFare}
            onChange={(e) =>
              onChangeFilters({
                ...filters,
                maxFare: Number(e.target.value)
              })
            }
            className="w-full accent-[#2563EB]"
          />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="filter-min-fare" className="block text-[10px] text-[#64748B]">
                Min Fare
              </label>
              <input
                id="filter-min-fare"
                type="number"
                min={0}
                max={filters.maxFare}
                value={filters.minFare}
                onChange={(e) =>
                  onChangeFilters({
                    ...filters,
                    minFare: Math.max(0, Number(e.target.value) || 0)
                  })
                }
                className="mt-0.5 min-h-[38px] w-full rounded-lg border border-[#E2E8F0] px-2 font-mono text-xs text-[#172033]"
              />
            </div>
            <div>
              <label htmlFor="filter-max-fare" className="block text-[10px] text-[#64748B]">
                Max Fare
              </label>
              <input
                id="filter-max-fare"
                type="number"
                min={filters.minFare}
                max={8000}
                value={filters.maxFare}
                onChange={(e) =>
                  onChangeFilters({
                    ...filters,
                    maxFare: Math.min(8000, Math.max(filters.minFare, Number(e.target.value) || 0))
                  })
                }
                className="mt-0.5 min-h-[38px] w-full rounded-lg border border-[#E2E8F0] px-2 font-mono text-xs text-[#172033]"
              />
            </div>
          </div>
        </div>
      </FilterGroup>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Left Sidebar (sticky only when 3 columns sit side-by-side at >= 1280px to avoid overlapping row below at 1024px) */}
      <aside
        aria-label="Train Filters"
        className="hidden lg:block xl:sticky xl:top-[84px]"
      >
        <div className="te-card p-5 xl:max-h-[calc(100dvh-104px)] xl:overflow-y-auto">
          {filterContent}
        </div>
      </aside>

      {/* Mobile / Tablet Filter Drawer */}
      {mobileOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseMobile?.();
          }}
          className="fixed inset-0 z-50 flex items-end bg-slate-900/50 backdrop-blur-sm lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Train Filters Drawer"
        >
          <div className="max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl border-t border-[#E2E8F0] bg-white p-5 shadow-2xl">
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close filters drawer"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#172033]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {filterContent}
            <button
              type="button"
              onClick={onCloseMobile}
              className="te-btn-primary mt-5 w-full"
            >
              Apply Filters
            </button>
          </div>
        </div>
      )}
    </>
  );
}
