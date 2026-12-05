import { useState, useMemo } from "react";
import { SlidersHorizontal, ArrowUpDown, Info, RotateCcw, Train } from "lucide-react";
import { parseDropMetadata, formatReadableDate } from "../../utils/dropMetadata";
import { extractStationCode } from "../../data/indianRailwayStations";
import TrainSearchPanel from "./TrainSearchPanel";
import TrainFiltersSidebar from "./TrainFiltersSidebar";
import TrainResultCard from "./TrainResultCard";
import TatkalSidebar from "./TatkalSidebar";

const INITIAL_FILTERS = {
  timeSlots: [],
  trainTypes: [],
  classes: [],
  availability: [],
  minFare: 0,
  maxFare: 8000
};

export default function DropsStorefront({
  drops = [],
  loading = false,
  error = "",
  onRetry = null,
  category,
  onCategoryChange,
  search,
  onSearchChange,
  journeyDate,
  onJourneyDateChange,
  passengerCount,
  onPassengerCountChange,
  onEnterDrop
}) {
  const [fromStation, setFromStation] = useState("");
  const [toStation, setToStation] = useState("");
  const [travelClass, setTravelClass] = useState("ALL");
  const [searchError, setSearchError] = useState("");

  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [sortBy, setSortBy] = useState("DEPARTURE");
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  // Per-section availability comes directly from /api/drops batched aggregation (zero N+1 /units calls)
  const sectionAvailabilityBySlug = useMemo(() => {
    const map = {};
    for (const d of drops) {
      if (d?.sectionSummary) {
        map[d.slug] = d.sectionSummary;
      }
    }
    return map;
  }, [drops]);

  const handleSwapStations = () => {
    setFromStation(toStation);
    setToStation(fromStation);
    setSearchError("");
  };

  const STATION_ALIASES = {
    mumbai: ["mumbai", "csmt", "mmct", "bombay", "lokmanya", "ltt", "dadar"],
    csmt: ["csmt", "mumbai", "vt"],
    mmct: ["mmct", "mumbai", "mumbai central"],
    delhi: ["delhi", "ndls", "dli", "new delhi", "hazrat"],
    ndls: ["ndls", "delhi", "new delhi"],
    dli: ["dli", "delhi", "delhi junction"],
    nagpur: ["nagpur", "ngp"],
    ngp: ["ngp", "nagpur"],
    pune: ["pune"],
    bengaluru: ["bengaluru", "bangalore", "sbc"],
    bangalore: ["bangalore", "bengaluru", "sbc"],
    sbc: ["sbc", "bengaluru", "bangalore"],
    chennai: ["chennai", "mas"],
    mas: ["mas", "chennai"],
    kolkata: ["kolkata", "howrah", "hwh", "koaa"],
    howrah: ["howrah", "hwh", "kolkata"],
    hwh: ["hwh", "howrah", "kolkata"],
    koaa: ["koaa", "kolkata", "howrah", "hwh"],
    bhopal: ["bhopal", "bpl"],
    bpl: ["bpl", "bhopal"],
    hyderabad: ["hyderabad", "hyb"],
    jaipur: ["jaipur", "jp"],
    ahmedabad: ["ahmedabad", "adi"],
    lucknow: ["lucknow", "lko"],
    patna: ["patna", "pnbe"],
    surat: ["surat", "st"],
    visakhapatnam: ["visakhapatnam", "vskp"],
    vijayawada: ["vijayawada", "bza"],
    itarsi: ["itarsi", "et"]
  };

  const normalizeStationQuery = (val) =>
    String(val || "")
      .replace(/\([^)]*\)/g, " ")
      .replace(/[^a-zA-Z0-9\s-]/g, " ")
      .trim()
      .toLowerCase();

  const matchesStationSegment = (segmentText, rawInput) => {
    const cleaned = normalizeStationQuery(rawInput);
    const code = extractStationCode(rawInput).toLowerCase();
    if (!cleaned && !code) return true;
    if (code && segmentText.includes(code)) return true;
    if (cleaned && segmentText.includes(cleaned)) return true;

    const tokens = [
      ...(code ? [code] : []),
      ...cleaned.split(/\s+/).filter((t) => t.length >= 2)
    ];
    if (tokens.length === 0) return true;
    return tokens.some((token) => {
      const variants = STATION_ALIASES[token] || [token];
      return variants.some((v) => segmentText.includes(v));
    });
  };

  const handleSubmitSearch = (e) => {
    e.preventDefault();
    const codeFrom = extractStationCode(fromStation);
    const codeTo = extractStationCode(toStation);
    const cleanFrom = normalizeStationQuery(fromStation);
    const cleanTo = normalizeStationQuery(toStation);

    if ((codeFrom && codeTo && codeFrom === codeTo) || (cleanFrom && cleanTo && cleanFrom === cleanTo)) {
      setSearchError("Origin and destination stations cannot be the same.");
      return;
    }

    setSearchError("");
    // Keep local station filtering instant over /api/drops corridor dataset
    onSearchChange("");
  };

  const handleExploreAll = () => {
    setFromStation("");
    setToStation("");
    setTravelClass("ALL");
    setSearchError("");
    onSearchChange("");
    onCategoryChange("ALL");
    setFilters(INITIAL_FILTERS);
  };

  const filteredAndSortedDrops = useMemo(() => {
    const codeFrom = extractStationCode(fromStation);
    const codeTo = extractStationCode(toStation);
    const cleanFrom = normalizeStationQuery(fromStation);
    const cleanTo = normalizeStationQuery(toStation);

    if ((codeFrom && codeTo && codeFrom === codeTo) || (cleanFrom && cleanTo && cleanFrom === cleanTo)) {
      return [];
    }

    const matched = drops.filter((drop) => {
      if (drop.category !== "EXPRESS_TATKAL") return false;
      const meta = parseDropMetadata(drop);
      const originText = `${meta.origin || ""} ${drop.title} ${drop.slug}`.toLowerCase();
      const destText = `${meta.destination || ""} ${drop.title} ${drop.slug}`.toLowerCase();

      if ((fromStation || "").trim() && !matchesStationSegment(originText, fromStation)) return false;
      if ((toStation || "").trim() && !matchesStationSegment(destText, toStation)) return false;

      if (travelClass !== "ALL") {
        const hasClass = (drop.sections || []).some((s) => s.tierCode === travelClass);
        if (!hasClass) return false;
      }

      if (filters.timeSlots.length > 0 && !filters.timeSlots.includes(meta.timeSlot)) {
        return false;
      }

      if (filters.trainTypes.length > 0 && !filters.trainTypes.includes(meta.trainType)) {
        return false;
      }

      if (filters.classes.length > 0) {
        const tierSet = new Set((drop.sections || []).map((s) => s.tierCode));
        if (!filters.classes.some((c) => tierSet.has(c))) return false;
      }

      if (filters.availability.length > 0) {
        const hasAvail = Number(drop.availableCount || 0) > 0;
        const hasRac = Number(drop.heldCount || 0) > 0;
        const hasWl = Number(drop.waitlistCount || 0) > 0 || !hasAvail;
        const passAvail =
          (filters.availability.includes("AVAILABLE") && hasAvail) ||
          (filters.availability.includes("RAC") && hasRac) ||
          (filters.availability.includes("WL") && hasWl);
        if (!passAvail) return false;
      }

      const dropMinFare = meta.minFare;
      const dropMaxFare = meta.maxFare;
      if (dropMaxFare < filters.minFare || dropMinFare > filters.maxFare) {
        return false;
      }

      return true;
    });

    return matched.sort((a, b) => {
      const metaA = parseDropMetadata(a);
      const metaB = parseDropMetadata(b);
      if (sortBy === "LOWEST_FARE") return metaA.minFare - metaB.minFare;
      if (sortBy === "MOST_AVAILABLE") return (b.availableCount || 0) - (a.availableCount || 0);
      return metaA.departureMinutes - metaB.departureMinutes;
    });
  }, [drops, fromStation, toStation, travelClass, filters, sortBy]);

  const showRightSidebar = drops.length > 0 || loading;

  return (
    <div className="space-y-5 sm:space-y-6">
      <TrainSearchPanel
        fromStation={fromStation}
        toStation={toStation}
        onFromChange={(val) => {
          setFromStation(val);
          if (!val && !toStation && search) onSearchChange("");
        }}
        onToChange={(val) => {
          setToStation(val);
          if (!val && !fromStation && search) onSearchChange("");
        }}
        onSwapStations={handleSwapStations}
        journeyDate={journeyDate}
        onJourneyDateChange={onJourneyDateChange}
        passengerCount={passengerCount}
        onPassengerCountChange={onPassengerCountChange}
        travelClass={travelClass}
        onTravelClassChange={setTravelClass}
        searchError={searchError}
        loading={loading}
        onSubmitSearch={handleSubmitSearch}
        onExploreAll={handleExploreAll}
      />

      {/* Railway Catalog Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-xs font-bold text-[#2563EB]">
          <Train className="h-4 w-4" aria-hidden="true" />
          <span>Simulated Indian Railways & Tatkal Berth Bookings</span>
        </div>

        <button
          type="button"
          onClick={() => setMobileFilterOpen(true)}
          className="te-btn-secondary px-3.5 lg:hidden"
        >
          <SlidersHorizontal className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
          <span>Filters</span>
        </button>
      </div>

      {/* Responsive Storefront Layout: Left Filters | Flexible Center Results | Right Insights */}
      <div
        className={`te-storefront-grid ${!showRightSidebar ? "te-storefront-grid--no-right" : ""}`}
      >
        <TrainFiltersSidebar
          filters={filters}
          onChangeFilters={setFilters}
          onClearAll={() => {
            setFilters(INITIAL_FILTERS);
            setTravelClass("ALL");
          }}
          mobileOpen={mobileFilterOpen}
          onCloseMobile={() => setMobileFilterOpen(false)}
        />

        {/* Center Results Column */}
        <section aria-label="Available Trains" className="min-w-0 space-y-4">
          <div className="te-card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div>
              <h2 className="text-sm font-extrabold text-[#172033]">
                {fromStation || toStation
                  ? `Trains${fromStation ? ` from ${fromStation}` : ""}${toStation ? ` to ${toStation}` : ""}`
                  : "Available Express & Tatkal Trains"}
              </h2>
              <p className="text-[11px] text-[#64748B]">
                {filteredAndSortedDrops.length}{" "}
                {filteredAndSortedDrops.length === 1 ? "train found" : "trains found"} •{" "}
                {formatReadableDate(journeyDate)} • {passengerCount}{" "}
                {passengerCount === 1 ? "Passenger" : "Passengers"}
                {travelClass !== "ALL" ? ` • ${travelClass}` : ""}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
              <label htmlFor="sort-trains" className="sr-only">
                Sort trains
              </label>
              <div className="flex h-[38px] items-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 transition focus-within:border-[#2563EB]">
                <select
                  id="sort-trains"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="cursor-pointer bg-transparent py-0.5 text-xs font-semibold text-[#172033] focus:outline-none"
                >
                  <option value="DEPARTURE">Departure (Earliest)</option>
                  <option value="LOWEST_FARE">Lowest Fare</option>
                  <option value="MOST_AVAILABLE">Most Berths Open</option>
                </select>
              </div>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#DC2626]"
            >
              <span>{error}</span>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-300 bg-white px-3 text-xs font-bold text-[#DC2626] hover:bg-red-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}

          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-52 animate-pulse rounded-2xl border border-[#E2E8F0] bg-white p-5"
                />
              ))}
            </div>
          ) : filteredAndSortedDrops.length === 0 ? (
            <div className="te-card p-8 text-center">
              <p className="text-sm font-bold text-[#172033]">
                No matching demo trains found
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                Try swapping or clearing station filters (e.g. CSMT ↔ Nagpur, Mumbai ↔ New Delhi, Howrah → Mumbai, Bengaluru → New Delhi).
              </p>
              <button
                type="button"
                onClick={handleExploreAll}
                className="te-btn-primary mt-4 px-5"
              >
                Show All Trains
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredAndSortedDrops.map((drop) => (
                <TrainResultCard
                  key={drop.slug}
                  drop={drop}
                  sectionStats={sectionAvailabilityBySlug[drop.slug] || null}
                  preferredClass={travelClass}
                  onSelectTrain={onEnterDrop}
                />
              ))}
            </div>
          )}

          {/* Footer Simulation Disclaimer */}
          <div className="flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-[11px] text-[#64748B]">
            <Info className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
            <span>
              Demo railway inventory — not connected to IRCTC. Educational platform simulating high-demand booking concurrency.
            </span>
          </div>
        </section>

        {/* Right Insights Sidebar (collapses cleanly when no sidebar data is loaded) */}
        {showRightSidebar && (
          <TatkalSidebar
            drops={filteredAndSortedDrops.length ? filteredAndSortedDrops : drops}
            onSelectTrain={onEnterDrop}
          />
        )}
      </div>
    </div>
  );
}
