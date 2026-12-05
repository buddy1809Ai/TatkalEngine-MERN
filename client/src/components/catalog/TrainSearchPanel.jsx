import {
  ArrowLeftRight,
  Calendar,
  Users,
  Train,
  Search,
  Minus,
  Plus,
  ShieldCheck,
  Zap,
  CreditCard,
  Clock
} from "lucide-react";
import { getTodayIsoDate } from "../../utils/dropMetadata";
import { extractStationCode } from "../../data/indianRailwayStations";
import StationAutocomplete from "./StationAutocomplete";

const CLASS_OPTIONS = [
  { value: "ALL", label: "All Classes" },
  { value: "3A", label: "3A — AC 3 Tier" },
  { value: "2A", label: "2A — AC 2 Tier" },
  { value: "SL", label: "SL — Sleeper" },
  { value: "1A", label: "1A — AC First Class" }
];

const BENEFITS = [
  { label: "FIFO Virtual Queue", icon: Users, tint: "text-[#7C3AED] bg-[#F5F3FF]" },
  { label: "Atomic Seat Holds", icon: ShieldCheck, tint: "text-[#2563EB] bg-[#EFF6FF]" },
  { label: "Simulated Checkout", icon: CreditCard, tint: "text-[#7C3AED] bg-[#F5F3FF]" },
  { label: "Tatkal Booking Drops", icon: Zap, tint: "text-[#2563EB] bg-[#EFF6FF]" }
];

export default function TrainSearchPanel({
  fromStation,
  toStation,
  onFromChange,
  onToChange,
  onSwapStations,
  journeyDate,
  onJourneyDateChange,
  passengerCount,
  onPassengerCountChange,
  travelClass,
  onTravelClassChange,
  searchError,
  loading,
  onSubmitSearch,
  onExploreAll
}) {
  const minDate = getTodayIsoDate();
  const fromCode = extractStationCode(fromStation);
  const toCode = extractStationCode(toStation);

  return (
    <section className="space-y-4">
      {/* Elevated Hero Banner with White Left Scrim + Crisp Locomotive Image */}
      <div className="relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
        <div className="pointer-events-none absolute inset-0">
          <img
            src="/images/hero-train.jpg"
            alt=""
            className="h-full w-full object-cover object-right opacity-85 sm:opacity-100"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-white/95 via-white/90 to-white/65 sm:bg-gradient-to-r sm:from-white sm:via-white/85 sm:to-transparent" />
        </div>

        <div className="relative z-10 max-w-2xl px-5 py-7 sm:px-8 sm:py-10">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#DBEAFE] bg-[#EFF6FF] px-3 py-1 text-[11px] font-semibold text-[#2563EB]">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Educational High-Demand Railway Reservation Simulator</span>
          </div>

          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#172033] sm:text-4xl">
            Your Journey. Your Seat.{" "}
            <span className="text-[#7C3AED]">Your Moment.</span>
          </h1>

          <p className="mt-2.5 max-w-xl text-xs leading-relaxed text-[#64748B] sm:text-sm">
            A modern railway ticket booking platform with Tatkal drops, FIFO waiting rooms,
            atomic seat holds and digital booking passes.
          </p>
        </div>
      </div>

      {/* Elevated Train Search Card */}
      <form
        onSubmit={onSubmitSearch}
        noValidate
        aria-label="Search Trains"
        className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.06)] sm:p-5"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-6 lg:grid-cols-[minmax(0,1.6fr)_44px_minmax(0,1.6fr)_minmax(148px,1.05fr)_116px_minmax(158px,1.15fr)] lg:items-end">
          {/* From Station */}
          <div className="md:col-span-2 lg:col-span-1">
            <StationAutocomplete
              id="search-from"
              label="From Station"
              value={fromStation}
              onChange={onFromChange}
              excludeCode={toCode}
              placeholder="Origin (e.g. CSMT, Nagpur)"
            />
          </div>

          {/* Swap Button */}
          <div className="flex justify-center md:col-span-2 md:self-end lg:col-span-1">
            <button
              type="button"
              onClick={onSwapStations}
              aria-label="Swap From and To stations"
              className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#2563EB] transition hover:border-[#BFDBFE] hover:bg-[#EFF6FF]"
            >
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* To Station */}
          <div className="md:col-span-2 lg:col-span-1">
            <StationAutocomplete
              id="search-to"
              label="To Station"
              value={toStation}
              onChange={onToChange}
              excludeCode={fromCode}
              placeholder="Destination (e.g. Delhi, NGP)"
            />
          </div>

          {/* Journey Date */}
          <div className="md:col-span-2 lg:col-span-1">
            <label htmlFor="search-date" className="mb-1 block text-[11px] font-semibold text-[#64748B]">
              Journey Date
            </label>
            <div className="relative">
              <Calendar
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                aria-hidden="true"
              />
              <input
                id="search-date"
                type="date"
                min={minDate}
                value={journeyDate}
                onChange={(e) => onJourneyDateChange(e.target.value)}
                className="te-input pl-9 text-xs font-medium"
              />
            </div>
          </div>

          {/* Passengers */}
          <div className="md:col-span-2 lg:col-span-1">
            <span className="mb-1 block text-[11px] font-semibold text-[#64748B]">
              Passengers
            </span>
            <div className="flex h-[44px] items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-1.5">
              <button
                type="button"
                aria-label="Decrease passengers"
                disabled={passengerCount <= 1}
                onClick={() => onPassengerCountChange(Math.max(1, passengerCount - 1))}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] disabled:opacity-40"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono text-xs font-bold text-[#172033]">
                {passengerCount}
              </span>
              <button
                type="button"
                aria-label="Increase passengers"
                disabled={passengerCount >= 6}
                onClick={() => onPassengerCountChange(Math.min(6, passengerCount + 1))}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Travel Class */}
          <div className="md:col-span-2 lg:col-span-1">
            <label htmlFor="search-class" className="mb-1 block text-[11px] font-semibold text-[#64748B]">
              Travel Class
            </label>
            <div className="flex h-[44px] items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 transition focus-within:border-[#2563EB]">
              <Train
                className="h-4 w-4 shrink-0 text-[#64748B]"
                aria-hidden="true"
              />
              <select
                id="search-class"
                value={travelClass}
                onChange={(e) => onTravelClassChange(e.target.value)}
                className="w-full cursor-pointer bg-transparent py-1 text-xs font-medium text-[#172033] focus:outline-none"
              >
                {CLASS_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Action Row & Validation */}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {searchError ? (
            <p role="alert" className="text-xs font-medium text-[#DC2626]">
              {searchError}
            </p>
          ) : (
            <p className="text-[11px] text-[#64748B]">
              Illustrative demo train corridors & stations (simulated schedules — not connected to live IRCTC).
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {(fromStation || toStation || travelClass !== "ALL") && (
              <button
                type="button"
                onClick={onExploreAll}
                className="te-btn-secondary px-3.5"
              >
                Show All Trains
              </button>
            )}
            <button
              type="submit"
              disabled={loading}
              className="te-btn-primary px-5 text-sm shadow-sm"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>{loading ? "Searching..." : "Search Trains"}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Benefits Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {BENEFITS.map((b) => {
          const Icon = b.icon;
          return (
            <div
              key={b.label}
              className="flex items-center gap-2.5 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${b.tint}`}>
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-xs font-semibold text-[#172033]">{b.label}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
