import { useState, useEffect, useCallback, useMemo } from "react";
import {
  Clapperboard,
  MapPin,
  Calendar,
  Clock,
  Eye,
  Printer,
  XCircle,
  AlertTriangle,
  RefreshCw,
  Download
} from "lucide-react";
import * as movieApi from "../../services/movieApi";
import { formatReadableDate } from "../../utils/dropMetadata";
import MovieBookingPass from "./MovieBookingPass";
import MoviePoster from "./MoviePoster";

const MOVIE_FILTERS = [
  { id: "ALL", label: "All" },
  { id: "UPCOMING", label: "Upcoming" },
  { id: "COMPLETED", label: "Completed" },
  { id: "CANCELLED", label: "Cancelled" }
];

export default function MovieBookingsTab({
  token,
  isAuthenticated,
  refreshTick,
  onRequireAuth,
  onBookingChanged
}) {
  const [bookings, setBookings] = useState([]);
  const [filterTab, setFilterTab] = useState("ALL");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [activeTicket, setActiveTicket] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const loadMovieBookings = useCallback(async () => {
    if (!isAuthenticated || !token) {
      setBookings([]);
      return;
    }
    setLoading(true);
    try {
      const res = await movieApi.getMyMovieBookings(token);
      setBookings(res.bookings || []);
      setError("");
    } catch (err) {
      setError(err.message || "Failed to load movie bookings.");
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, token]);

  useEffect(() => {
    setNotice("");
    setError("");
  }, [isAuthenticated, token]);

  useEffect(() => {
    loadMovieBookings();
  }, [loadMovieBookings, refreshTick]);

  const filteredBookings = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    if (filterTab === "ALL") return bookings;
    if (filterTab === "CANCELLED") {
      return bookings.filter((b) => b.bookingStatus === "CANCELLED");
    }
    if (filterTab === "COMPLETED") {
      return bookings.filter(
        (b) => b.bookingStatus === "CONFIRMED" && String(b.dateIso || "") < todayIso
      );
    }
    // UPCOMING
    return bookings.filter(
      (b) => b.bookingStatus === "CONFIRMED" && String(b.dateIso || todayIso) >= todayIso
    );
  }, [bookings, filterTab]);

  const handleConfirmCancel = async () => {
    if (!cancelTarget || !token || cancelling) return;
    setCancelling(true);
    setError("");
    setNotice("");
    try {
      const res = await movieApi.cancelMovieBooking(cancelTarget.id, token);
      const released = res.releasedSeatCodes?.length
        ? ` Released seat(s): ${res.releasedSeatCodes.join(", ")}.`
        : "";
      setNotice(`Cancelled movie booking ${res.booking.bookingReference}.${released}`);
      setCancelTarget(null);
      await loadMovieBookings();
      onBookingChanged?.();
    } catch (err) {
      setError(err.message || "Failed to cancel movie booking.");
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Digital Ticket Modal */}
      {activeTicket && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#171A3B]/55 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Movie E-Ticket Details"
        >
          <div className="w-full max-w-3xl">
            <MovieBookingPass
              booking={activeTicket}
              showSuccessBanner={false}
              onClose={() => setActiveTicket(null)}
            />
          </div>
        </div>
      )}

      {/* Cancel Movie Booking Dialog */}
      {cancelTarget && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#171A3B]/55 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-movie-dialog-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5E7F2] bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#F5B82E]" />
              <div>
                <h3 id="cancel-movie-dialog-title" className="text-base font-extrabold text-[#171A3B]">
                  Cancel {cancelTarget.bookingReference}?
                </h3>
                <p className="mt-1 text-xs text-[#6B7190]">
                  Cancelling {cancelTarget.movieTitle} ({cancelTarget.seatCodes?.join(", ")}) releases
                  those seats immediately back to {cancelTarget.cinemaName}.
                </p>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setCancelTarget(null)}
                className="min-h-[42px] rounded-xl border border-[#E5E7F2] bg-white px-4 text-xs font-bold text-[#171A3B] hover:bg-[#F3F0FF]"
              >
                Keep Ticket
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={handleConfirmCancel}
                className="min-h-[42px] rounded-xl bg-[#E5484D] px-4 text-xs font-bold text-white hover:bg-red-600 disabled:opacity-50"
              >
                {cancelling ? "Cancelling..." : "Confirm Cancellation"}
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="no-print rounded-2xl border border-[#E5E7F2] bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F3F0FF] pb-3.5">
          <div className="flex items-center gap-2">
            <Clapperboard className="h-4 w-4 text-[#6035E8]" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-[#171A3B]">
              Movie Bookings ({filteredBookings.length})
            </h2>
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-2">
            <div className="flex max-w-full flex-wrap rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] p-0.5 text-xs">
              {MOVIE_FILTERS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`min-h-[36px] rounded-lg px-2.5 font-bold transition sm:px-3 ${
                    filterTab === tab.id
                      ? "bg-[#6035E8] text-white shadow-sm"
                      : "text-[#6B7190] hover:text-[#171A3B]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {isAuthenticated && (
              <button
                type="button"
                onClick={loadMovieBookings}
                disabled={loading}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E5E7F2] bg-white px-3 text-xs font-bold text-[#171A3B] hover:bg-[#F3F0FF]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            )}
          </div>
        </div>

        {notice && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-[#21A366]">
            {notice}
          </div>
        )}
        {error && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-[#E5484D]">
            {error}
          </div>
        )}

        {!isAuthenticated ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#E5E7F2] bg-[#F8F9FF] p-6 text-center">
            <p className="text-xs font-semibold text-[#6B7190]">
              Sign in to view your movie tickets, QR passes, and booking history.
            </p>
            <button
              type="button"
              onClick={onRequireAuth}
              className="mt-3 min-h-[42px] rounded-xl bg-[#6035E8] px-5 text-xs font-bold text-white"
            >
              Sign In
            </button>
          </div>
        ) : loading ? (
          <div className="mt-4 space-y-3">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-28 animate-pulse rounded-xl border border-[#E5E7F2] bg-[#F8F9FF]"
              />
            ))}
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#E5E7F2] bg-[#F8F9FF] p-6 text-center text-xs text-[#6B7190]">
            No movie bookings match this filter yet.
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {filteredBookings.map((b) => {
              const isConfirmed = b.bookingStatus === "CONFIRMED";
              return (
                <article
                  key={b.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E5E7F2] bg-[#F8F9FF] p-4 sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-3.5">
                    <MoviePoster
                      src={b.posterUrl}
                      title={b.movieTitle}
                      className="aspect-[2/3] w-16 shrink-0 rounded-xl border border-[#E5E7F2] shadow-sm"
                    />
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-extrabold text-[#6035E8]">
                          {b.bookingReference}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            isConfirmed
                              ? "bg-emerald-50 text-[#21A366]"
                              : "bg-[#E5E7F2] text-[#6B7190]"
                          }`}
                        >
                          {isConfirmed ? "Confirmed" : "Cancelled"}
                        </span>
                        <span className="text-[11px] font-semibold text-[#6B7190]">
                          {b.language} • {b.format}
                        </span>
                      </div>

                      <h3 className="text-sm font-extrabold text-[#171A3B]">{b.movieTitle}</h3>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6B7190]">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-[#6035E8]" />
                          {b.cinemaName}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3 text-[#6035E8]" />
                          {formatReadableDate(b.dateIso)}
                        </span>
                        <span className="inline-flex items-center gap-1 font-bold text-[#171A3B]">
                          <Clock className="h-3 w-3 text-[#6035E8]" />
                          {b.showtime}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] text-[#6B7190]">
                        <span>
                          Seats:{" "}
                          <strong className="font-mono text-[#171A3B]">
                            {(b.seatCodes || []).join(", ")}
                          </strong>
                        </span>
                        <span>
                          Paid:{" "}
                          <strong className="font-mono text-[#21A366]">₹{b.totalAmountInr}</strong>
                        </span>
                        <span>Payment: {b.paymentStatus}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 sm:flex-col sm:items-end">
                    <button
                      type="button"
                      onClick={() => setActiveTicket(b)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#6035E8] px-3.5 text-xs font-bold text-white shadow-sm hover:bg-[#4B25C9]"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>View Ticket</span>
                    </button>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTicket(b)}
                        title="Open ticket to print or download PNG"
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#E5E7F2] bg-white px-3 text-xs font-semibold text-[#171A3B] hover:bg-[#F3F0FF]"
                      >
                        <Download className="h-3.5 w-3.5 text-[#6035E8]" />
                        <Printer className="h-3.5 w-3.5 text-[#6035E8]" />
                      </button>

                      {isConfirmed && (
                        <button
                          type="button"
                          onClick={() => setCancelTarget(b)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-[#E5484D] hover:bg-red-100"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Cancel Booking</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
