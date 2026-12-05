import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Printer, Copy, Check, Ticket, Download, CheckCircle2, Train } from "lucide-react";
import { formatReadableDate, parseDropMetadata } from "../../utils/dropMetadata";

export default function BookingPass({
  booking,
  pnr,
  journeyDate = "",
  onViewBookings,
  onClose = null,
  showSuccessBanner = true
}) {
  const displayPnr = pnr || booking?.pnr || "";
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [copied, setCopied] = useState(false);

  const meta = parseDropMetadata({
    title: booking?.drop?.title || booking?.dropSlug,
    routeOrVenue: booking?.drop?.routeOrVenue,
    scheduleText: booking?.drop?.scheduleText
  });

  useEffect(() => {
    if (!displayPnr || !booking) return undefined;

    let cancelled = false;
    // Encode strictly safe public pass reference data (zero JWTs, zero holdTokens, zero secrets)
    const safeQrPayload = JSON.stringify({
      issuer: "TatkalEngine",
      passType: "DEMO_BOOKING_PASS",
      pnr: displayPnr,
      drop: booking.dropSlug || booking.drop?.slug || "",
      units: booking.unitCodes || [],
      state: booking.ticketState,
      issuedAt: booking.createdAt || null
    });

    QRCode.toDataURL(safeQrPayload, {
      width: 180,
      margin: 2,
      color: { dark: "#172033", light: "#ffffff" }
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
  }, [displayPnr, booking]);

  const handleCopyPnr = async () => {
    if (!displayPnr || !navigator?.clipboard) return;
    try {
      await navigator.clipboard.writeText(displayPnr);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  if (!booking) return null;

  return (
    <div className="space-y-4">
      {showSuccessBanner && (
        <div className="no-print flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <CheckCircle2 className="h-6 w-6 shrink-0 text-[#16A34A]" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-bold text-[#15803D]">
              Booking Confirmed — PNR {displayPnr}
            </h3>
            <p className="text-xs text-[#16A34A]">
              Demo payment settled ({booking.paymentMethod || "DEMO"}). Digital railway booking pass
              ready below.
            </p>
          </div>
        </div>
      )}

      {/* White Digital Railway Pass Card */}
      <article className="printable-pass overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-lg">
        <div className="h-1.5 w-full bg-gradient-to-r from-[#2563EB] to-[#7C3AED]" />

        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-dashed border-[#CBD5E1] pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#7C3AED] text-white">
                <Train className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                  TatkalEngine Digital Demo Pass
                </div>
                <div className="text-base font-extrabold text-[#172033]">
                  {`${meta.codeBadge} ${meta.displayName}`.trim()}
                </div>
                <div className="text-xs text-[#64748B]">
                  {meta.origin}
                  {meta.destination ? ` → ${meta.destination}` : ""}
                  {journeyDate ? ` • Journey ${formatReadableDate(journeyDate)}` : ""}
                  {booking.drop?.scheduleText ? ` • ${booking.drop.scheduleText}` : ""}
                </div>
              </div>
            </div>

            <div className="text-right">
              <span className="inline-block rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-xs font-bold text-[#15803D]">
                {booking.ticketState}
              </span>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#172033]">
                {displayPnr}
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-12 sm:items-center">
            <div className="space-y-3 sm:col-span-8">
              <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3">
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                  <div className="text-[10px] font-medium text-[#64748B]">Seat / Berth</div>
                  <div className="mt-0.5 font-mono font-bold text-[#172033]">
                    {booking.unitCodes?.length
                      ? booking.unitCodes.join(", ")
                      : `WL #${booking.waitlistPosition || "—"}`}
                  </div>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                  <div className="text-[10px] font-medium text-[#64748B]">Class / Section</div>
                  <div className="mt-0.5 font-bold text-[#2563EB]">{booking.sectionCode || "—"}</div>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                  <div className="text-[10px] font-medium text-[#64748B]">
                    Fare ({booking.paymentStatus})
                  </div>
                  <div className="mt-0.5 font-mono font-bold text-[#15803D]">
                    {booking.totalAmountInr === 0 ? "Free" : `₹${booking.totalAmountInr}`}
                  </div>
                </div>
              </div>

              {booking.passengers?.length > 0 && (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
                  <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                    Passenger Roster
                  </div>
                  <ul className="space-y-1">
                    {booking.passengers.map((p, idx) => (
                      <li key={`${p.name}-${idx}`} className="flex justify-between gap-2 text-[#172033]">
                        <span className="font-medium">
                          {idx + 1}. {p.name} ({p.age}y)
                        </span>
                        <span className="font-mono text-[#64748B]">
                          {booking.unitCodes?.[idx] || ""} {p.preference ? `• ${p.preference}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] px-3 py-2 text-[11px] text-[#1D4ED8]">
                <strong>Educational Demo Notice:</strong> Simulated TatkalEngine railway demo pass. Not an official Indian Railways / IRCTC ticket.
              </div>
            </div>

            <div className="flex flex-col items-center justify-center sm:col-span-4">
              {qrDataUrl ? (
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-2.5 shadow-sm">
                  <img
                    src={qrDataUrl}
                    alt={`QR booking pass for PNR ${displayPnr}`}
                    className="h-36 w-36"
                  />
                </div>
              ) : (
                <div className="flex h-36 w-36 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-xs text-[#64748B]">
                  Generating QR...
                </div>
              )}
              <span className="mt-2 font-mono text-[10px] text-[#64748B]">
                {booking.createdAt ? new Date(booking.createdAt).toLocaleString() : ""}
              </span>
            </div>
          </div>
        </div>
      </article>

      {/* Action Buttons */}
      <div className="no-print flex flex-wrap gap-2">
        <button type="button" onClick={() => window.print()} className="te-btn-primary">
          <Printer className="h-4 w-4" aria-hidden="true" />
          <span>Print Ticket</span>
        </button>

        <button type="button" onClick={handleCopyPnr} className="te-btn-secondary">
          {copied ? <Check className="h-4 w-4 text-[#16A34A]" /> : <Copy className="h-4 w-4" />}
          <span>{copied ? "PNR Copied" : "Copy PNR"}</span>
        </button>

        {qrDataUrl && (
          <a
            href={qrDataUrl}
            download={`TatkalEngine-${displayPnr}.png`}
            className="te-btn-secondary"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Save QR PNG</span>
          </a>
        )}

        {onViewBookings && (
          <button
            type="button"
            onClick={onViewBookings}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DDD6FE] bg-[#F5F3FF] px-4 py-2 text-xs font-bold text-[#7C3AED] hover:bg-[#EDE9FE]"
          >
            <Ticket className="h-4 w-4" aria-hidden="true" />
            <span>View My Bookings</span>
          </button>
        )}

        {onClose && (
          <button type="button" onClick={onClose} className="te-btn-secondary">
            Close
          </button>
        )}
      </div>
    </div>
  );
}
