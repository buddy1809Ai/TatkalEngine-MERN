import { useState, useEffect, useCallback, useRef } from "react";
import { ArrowLeft, Clock, MapPin, Calendar, AlertTriangle, Film } from "lucide-react";
import * as movieApi from "../../services/movieApi";
import { formatReadableDate } from "../../utils/dropMetadata";
import SimulatedPaymentPanel from "../booking/SimulatedPaymentPanel";
import MoviePoster from "./MoviePoster";

function createIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `mv-idem-${crypto.randomUUID()}`;
  }
  return `mv-idem-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export default function MovieCheckoutPage({
  holdToken,
  initialHoldData = null,
  token,
  isAuthenticated,
  onRequireAuth,
  onBackToSeatMap,
  onBookingConfirmed
}) {
  const [holdData, setHoldData] = useState(initialHoldData);
  const [loading, setLoading] = useState(!initialHoldData);
  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const [simulateFailure, setSimulateFailure] = useState(false);
  const idempotencyKeysRef = useRef(new Map());

  const [remainingSeconds, setRemainingSeconds] = useState(() => {
    if (initialHoldData?.holdExpiresAt) {
      return Math.max(
        0,
        Math.ceil((new Date(initialHoldData.holdExpiresAt).getTime() - Date.now()) / 1000)
      );
    }
    return 120;
  });
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  const fetchHoldSummary = useCallback(async () => {
    if (!holdToken || !token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await movieApi.getHoldSummary(holdToken, token);
      setHoldData(res);
      setRemainingSeconds(
        Math.max(0, Math.ceil((new Date(res.holdExpiresAt).getTime() - Date.now()) / 1000))
      );
      setError("");
    } catch (err) {
      setError(err.message || "Seat hold is unavailable or expired.");
    } finally {
      setLoading(false);
    }
  }, [holdToken, token]);

  useEffect(() => {
    if (!initialHoldData || initialHoldData.holdToken !== holdToken) {
      fetchHoldSummary();
    }
  }, [holdToken, initialHoldData, fetchHoldSummary]);

  useEffect(() => {
    if (!holdData?.holdExpiresAt) return undefined;
    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil((new Date(holdData.holdExpiresAt).getTime() - Date.now()) / 1000)
      );
      setRemainingSeconds(left);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [holdData?.holdExpiresAt]);

  const holdExpired = Boolean(holdData?.holdExpiresAt) && remainingSeconds <= 0;
  const mins = String(Math.floor(remainingSeconds / 60)).padStart(2, "0");
  const secs = String(remainingSeconds % 60).padStart(2, "0");

  const handleConfirm = async () => {
    if (confirming || holdExpired || !holdData) return;
    if (!isAuthenticated || !token) {
      onRequireAuth?.();
      return;
    }

    const attemptScope = `${holdData.holdToken}:${paymentMethod}`;
    let attemptKey = idempotencyKeysRef.current.get(attemptScope);
    if (!attemptKey) {
      attemptKey = createIdempotencyKey();
      idempotencyKeysRef.current.set(attemptScope, attemptKey);
    }

    setConfirming(true);
    setError("");
    try {
      const res = await movieApi.confirmMovieBooking(
        {
          holdToken: holdData.holdToken,
          paymentMethod,
          simulateFailure
        },
        token,
        attemptKey
      );
      onBookingConfirmed?.(res.booking);
    } catch (err) {
      setError(err.message || "Demo payment failed.");
    } finally {
      setConfirming(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="rounded-2xl border border-[#E5E7F2] bg-white p-8 text-center shadow-sm">
        <h2 className="text-base font-extrabold text-[#171A3B]">Sign In Required for Checkout</h2>
        <p className="mt-1 text-xs text-[#6B7190]">
          Authenticate to confirm your held seats and generate your digital QR e-ticket.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-4 min-h-[42px] rounded-xl bg-[#6035E8] px-5 text-xs font-bold text-white"
        >
          Sign In / Demo Persona
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="h-72 animate-pulse rounded-2xl border border-[#E5E7F2] bg-white lg:col-span-5" />
        <div className="h-80 animate-pulse rounded-2xl border border-[#E5E7F2] bg-white lg:col-span-7" />
      </div>
    );
  }

  if (!holdData) {
    return (
      <div className="rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
        <AlertTriangle className="mx-auto h-7 w-7 text-[#E5484D]" />
        <h2 className="mt-2 text-base font-extrabold text-[#171A3B]">Seat Hold Not Active</h2>
        <p className="mt-1 text-xs text-[#6B7190]">
          {error || "Your temporary seat hold has expired or was already confirmed."}
        </p>
        <button
          type="button"
          onClick={() => onBackToSeatMap?.("", "")}
          className="mt-4 inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#6035E8] px-5 text-xs font-bold text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Browse Movies
        </button>
      </div>
    );
  }

  const { movie, cinema, show, seats = [], ticketSubtotalInr, convenienceFeeInr, totalAmountInr } =
    holdData;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onBackToSeatMap?.(movie?.slug || "", show?.id || "")}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E5E7F2] bg-white px-3.5 text-xs font-bold text-[#171A3B] shadow-sm hover:bg-[#F3F0FF] hover:text-[#6035E8]"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Seat Selection
        </button>

        <span className="rounded-full bg-[#F3F0FF] px-3 py-1 text-xs font-bold text-[#6035E8]">
          Idempotent Checkout Active
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Booking Summary + Server Countdown */}
        <section className="space-y-4 rounded-2xl border border-[#E5E7F2] bg-white p-5 shadow-sm lg:col-span-5">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-[#171A3B]">
            <Film className="h-4 w-4 text-[#6035E8]" aria-hidden="true" />
            Booking Summary
          </h2>

          <div className="flex items-start gap-3.5 rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] p-3.5">
            <MoviePoster
              src={movie?.posterUrl}
              title={movie?.title || "Movie"}
              eager
              className="h-24 w-16 shrink-0 rounded-xl border border-[#E5E7F2]"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="truncate text-sm font-extrabold text-[#171A3B]">{movie?.title}</h3>
              <p className="flex items-center gap-1 text-xs font-semibold text-[#6B7190]">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#6035E8]" />
                <span className="truncate">{cinema?.name}</span>
              </p>
              <p className="flex flex-wrap items-center gap-2 text-xs text-[#6B7190]">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-[#6035E8]" />
                  {formatReadableDate(show?.dateIso)}
                </span>
                <span>•</span>
                <span className="font-bold text-[#171A3B]">{show?.showtime}</span>
              </p>
              <span className="inline-block rounded-lg bg-[#F3F0FF] px-2 py-0.5 text-[10px] font-bold text-[#6035E8]">
                {show?.language} • {show?.format} • {show?.screenName}
              </span>
            </div>
          </div>

          <div className="space-y-2 border-t border-[#F3F0FF] pt-3 text-xs">
            <div className="flex items-center justify-between text-[#6B7190]">
              <span>Selected Seats</span>
              <span className="font-mono font-bold text-[#171A3B]">
                {seats.map((s) => s.seatCode).join(", ")}
              </span>
            </div>
            <div className="flex items-center justify-between text-[#6B7190]">
              <span>Tickets ({seats.length})</span>
              <span className="font-mono font-semibold text-[#171A3B]">₹{ticketSubtotalInr}</span>
            </div>
            <div className="flex items-center justify-between text-[#6B7190]">
              <span>Convenience Fee</span>
              <span className="font-mono font-semibold text-[#171A3B]">₹{convenienceFeeInr}</span>
            </div>
            <div className="flex items-center justify-between border-t border-[#E5E7F2] pt-2 text-sm font-extrabold text-[#171A3B]">
              <span>Total Payable</span>
              <span className="font-mono text-base text-[#6035E8]">₹{totalAmountInr}</span>
            </div>
          </div>

          {/* Server Hold Countdown Card */}
          <div
            className={`rounded-xl border p-3.5 ${
              holdExpired
                ? "border-red-200 bg-red-50 text-[#E5484D]"
                : "border-[#DDD6FE] bg-[#F3F0FF] text-[#4B25C9]"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold">
                <Clock className="h-4 w-4" aria-hidden="true" />
                {holdExpired ? "Hold Window Expired" : "Complete Payment in"}
              </span>
              <span className="font-mono text-lg font-extrabold">
                {mins}:{secs}
              </span>
            </div>
            <p className="mt-1 text-[11px] opacity-85">
              Seats remain locked atomically until server hold expiry. Refreshing this page restores this active hold.
            </p>
          </div>
        </section>

        {/* Right: Simulated Payment Panel */}
        <section className="space-y-4 rounded-2xl border border-[#E5E7F2] bg-white p-5 shadow-sm lg:col-span-7">
          <h2 className="text-base font-extrabold text-[#171A3B]">Choose Payment Method</h2>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#E5484D]"
            >
              {error}
            </div>
          )}

          <SimulatedPaymentPanel
            accent="violet"
            paymentMethod={paymentMethod}
            onSelectMethod={setPaymentMethod}
            simulateFailure={simulateFailure}
            onToggleSimulateFailure={setSimulateFailure}
            amountInr={totalAmountInr}
            busy={confirming}
            holdExpired={holdExpired}
            paymentDeclined={Boolean(error && (error.toLowerCase().includes("declined") || error.toLowerCase().includes("failed")))}
            onConfirmPayment={handleConfirm}
            payButtonLabel={`Pay ₹${totalAmountInr} (Demo Payment)`}
          />
        </section>
      </div>
    </div>
  );
}
