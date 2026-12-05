import { useEffect, useState, useCallback } from "react";
import QRCode from "qrcode";
import {
  CheckCircle2,
  Download,
  Printer,
  Ticket,
  Copy,
  Check,
  MapPin,
  Calendar,
  Clock,
  Film,
  X
} from "lucide-react";
import * as movieApi from "../../services/movieApi";
import { formatReadableDate } from "../../utils/dropMetadata";
import MoviePoster from "./MoviePoster";

export async function downloadMovieTicketPng(booking, qrDataUrl) {
  if (!booking || !qrDataUrl) return;
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 460;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Card canvas background
  ctx.fillStyle = "#F8F9FF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#FFFFFF";
  ctx.strokeStyle = "#E5E7F2";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(24, 24, 912, 412, 24);
  ctx.fill();
  ctx.stroke();

  // Top violet-gold accent strip
  const grad = ctx.createLinearGradient(24, 24, 936, 24);
  grad.addColorStop(0, "#6035E8");
  grad.addColorStop(1, "#F5B82E");
  ctx.fillStyle = grad;
  ctx.fillRect(24, 24, 912, 10);

  // Header brand
  ctx.fillStyle = "#6035E8";
  ctx.font = "bold 14px Inter, sans-serif";
  ctx.fillText("TATKALENGINE DIGITAL E-TICKET • DEMO PASS", 56, 68);

  // Title
  ctx.fillStyle = "#171A3B";
  ctx.font = "800 28px Plus Jakarta Sans, Inter, sans-serif";
  ctx.fillText(String(booking.movieTitle || "Movie Ticket").slice(0, 36), 56, 112);

  // Cinema & Showtime details
  ctx.fillStyle = "#6B7190";
  ctx.font = "600 16px Inter, sans-serif";
  ctx.fillText(`${booking.cinemaName} (${booking.city})`, 56, 150);
  ctx.fillText(
    `${formatReadableDate(booking.dateIso)}  •  ${booking.showtime}  •  ${booking.language} (${booking.format})`,
    56,
    180
  );
  ctx.fillText(`Screen: ${booking.screenName}`, 56, 210);

  // Selected seats highlight
  ctx.fillStyle = "#F3F0FF";
  ctx.beginPath();
  ctx.roundRect(56, 236, 540, 62, 14);
  ctx.fill();

  ctx.fillStyle = "#6035E8";
  ctx.font = "bold 12px Inter, sans-serif";
  ctx.fillText("SELECTED SEATS", 76, 258);

  ctx.fillStyle = "#171A3B";
  ctx.font = "bold 20px monospace";
  ctx.fillText((booking.seatCodes || []).join(", "), 76, 284);

  // Booking ref + amount + status
  ctx.fillStyle = "#6B7190";
  ctx.font = "600 13px Inter, sans-serif";
  ctx.fillText("BOOKING ID", 56, 344);
  ctx.fillText("TOTAL PAID", 260, 344);
  ctx.fillText("STATUS", 420, 344);

  ctx.fillStyle = "#171A3B";
  ctx.font = "bold 18px monospace";
  ctx.fillText(booking.bookingReference, 56, 372);
  ctx.fillText(`₹${booking.totalAmountInr}`, 260, 372);

  ctx.fillStyle = booking.bookingStatus === "CANCELLED" ? "#6B7190" : "#21A366";
  ctx.font = "bold 18px Inter, sans-serif";
  ctx.fillText(booking.bookingStatus === "CANCELLED" ? "CANCELLED" : "CONFIRMED", 420, 372);

  // Dashed divider + QR image
  ctx.strokeStyle = "#E5E7F2";
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(640, 56);
  ctx.lineTo(640, 404);
  ctx.stroke();
  ctx.setLineDash([]);

  const qrImg = new Image();
  qrImg.onload = () => {
    ctx.drawImage(qrImg, 686, 108, 196, 196);
    ctx.fillStyle = "#6B7190";
    ctx.font = "600 13px Inter, sans-serif";
    ctx.fillText("Scan at demo cinema gate", 704, 336);

    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${booking.bookingReference}-ticket.png`;
    a.click();
  };
  qrImg.src = qrDataUrl;
}

export default function MovieBookingPass({
  booking: initialBooking = null,
  bookingReference = "",
  token = null,
  authLoading = false,
  onRequireAuth = null,
  onViewBookings,
  onBackToMovies = null,
  onClose = null,
  showSuccessBanner = true
}) {
  const [booking, setBooking] = useState(initialBooking);
  const [loading, setLoading] = useState(!initialBooking && Boolean(bookingReference && (token || authLoading)));
  const [error, setError] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [copied, setCopied] = useState(false);

  const loadByRef = useCallback(async () => {
    if (!bookingReference || !token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await movieApi.getMovieBookingByRef(bookingReference, token);
      setBooking(res.booking);
      setError("");
    } catch (err) {
      setError(err.message || "Failed to load ticket.");
    } finally {
      setLoading(false);
    }
  }, [bookingReference, token]);

  useEffect(() => {
    if (initialBooking) {
      setBooking(initialBooking);
      setLoading(false);
      setError("");
    } else if (!bookingReference) {
      setLoading(false);
    } else if (token) {
      loadByRef();
    } else if (!authLoading) {
      setBooking(null);
      setLoading(false);
    }
  }, [initialBooking, bookingReference, token, authLoading, loadByRef]);

  useEffect(() => {
    if (!booking?.bookingReference) return undefined;
    let cancelled = false;

    // Strictly sanitized verification payload (never stores user emails, payment credentials, or JWTs)
    const safeQrPayload = JSON.stringify({
      issuer: "TatkalEngine",
      passType: "MOVIE_DEMO_E_TICKET",
      bookingReference: booking.bookingReference,
      movieSlug: booking.movieSlug,
      showId: booking.showId,
      seats: booking.seatCodes || [],
      status: booking.bookingStatus
    });

    QRCode.toDataURL(safeQrPayload, {
      width: 190,
      margin: 2,
      color: { dark: "#171A3B", light: "#ffffff" }
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl("");
      });

    return () => {
      cancelled = true;
    };
  }, [booking]);

  const handleCopyRef = async () => {
    if (!booking?.bookingReference || !navigator?.clipboard) return;
    try {
      await navigator.clipboard.writeText(booking.bookingReference);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  if (loading) {
    return <div className="h-80 animate-pulse rounded-2xl border border-[#E5E7F2] bg-white" />;
  }

  if (error || !booking) {
    return (
      <div className="mx-auto max-w-xl space-y-4 rounded-2xl border border-[#E5E7F2] bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-bold text-[#E5484D]">
          {error || "Sign in to view or manage this movie booking pass."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {!token && onRequireAuth && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#6035E8] px-5 text-xs font-bold text-white shadow-sm hover:bg-[#4B25C9]"
            >
              <span>Sign In</span>
            </button>
          )}
          {onViewBookings && (
            <button
              type="button"
              onClick={onViewBookings}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DDD6FE] bg-[#F3F0FF] px-5 text-xs font-bold text-[#6035E8] hover:bg-[#EDE9FE]"
            >
              <Ticket className="h-4 w-4" aria-hidden="true" />
              <span>View My Bookings</span>
            </button>
          )}
          {onBackToMovies && (
            <button
              type="button"
              onClick={onBackToMovies}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E5E7F2] bg-white px-4 text-xs font-bold text-[#171A3B] hover:bg-[#F8F9FF]"
            >
              <span>Browse Movies</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const isCancelled = booking.bookingStatus === "CANCELLED";

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {showSuccessBanner && !isCancelled && (
        <div className="no-print flex flex-col items-center rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-sm">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-[#21A366]">
            <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="mt-3 text-xl font-extrabold text-[#171A3B]">Booking Confirmed!</h1>
          <p className="mt-1 text-xs text-[#6B7190]">
            Your simulated movie tickets have been booked successfully via {booking.paymentMethod} Demo.
          </p>
        </div>
      )}

      {/* White Cinema Digital Ticket */}
      <article className="printable-pass overflow-hidden rounded-3xl border border-[#E5E7F2] bg-white shadow-[0_14px_34px_rgba(23,26,59,0.08)]">
        <div className="h-2 w-full bg-gradient-to-r from-[#6035E8] via-[#4B25C9] to-[#F5B82E]" />

        <div className="grid grid-cols-1 md:grid-cols-12">
          {/* Left Ticket Body */}
          <div className="space-y-5 p-6 md:col-span-8">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-4">
                <MoviePoster
                  src={booking.posterUrl}
                  title={booking.movieTitle}
                  eager
                  className="aspect-[2/3] w-20 shrink-0 rounded-2xl border border-[#E5E7F2] shadow-sm"
                />
                <div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F0FF] px-2.5 py-0.5 text-[10px] font-bold text-[#6035E8]">
                    <Film className="h-3 w-3" aria-hidden="true" />
                    {booking.language} • {booking.format}
                  </span>
                  <h2 className="mt-1.5 text-lg font-extrabold text-[#171A3B] sm:text-xl">
                    {booking.movieTitle}
                  </h2>
                  <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-[#6B7190]">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[#6035E8]" />
                    <span>{booking.cinemaName}</span>
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#6B7190]">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-[#6035E8]" />
                      {formatReadableDate(booking.dateIso)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-[#171A3B]">
                      <Clock className="h-3.5 w-3.5 text-[#6035E8]" />
                      {booking.showtime}
                    </span>
                  </div>
                </div>
              </div>

              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close ticket modal"
                  className="no-print rounded-xl border border-[#E5E7F2] p-2 text-[#6B7190] hover:bg-[#F3F0FF] hover:text-[#171A3B]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="rounded-2xl border border-[#DDD6FE] bg-[#F8F9FF] p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#6B7190]">
                Selected Seats ({booking.seatCount}) • {booking.screenName}
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-base font-extrabold text-[#6035E8]">
                  {(booking.seatCodes || []).join(", ")}
                </span>
                <span className="rounded-lg bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#171A3B] ring-1 ring-[#E5E7F2]">
                  {(booking.seatCategories || ["STANDARD"]).join(" / ")}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 border-t border-[#F3F0FF] pt-4 text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase text-[#6B7190]">Booking ID</div>
                <div className="mt-0.5 font-mono text-sm font-extrabold text-[#171A3B]">
                  {booking.bookingReference}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#6B7190]">Total Paid</div>
                <div className="mt-0.5 font-mono text-sm font-extrabold text-[#171A3B]">
                  ₹{booking.totalAmountInr}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#6B7190]">Status</div>
                <span
                  className={`mt-0.5 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    isCancelled
                      ? "bg-[#F1F3F9] text-[#6B7190]"
                      : "bg-emerald-50 text-[#21A366]"
                  }`}
                >
                  {isCancelled ? "Cancelled" : "Confirmed"}
                </span>
              </div>
            </div>
          </div>

          {/* Right Perforated QR Stub */}
          <div className="flex flex-col items-center justify-center border-t border-dashed border-[#E5E7F2] bg-[#F8F9FF] p-6 md:col-span-4 md:border-l md:border-t-0">
            <div className="rounded-2xl border border-[#E5E7F2] bg-white p-3 shadow-sm">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR Code for ${booking.bookingReference}`}
                  className="h-36 w-36"
                />
              ) : (
                <div className="flex h-36 w-36 items-center justify-center text-xs text-[#6B7190]">
                  Generating QR...
                </div>
              )}
            </div>
            <p className="mt-2.5 text-center text-[11px] font-semibold text-[#6B7190]">
              Scan at the demo cinema gate
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-[#6B7190]">
              Ref only — zero personal data
            </p>
          </div>
        </div>
      </article>

      {/* Action Buttons */}
      <div className="no-print flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={() => downloadMovieTicketPng(booking, qrDataUrl)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E5E7F2] bg-white px-4 text-xs font-bold text-[#171A3B] shadow-sm hover:bg-[#F3F0FF] hover:text-[#6035E8]"
        >
          <Download className="h-4 w-4 text-[#6035E8]" aria-hidden="true" />
          <span>Download Ticket</span>
        </button>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E5E7F2] bg-white px-4 text-xs font-bold text-[#171A3B] shadow-sm hover:bg-[#F3F0FF] hover:text-[#6035E8]"
        >
          <Printer className="h-4 w-4 text-[#6035E8]" aria-hidden="true" />
          <span>Print Ticket</span>
        </button>

        <button
          type="button"
          onClick={handleCopyRef}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E5E7F2] bg-white px-4 text-xs font-bold text-[#171A3B] shadow-sm hover:bg-[#F3F0FF]"
        >
          {copied ? <Check className="h-4 w-4 text-[#21A366]" /> : <Copy className="h-4 w-4" />}
          <span>{copied ? "Copied!" : "Copy Booking ID"}</span>
        </button>

        {onViewBookings && (
          <button
            type="button"
            onClick={onViewBookings}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#6035E8] px-5 text-xs font-bold text-white shadow-sm hover:bg-[#4B25C9]"
          >
            <Ticket className="h-4 w-4" aria-hidden="true" />
            <span>View My Bookings</span>
          </button>
        )}
      </div>
    </div>
  );
}
