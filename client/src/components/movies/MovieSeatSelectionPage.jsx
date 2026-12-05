import { useState, useEffect, useCallback, useMemo } from "react";
import {
  ArrowLeft,
  Crown,
  Check,
  X,
  RefreshCw,
  ShieldCheck,
  Zap,
  Ticket,
  Sparkles,
  Calendar,
  Clock,
  MapPin,
  Info,
  AlertCircle,
  User
} from "lucide-react";
import * as movieApi from "../../services/movieApi";
import { formatReadableDate } from "../../utils/dropMetadata";
import MoviePoster from "./MoviePoster";

const MAX_SEATS_PER_BOOKING = 6;

function CinemaSeatButton({ seat, selected, onToggle }) {
  const isAvailable = seat.status === "AVAILABLE" || seat.heldByCurrentUser;
  const isBooked = !isAvailable;
  const isPremium = seat.category === "PREMIUM";

  // Visual states strictly following Seat Selection design palette:
  // Available = Soft Blue (#A9D4FF) | Premium = Gold (#F5B82E) | Selected = Violet (#6035E8 + ✓) | Booked = Grey (#C8CBD6)
  let seatClasses =
    "border-[#7BB8FF] bg-[#CFE6FF] text-[#171A3B] hover:-translate-y-0.5 hover:border-[#6035E8] hover:bg-[#A9D4FF] hover:shadow-md cursor-pointer";
  let backrestColor = "bg-[#8EC5FF]";

  if (isBooked) {
    seatClasses =
      "border-[#B7BAC7] bg-[#C8CBD6] text-[#6B7190] cursor-not-allowed opacity-85";
    backrestColor = "bg-[#B1B5C3]";
  } else if (selected) {
    seatClasses =
      "border-[#4B25C9] bg-[#6035E8] text-white shadow-[0_6px_14px_rgba(96,53,232,0.3)] -translate-y-0.5 cursor-pointer ring-2 ring-[#DDD6FE]";
    backrestColor = "bg-[#4B25C9]";
  } else if (isPremium) {
    seatClasses =
      "border-[#E3A018] bg-[#FFE8A3] text-[#784C00] hover:-translate-y-0.5 hover:border-[#C28107] hover:bg-[#F5B82E] hover:shadow-md cursor-pointer";
    backrestColor = "bg-[#F5B82E]";
  }

  return (
    <button
      type="button"
      disabled={isBooked}
      onClick={() => onToggle(seat)}
      aria-label={`Seat ${seat.seatCode}, ${seat.category}, ${
        selected ? "Selected" : isBooked ? "Booked" : "Available"
      }, ₹${seat.priceInr}`}
      aria-pressed={selected}
      title={`${seat.seatCode} • ${seat.category === "PREMIUM" ? "Premium" : "Standard"} • ₹${seat.priceInr}${
        isBooked ? " (Unavailable)" : ""
      }`}
      className={`group relative flex h-9 w-8 shrink-0 flex-col items-center justify-center rounded-t-lg rounded-b-md border transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#6035E8]/40 sm:h-9 sm:w-9 ${seatClasses}`}
    >
      {/* Subtle Top Cinema Seat Headrest Cushion */}
      <span
        aria-hidden="true"
        className={`absolute -top-1 left-1 right-1 h-1.5 rounded-t-md ${backrestColor}`}
      />

      {selected ? (
        <Check className="h-4 w-4 stroke-[3] text-white" aria-hidden="true" />
      ) : isPremium ? (
        <Crown
          className={`h-3.5 w-3.5 ${isBooked ? "text-[#6B7190]" : "text-[#B45309]"}`}
          aria-hidden="true"
        />
      ) : isBooked ? (
        <User className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
      ) : (
        <span className="text-[10px] font-bold leading-none">{seat.colNumber}</span>
      )}

      {/* Compact Armrest Accent Rail */}
      <span
        aria-hidden="true"
        className={`mt-0.5 h-0.5 w-4 rounded-full ${
          selected
            ? "bg-white/60"
            : isPremium && !isBooked
            ? "bg-[#C28107]/45"
            : isBooked
            ? "bg-[#6B7190]/35"
            : "bg-[#6035E8]/25"
        }`}
      />
    </button>
  );
}

export default function MovieSeatSelectionPage({
  movieSlug,
  showId,
  token,
  isAuthenticated,
  liveRefreshTick,
  onBackToMovieDetails,
  onRequireAuth,
  onProceedToCheckout
}) {
  const [data, setData] = useState(null);
  const [selectedSeatIds, setSelectedSeatIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [holding, setHolding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [limitNotice, setLimitNotice] = useState("");

  const loadSeatMap = useCallback(
    async ({ silent = false } = {}) => {
      if (!showId) return;
      if (!silent) setLoading(true);
      else setSyncing(true);

      try {
        const res = await movieApi.getShowSeats(showId, token || null);
        setData(res);
        // Deselect any seat that just became booked or held by another patron
        const availableSet = new Set(
          (res.seats || [])
            .filter((s) => s.status === "AVAILABLE" || s.heldByCurrentUser)
            .map((s) => s.id)
        );
        setSelectedSeatIds((prev) => prev.filter((id) => availableSet.has(id)));
        setError("");
      } catch (err) {
        setError(err.message || "Failed to load seat map.");
      } finally {
        setLoading(false);
        setSyncing(false);
      }
    },
    [showId, token]
  );

  useEffect(() => {
    setSelectedSeatIds([]);
    setLimitNotice("");
    loadSeatMap();
  }, [showId, loadSeatMap]);

  useEffect(() => {
    if (liveRefreshTick > 0) {
      loadSeatMap({ silent: true });
    }
  }, [liveRefreshTick, loadSeatMap]);

  const seatsByRow = useMemo(() => {
    const map = new Map();
    for (const s of data?.seats || []) {
      if (!map.has(s.rowLabel)) map.set(s.rowLabel, []);
      map.get(s.rowLabel).push(s);
    }
    return Array.from(map.entries()).map(([rowLabel, rowSeats]) => [
      rowLabel,
      [...rowSeats].sort((a, b) => a.colNumber - b.colNumber)
    ]);
  }, [data?.seats]);

  const selectedSeats = useMemo(() => {
    const idSet = new Set(selectedSeatIds);
    return (data?.seats || [])
      .filter((s) => idSet.has(s.id))
      .sort((a, b) => a.seatCode.localeCompare(b.seatCode));
  }, [data?.seats, selectedSeatIds]);

  const pricing = useMemo(() => {
    const ticketSubtotal = selectedSeats.reduce((sum, s) => sum + Number(s.priceInr || 0), 0);
    const feePerTicket = Number(data?.show?.convenienceFeePerTicketInr ?? 20);
    const convenienceFee = selectedSeats.length * feePerTicket;
    const totalPayable = ticketSubtotal + convenienceFee;

    const categoryBreakdown = Object.entries(
      selectedSeats.reduce((acc, s) => {
        const key = `${s.category}-${s.priceInr}`;
        if (!acc[key]) {
          acc[key] = {
            category: s.category === "PREMIUM" ? "Premium" : "Standard",
            priceInr: s.priceInr,
            count: 0
          };
        }
        acc[key].count += 1;
        return acc;
      }, {})
    ).map(([, val]) => val);

    return {
      ticketSubtotal,
      convenienceFee,
      totalPayable,
      categoryBreakdown
    };
  }, [selectedSeats, data?.show?.convenienceFeePerTicketInr]);

  const toggleSeat = (seat) => {
    setError("");
    setLimitNotice("");

    setSelectedSeatIds((prev) => {
      if (prev.includes(seat.id)) {
        return prev.filter((id) => id !== seat.id);
      }
      if (prev.length >= MAX_SEATS_PER_BOOKING) {
        setLimitNotice(`Maximum ${MAX_SEATS_PER_BOOKING} seats can be booked per transaction.`);
        return prev;
      }
      return [...prev, seat.id];
    });
  };

  const handleContinueToPay = async () => {
    if (selectedSeats.length === 0 || holding) return;
    if (!isAuthenticated || !token) {
      onRequireAuth?.();
      return;
    }

    setHolding(true);
    setError("");
    try {
      const holdResult = await movieApi.holdShowSeats(
        showId,
        selectedSeats.map((s) => s.id),
        token
      );
      onProceedToCheckout?.(holdResult);
    } catch (err) {
      setError(err.message || "Could not lock selected seats.");
      await loadSeatMap({ silent: true });
    } finally {
      setHolding(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-2xl border border-[#E5E7F2] bg-white" />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="h-80 animate-pulse rounded-2xl border border-[#E5E7F2] bg-white lg:col-span-3" />
          <div className="h-96 animate-pulse rounded-3xl border border-[#E5E7F2] bg-white lg:col-span-6" />
          <div className="h-80 animate-pulse rounded-2xl border border-[#E5E7F2] bg-white lg:col-span-3" />
        </div>
      </div>
    );
  }

  if (!data?.show || !data?.movie) {
    return (
      <div className="rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-bold text-[#E5484D]">{error || "Show not found."}</p>
        <button
          type="button"
          onClick={() => onBackToMovieDetails(movieSlug)}
          className="mt-4 inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#6035E8] px-5 text-xs font-bold text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Showtimes
        </button>
      </div>
    );
  }

  const { movie, cinema, show } = data;

  return (
    <div className="space-y-5 pb-24 lg:pb-6">
      {/* Top Movie Information Header */}
      <section className="rounded-2xl border border-[#E5E7F2] bg-white p-4 shadow-sm sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => onBackToMovieDetails(movie.slug)}
              aria-label="Back to showtimes"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] text-[#171A3B] transition hover:bg-[#F3F0FF] hover:text-[#6035E8]"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>

            <MoviePoster
              src={movie.posterUrl}
              title={movie.title}
              eager
              className="h-16 w-12 shrink-0 rounded-xl border border-[#E5E7F2] shadow-sm"
            />

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-base font-extrabold text-[#171A3B] sm:text-xl">
                  {movie.title}
                </h1>
                <span className="rounded-full bg-[#F3F0FF] px-2.5 py-0.5 text-[11px] font-bold text-[#6035E8]">
                  {show.language} • {show.format}
                </span>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6B7190]">
                <span className="inline-flex items-center gap-1 font-semibold text-[#171A3B]">
                  <MapPin className="h-3.5 w-3.5 text-[#6035E8]" aria-hidden="true" />
                  {cinema?.name}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-[#6035E8]" aria-hidden="true" />
                  {formatReadableDate(show.dateIso)}
                </span>
                <span className="inline-flex items-center gap-1 font-bold text-[#6035E8]">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  {show.showtime}
                </span>
                <span className="text-[11px]">{show.screenName}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-[#21A366]">
              {show.availableSeats} / {show.totalSeats} open
            </span>
            <button
              type="button"
              onClick={() => loadSeatMap({ silent: true })}
              disabled={syncing}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E5E7F2] bg-white px-3 text-xs font-semibold text-[#171A3B] hover:bg-[#F3F0FF]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-[#E5484D]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {limitNotice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-[#B45309]"
        >
          <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{limitNotice}</span>
        </div>
      )}

      {/* Balanced 3-Column Cinema Seat Selection Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* LEFT COLUMN — Compact Seat Legend & Helpful Features */}
        <aside className="space-y-4 lg:col-span-3">
          <div className="rounded-2xl border border-[#E5E7F2] bg-white p-4 shadow-sm">
            <h2 className="text-sm font-extrabold text-[#171A3B]">Seat Legend</h2>
            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-1">
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#4B25C9] bg-[#6035E8] text-white">
                  <Check className="h-3.5 w-3.5 stroke-[3]" />
                </span>
                <div>
                  <div className="text-xs font-bold text-[#171A3B]">Selected</div>
                  <div className="text-[11px] text-[#6B7190]">Your chosen seat</div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className="h-7 w-7 shrink-0 rounded-lg border border-[#7BB8FF] bg-[#CFE6FF]" />
                <div>
                  <div className="text-xs font-bold text-[#171A3B]">Available</div>
                  <div className="text-[11px] text-[#6B7190]">Book this seat</div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#B7BAC7] bg-[#C8CBD6] text-[#6B7190]">
                  <User className="h-3.5 w-3.5 opacity-60" />
                </span>
                <div>
                  <div className="text-xs font-bold text-[#171A3B]">Booked</div>
                  <div className="text-[11px] text-[#6B7190]">Not available</div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E3A018] bg-[#FFE8A3] text-[#B45309]">
                  <Crown className="h-3.5 w-3.5" />
                </span>
                <div>
                  <div className="text-xs font-bold text-[#171A3B]">Premium</div>
                  <div className="text-[11px] text-[#6B7190]">Recliner / Best view</div>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E5E7F2] bg-white p-4 shadow-sm">
            <div className="space-y-2.5 text-xs font-semibold text-[#171A3B]">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-[#6035E8]" aria-hidden="true" />
                <span>Smart Seat Selection</span>
              </div>
              <div className="flex items-center gap-2.5">
                <RefreshCw className="h-4 w-4 text-[#21A366]" aria-hidden="true" />
                <span>Real-time Availability</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Zap className="h-4 w-4 text-[#F5B82E]" aria-hidden="true" />
                <span>Atomic 120s Seat Lock</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Ticket className="h-4 w-4 text-[#6035E8]" aria-hidden="true" />
                <span>Digital QR E-Ticket</span>
              </div>
            </div>
          </div>
        </aside>

        {/* CENTER COLUMN — Interactive Auditorium Seat Map */}
        <section
          aria-label="Interactive Cinema Seat Map"
          className="rounded-3xl border border-[#E5E7F2] bg-white p-4 shadow-sm sm:p-6 lg:col-span-6"
        >
          {/* Curved Cinema Screen Header */}
          <div className="mx-auto mb-6 max-w-md text-center">
            <div className="relative mx-auto flex h-12 w-full items-center justify-center overflow-hidden rounded-t-[40px] border border-[#6035E8]/40 bg-gradient-to-b from-[#2A1D69] via-[#3A278F] to-[#4B25C9] text-white shadow-[0_12px_28px_rgba(96,53,232,0.22)]">
              <span className="font-mono text-xs font-extrabold uppercase tracking-[0.26em]">
                ▶ SCREEN THIS WAY
              </span>
            </div>
            <div className="mx-auto h-3 w-11/12 rounded-b-full bg-gradient-to-b from-[#6035E8]/15 to-transparent" />
          </div>

          {/* Internal horizontal scroll container on mobile phones so seats remain crisp and readable */}
          <div className="overflow-x-auto pb-2">
            <div className="mx-auto min-w-[500px] space-y-3">
              {seatsByRow.map(([rowLabel, rowSeats]) => {
                const isPremiumRow = rowLabel === "A";
                const rowPrice = rowSeats[0]?.priceInr || (isPremiumRow ? 350 : 220);

                // Visual theatre walkway split: Row A has 10 centered seats; B-H have 12 seats split 3 | 6 | 3
                const renderRowBlock = () => {
                  if (isPremiumRow) {
                    return (
                      <div className="flex flex-1 items-center justify-center gap-1.5 sm:gap-2">
                        {rowSeats.map((seat) => (
                          <CinemaSeatButton
                            key={seat.id}
                            seat={seat}
                            selected={selectedSeatIds.includes(seat.id)}
                            onToggle={toggleSeat}
                          />
                        ))}
                      </div>
                    );
                  }

                  const leftWing = rowSeats.slice(0, 3);
                  const centerBlock = rowSeats.slice(3, 9);
                  const rightWing = rowSeats.slice(9);

                  return (
                    <div className="flex flex-1 items-center justify-center gap-3 sm:gap-4">
                      <div className="flex items-center gap-1.5">
                        {leftWing.map((seat) => (
                          <CinemaSeatButton
                            key={seat.id}
                            seat={seat}
                            selected={selectedSeatIds.includes(seat.id)}
                            onToggle={toggleSeat}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {centerBlock.map((seat) => (
                          <CinemaSeatButton
                            key={seat.id}
                            seat={seat}
                            selected={selectedSeatIds.includes(seat.id)}
                            onToggle={toggleSeat}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {rightWing.map((seat) => (
                          <CinemaSeatButton
                            key={seat.id}
                            seat={seat}
                            selected={selectedSeatIds.includes(seat.id)}
                            onToggle={toggleSeat}
                          />
                        ))}
                      </div>
                    </div>
                  );
                };

                return (
                  <div key={rowLabel} className="space-y-1.5">
                    {rowLabel === "A" && (
                      <div className="mb-1 text-center text-[10px] font-bold uppercase tracking-wider text-[#B45309]">
                        Premium Crown • ₹{rowPrice}
                      </div>
                    )}
                    {rowLabel === "B" && (
                      <div className="my-2 border-t border-dashed border-[#E5E7F2] pt-2 text-center text-[10px] font-bold uppercase tracking-wider text-[#6B7190]">
                        Executive Standard • ₹{rowPrice}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <span className="w-5 shrink-0 text-center text-xs font-extrabold text-[#6B7190]">
                        {rowLabel}
                      </span>

                      {renderRowBlock()}

                      <span className="w-5 shrink-0 text-center text-xs font-extrabold text-[#6B7190]">
                        {rowLabel}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <p className="mt-4 text-center text-[11px] text-[#6B7190]">
            Click an available seat to select or deselect • Up to {MAX_SEATS_PER_BOOKING} seats per booking
          </p>
        </section>

        {/* RIGHT COLUMN — Sticky Booking Summary */}
        <aside className="space-y-4 lg:sticky lg:top-20 lg:col-span-3">
          <div className="rounded-2xl border border-[#E5E7F2] bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-sm font-extrabold text-[#171A3B]">Your Selection</h2>

            {/* Selected Seat Chips */}
            <div className="mt-3 min-h-[42px]">
              {selectedSeats.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#E5E7F2] bg-[#F8F9FF] px-3 py-2.5 text-center text-xs text-[#6B7190]">
                  Tap available seats on the seat map
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {selectedSeats.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleSeat(s)}
                      aria-label={`Remove seat ${s.seatCode}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#DDD6FE] bg-[#F3F0FF] px-2.5 py-1 text-xs font-extrabold text-[#6035E8] hover:bg-[#6035E8] hover:text-white"
                    >
                      <span>{s.seatCode}</span>
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Ticket Category Summary */}
            <div className="mt-4 border-t border-[#F3F0FF] pt-3">
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#6B7190]">
                Ticket Type
              </div>
              {pricing.categoryBreakdown.length === 0 ? (
                <div className="mt-1 text-xs text-[#6B7190]">No seats selected</div>
              ) : (
                <div className="mt-1.5 space-y-1">
                  {pricing.categoryBreakdown.map((item) => (
                    <div
                      key={`${item.category}-${item.priceInr}`}
                      className="flex items-center justify-between rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] px-3 py-2 text-xs font-bold text-[#171A3B]"
                    >
                      <span>
                        {item.count} × {item.category}
                      </span>
                      <span className="font-mono text-[#6035E8]">₹{item.priceInr}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Price Details */}
            <div className="mt-4 space-y-2 border-t border-[#F3F0FF] pt-3 text-xs">
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#6B7190]">
                Price Details
              </div>
              <div className="flex items-center justify-between text-[#6B7190]">
                <span>Tickets ({selectedSeats.length})</span>
                <span className="font-mono font-semibold text-[#171A3B]">
                  ₹{pricing.ticketSubtotal}
                </span>
              </div>
              <div className="flex items-center justify-between text-[#6B7190]">
                <span>Convenience Fee</span>
                <span className="font-mono font-semibold text-[#171A3B]">
                  ₹{pricing.convenienceFee}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-[#E5E7F2] pt-2 text-sm font-extrabold text-[#171A3B]">
                <span>Total Payable</span>
                <span className="font-mono text-base text-[#6035E8]">₹{pricing.totalPayable}</span>
              </div>
            </div>

            {/* Compact Promo Note */}
            <div className="mt-4 rounded-xl border border-[#DDD6FE] bg-[#F3F0FF] p-3 text-[11px]">
              <div className="flex items-center gap-1.5 font-extrabold text-[#6035E8]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Best Seats, Bigger Experience!</span>
              </div>
              <p className="mt-1 leading-relaxed text-[#4B25C9]">
                Premium seats offer extra comfort and a clear center view. Selected seats lock atomically for 120s at checkout.
              </p>
            </div>

            <button
              type="button"
              disabled={selectedSeats.length === 0 || holding}
              onClick={handleContinueToPay}
              className="mt-4 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#6035E8] px-4 text-xs font-bold text-white shadow-[0_8px_18px_rgba(96,53,232,0.24)] transition hover:bg-[#4B25C9] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>
                {holding
                  ? "Locking Seats Atomically..."
                  : isAuthenticated
                  ? "Continue to Pay →"
                  : "Sign In & Continue →"}
              </span>
            </button>
          </div>
        </aside>
      </div>

      {/* Mobile Sticky Bottom Checkout Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E5E7F2] bg-white/95 p-3 shadow-[0_-8px_24px_rgba(23,26,59,0.08)] backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold text-[#6B7190]">
              {selectedSeats.length > 0
                ? `${selectedSeats.length} seat(s): ${selectedSeats.map((s) => s.seatCode).join(", ")}`
                : "Select seats above"}
            </div>
            <div className="font-mono text-base font-extrabold text-[#171A3B]">
              ₹{pricing.totalPayable}
            </div>
          </div>

          <button
            type="button"
            disabled={selectedSeats.length === 0 || holding}
            onClick={handleContinueToPay}
            className="min-h-[44px] rounded-xl bg-[#6035E8] px-5 text-xs font-bold text-white shadow-sm transition hover:bg-[#4B25C9] disabled:opacity-45"
          >
            {holding ? "Locking..." : "Continue to Pay →"}
          </button>
        </div>
      </div>
    </div>
  );
}
