import { useState, useEffect, useCallback, useMemo } from "react";
import { Search, Ticket, Printer, XCircle, AlertTriangle, RefreshCw, Sparkles, Train, Clapperboard } from "lucide-react";
import * as bookingApi from "../../services/bookingApi";
import BookingPass from "./BookingPass";
import MovieBookingsTab from "../movies/MovieBookingsTab";

const STATE_STYLES = {
  CNF: "border-emerald-200 bg-emerald-50 text-[#15803D]",
  RAC: "border-amber-200 bg-amber-50 text-[#D97706]",
  WL: "border-red-200 bg-red-50 text-[#DC2626]",
  CANCELLED: "border-[#E2E8F0] bg-[#F1F5F9] text-[#64748B]"
};

const HISTORY_TABS = [
  { id: "ALL", label: "All" },
  { id: "UPCOMING", label: "Active / Upcoming" },
  { id: "PAST", label: "Past" },
  { id: "CANCELLED", label: "Cancelled" }
];

export default function MyBookingsPanel({
  token,
  isAuthenticated,
  refreshTick,
  journeyDate = "",
  bookingCategory = "trains",
  onBookingCategoryChange,
  onRequireAuth,
  onBookingChanged
}) {
  const [localCategory, setLocalCategory] = useState(bookingCategory);
  useEffect(() => {
    setLocalCategory(bookingCategory);
  }, [bookingCategory]);
  const activeCategory = onBookingCategoryChange ? bookingCategory : localCategory;
  const setCategoryTab = (cat) => {
    setLocalCategory(cat);
    onBookingCategoryChange?.(cat);
  };

  const [bookings, setBookings] = useState([]);
  const [historyFilter, setHistoryFilter] = useState("ALL");
  const [loading, setLoading] = useState(false);
  const [actionNotice, setActionNotice] = useState("");
  const [actionError, setActionError] = useState("");

  const [pnrQuery, setPnrQuery] = useState("");
  const [pnrLookup, setPnrLookup] = useState(null);
  const [pnrError, setPnrError] = useState("");

  const [activePassBooking, setActivePassBooking] = useState(null);
  const [confirmCancelTarget, setConfirmCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const loadBookings = useCallback(async () => {
    if (!isAuthenticated || !token) {
      setBookings([]);
      return;
    }
    setLoading(true);
    try {
      const res = await bookingApi.getMyBookings(token);
      setBookings(res.bookings || []);
      setActionError("");
    } catch (err) {
      setActionError(err.message || "Failed to load your bookings.");
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, token]);

  useEffect(() => {
    setActionNotice("");
    setActionError("");
  }, [isAuthenticated, token]);

  useEffect(() => {
    loadBookings();
  }, [loadBookings, refreshTick]);

  const filteredBookings = useMemo(() => {
    if (historyFilter === "ALL") return bookings;
    if (historyFilter === "CANCELLED") {
      return bookings.filter((b) => b.ticketState === "CANCELLED");
    }
    if (historyFilter === "PAST") {
      // Treat bookings older than 24h (when not cancelled) or completed historical drops cleanly
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      return bookings.filter(
        (b) => b.ticketState !== "CANCELLED" && new Date(b.createdAt).getTime() < cutoff
      );
    }
    // UPCOMING / Active
    return bookings.filter((b) => b.ticketState !== "CANCELLED");
  }, [bookings, historyFilter]);

  const handleConfirmCancel = async () => {
    if (!confirmCancelTarget || !token || cancelling) return;
    setCancelling(true);
    setActionError("");
    setActionNotice("");

    try {
      const res = await bookingApi.cancelBooking(confirmCancelTarget.id, token);
      const released = res.releasedUnitCodes?.length
        ? ` Released ${res.releasedUnitCodes.join(", ")}.`
        : "";
      const promo =
        res.promotedCount > 0
          ? ` Auto-promoted ${res.promotedCount} waiting-list ticket(s).`
          : "";
      setActionNotice(`Cancelled PNR ${res.booking.pnr}.${released}${promo}`);
      setPnrLookup((prev) =>
        prev?.booking?.pnr === res.booking.pnr ? { ...prev, booking: res.booking } : prev
      );
      setConfirmCancelTarget(null);
      await loadBookings();
      onBookingChanged?.();
    } catch (err) {
      setActionError(err.message || "Cancellation failed.");
    } finally {
      setCancelling(false);
    }
  };

  const handlePnrSearch = async (e) => {
    e.preventDefault();
    const clean = pnrQuery.trim();
    if (!clean) return;
    setPnrError("");
    try {
      const res = await bookingApi.getBookingByPnr(clean, token || null);
      setPnrLookup(res);
    } catch (err) {
      setPnrLookup(null);
      setPnrError(err.message || "PNR lookup failed.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Pass Print/View Modal */}
      {activePassBooking && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Digital Demo Booking Pass"
        >
          <div className="w-full max-w-2xl">
            <BookingPass
              booking={activePassBooking}
              pnr={activePassBooking.pnr}
              journeyDate={journeyDate}
              showSuccessBanner={false}
              onClose={() => setActivePassBooking(null)}
            />
          </div>
        </div>
      )}

      {/* Cancellation Confirmation Dialog */}
      {confirmCancelTarget && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-dialog-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]" aria-hidden="true" />
              <div>
                <h2 id="cancel-dialog-title" className="text-base font-extrabold text-[#172033]">
                  Cancel Booking {confirmCancelTarget.pnr}?
                </h2>
                <p className="mt-1 text-xs text-[#64748B]">
                  Cancelling releases any assigned berths or seats back to open inventory (and
                  auto-promotes waitlisted bookings in FIFO order).
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setConfirmCancelTarget(null)}
                className="te-btn-secondary"
              >
                Keep Booking
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={handleConfirmCancel}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#DC2626] px-4 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {cancelling ? "Cancelling..." : "Confirm Cancellation"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Train vs Movie Bookings Module Switcher */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
        <div>
          <h1 className="text-base font-extrabold text-[#172033] sm:text-lg">My Bookings</h1>
          <p className="text-xs text-[#64748B]">
            Switch cleanly between Railway Tatkal reservations and Multiplex Cinema e-tickets
          </p>
        </div>

        <div className="flex gap-2" role="tablist" aria-label="Booking Module Switcher">
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === "trains"}
            onClick={() => setCategoryTab("trains")}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-bold transition ${
              activeCategory === "trains"
                ? "bg-[#2563EB] text-white shadow-sm"
                : "border border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] hover:text-[#172033]"
            }`}
          >
            <Train className="h-4 w-4" aria-hidden="true" />
            <span>Train Bookings</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === "movies"}
            onClick={() => setCategoryTab("movies")}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-bold transition ${
              activeCategory === "movies"
                ? "bg-[#6035E8] text-white shadow-sm"
                : "border border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] hover:text-[#171A3B]"
            }`}
          >
            <Clapperboard className="h-4 w-4" aria-hidden="true" />
            <span>Movie Bookings</span>
          </button>
        </div>
      </div>

      {activeCategory === "movies" ? (
        <MovieBookingsTab
          token={token}
          isAuthenticated={isAuthenticated}
          refreshTick={refreshTick}
          onRequireAuth={onRequireAuth}
          onBookingChanged={onBookingChanged}
        />
      ) : (
        <>
      {/* Quick PNR Lookup Header */}
      <section className="no-print te-card p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-[#172033] sm:text-xl">
              Train Bookings & PNR Status
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Manage active tickets, print QR passes, or check normalized PNR records
            </p>
          </div>

          <form onSubmit={handlePnrSearch} className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={pnrQuery}
                onChange={(e) => setPnrQuery(e.target.value)}
                placeholder="Check PNR (e.g. TE-...)"
                aria-label="Lookup PNR"
                className="te-input w-48 pl-9 font-mono uppercase"
              />
            </div>
            <button type="submit" className="te-btn-primary px-4">
              Check PNR
            </button>
          </form>
        </div>

        {pnrError && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]">
            {pnrError}
          </div>
        )}

        {pnrLookup?.booking && (
          <div className="mt-4 rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-extrabold text-[#172033]">
                  {pnrLookup.booking.pnr}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                    STATE_STYLES[pnrLookup.booking.ticketState] || ""
                  }`}
                >
                  {pnrLookup.booking.ticketState}
                  {pnrLookup.booking.waitlistPosition
                    ? ` #${pnrLookup.booking.waitlistPosition}`
                    : ""}
                </span>
              </div>
              <span className="text-[11px] font-bold text-[#2563EB]">
                {pnrLookup.isOwner ? "Verified Owner Record" : "Public Redacted PNR Summary"}
              </span>
            </div>
            <div className="mt-2 text-[#172033]">
              {pnrLookup.booking.drop?.title} • Section {pnrLookup.booking.sectionCode || "—"} •
              Units:{" "}
              {pnrLookup.booking.unitCodes?.length
                ? pnrLookup.booking.unitCodes.join(", ")
                : "Waitlisted"}{" "}
              • Payment: {pnrLookup.booking.paymentStatus}
            </div>
          </div>
        )}
      </section>

      {/* Booking History */}
      <section className="no-print te-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF2F7] pb-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-[#172033]">
              Booking History ({filteredBookings.length})
            </h2>
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-2">
            <div className="flex max-w-full flex-wrap rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-xs">
              {HISTORY_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHistoryFilter(tab.id)}
                  className={`min-h-[36px] rounded-lg px-2.5 font-semibold transition ${
                    historyFilter === tab.id
                      ? "bg-white text-[#2563EB] shadow-sm"
                      : "text-[#64748B] hover:text-[#172033]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {isAuthenticated && (
              <button
                type="button"
                onClick={loadBookings}
                disabled={loading}
                className="te-btn-secondary min-h-[40px] px-3"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            )}
          </div>
        </div>

        {actionNotice && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#15803D]">
            {actionNotice}
          </div>
        )}
        {actionError && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]">
            {actionError}
          </div>
        )}

        {!isAuthenticated ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center">
            <p className="text-xs font-medium text-[#64748B]">
              Sign in to view your private bookings, print QR passes, or manage cancellations.
            </p>
            <button type="button" onClick={onRequireAuth} className="te-btn-primary mt-3 px-5">
              Sign In
            </button>
          </div>
        ) : loading ? (
          <div className="mt-4 space-y-3">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-28 animate-pulse rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]"
              />
            ))}
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-[#64748B]">
            No bookings match this filter.
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {filteredBookings.map((b) => {
              const canCancel =
                b.ticketState === "CNF" || b.ticketState === "RAC" || b.ticketState === "WL";
              const isConfirmed = b.ticketState === "CNF" || b.ticketState === "RAC";

              return (
                <article
                  key={b.id}
                  className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs transition hover:border-[#CBD5E1]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-extrabold text-[#172033]">
                          {b.pnr}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                            STATE_STYLES[b.ticketState] || ""
                          }`}
                        >
                          {b.ticketState}
                          {b.ticketState === "WL" && b.waitlistPosition ? ` #${b.waitlistPosition}` : ""}
                        </span>
                        {b.promoSource === "WAITLIST_AUTO" && b.ticketState === "CNF" && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#DDD6FE] bg-[#F5F3FF] px-2 py-0.5 text-[10px] font-bold text-[#7C3AED]">
                            <Sparkles className="h-3 w-3" aria-hidden="true" />
                            <span>Promoted from Waitlist</span>
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-[#172033]">
                        {b.drop?.title || b.dropSlug}
                      </h3>
                      <p className="text-[11px] text-[#64748B]">
                        {b.drop?.routeOrVenue} • Section {b.sectionCode || "—"} • Booked{" "}
                        {b.createdAt ? new Date(b.createdAt).toLocaleString() : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {isConfirmed && (
                        <button
                          type="button"
                          onClick={() => setActivePassBooking(b)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] px-3 text-xs font-bold text-[#2563EB] hover:bg-blue-100"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>View / Print Pass</span>
                        </button>
                      )}

                      {canCancel && (
                        <button
                          type="button"
                          onClick={() => setConfirmCancelTarget(b)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-[#DC2626] hover:bg-red-100"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Cancel</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-[#E2E8F0] pt-2.5 text-[11px] text-[#64748B]">
                    <span>
                      Units:{" "}
                      <strong className="font-mono text-[#172033]">
                        {b.unitCodes?.length ? b.unitCodes.join(", ") : `WL (${b.seatCount} seat)`}
                      </strong>
                    </span>
                    <span>
                      Amount:{" "}
                      <strong className="font-mono text-[#15803D]">
                        {b.totalAmountInr === 0 ? "Free" : `₹${b.totalAmountInr}`}
                      </strong>
                    </span>
                    <span>
                      Payment: {b.paymentStatus}
                      {b.paymentMethod ? ` (${b.paymentMethod} Demo)` : ""}
                    </span>
                  </div>

                  {b.passengers?.length > 0 && (
                    <div className="mt-1.5 text-[11px] text-[#64748B]">
                      {b.passengers
                        .map((p) => `${p.name} (${p.age}y${p.preference ? `, ${p.preference}` : ""})`)
                        .join(" • ")}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
}
