import { useState, useEffect } from "react";
import { Clock, Lock, ChevronUp, X, ShoppingBag } from "lucide-react";
import PassengerForm, { validatePassengerEntries } from "./PassengerForm";
import SimulatedPaymentPanel from "./SimulatedPaymentPanel";
import { formatReadableDate } from "../../utils/dropMetadata";

export default function CheckoutDrawer({
  drop,
  journeyDate = "",
  selectedUnits = [],
  passengers = [],
  onChangePassenger,
  onClearSelection,
  activeHold = null,
  remainingSeconds = 0,
  paymentMethod,
  onSelectPaymentMethod,
  simulateFailure,
  onToggleSimulateFailure,
  busy = false,
  errorMessage = "",
  isAuthenticated = false,
  onRequireAuth,
  onAcquireHold,
  onConfirmBooking
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [validationErrors, setValidationErrors] = useState({});

  useEffect(() => {
    if (!activeHold && selectedUnits.length === 0) {
      setMobileOpen(false);
      setValidationErrors({});
    }
  }, [activeHold, selectedUnits.length]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onMatch = (e) => {
      if (e.matches) setMobileOpen(false);
    };
    mq.addEventListener?.("change", onMatch);
    return () => mq.removeEventListener?.("change", onMatch);
  }, []);

  const selectedTotal = selectedUnits.reduce((sum, u) => sum + Number(u.priceInr || 0), 0);
  const holdExpired = Boolean(activeHold && remainingSeconds <= 0);

  const handleHoldSubmit = (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    const errs = validatePassengerEntries(passengers);
    setValidationErrors(errs);
    if (Object.keys(errs).length > 0) return;
    onAcquireHold();
  };

  const drawerBody = (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
        <div>
          <h2 className="text-base font-extrabold text-[#172033]">
            {activeHold ? "Complete Checkout" : "Fare & Booking Summary"}
          </h2>
          <p className="text-xs text-[#64748B]">
            {drop?.title || "Selected Drop"}
            {journeyDate ? ` • ${formatReadableDate(journeyDate)}` : ""}
          </p>
        </div>

        {activeHold && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-xs font-bold ${
              holdExpired
                ? "border-red-200 bg-red-50 text-[#DC2626]"
                : "border-cyan-300 bg-cyan-50 text-cyan-800"
            }`}
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{holdExpired ? "Expired" : `${remainingSeconds}s left`}</span>
          </span>
        )}
      </div>

      {errorMessage && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]">
          {errorMessage}
        </div>
      )}

      {activeHold ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
            <div className="flex justify-between text-[#64748B]">
              <span>Locked Units ({activeHold.units.length})</span>
              <span className="font-mono font-bold text-[#172033]">
                {activeHold.units.map((u) => u.unitCode).join(", ")}
              </span>
            </div>
            <div className="mt-2 flex justify-between border-t border-[#E2E8F0] pt-2">
              <span className="font-medium text-[#172033]">Server-Verified Fare</span>
              <span className="font-mono text-sm font-extrabold text-[#15803D]">
                {activeHold.totalAmountInr === 0 ? "Free" : `₹${activeHold.totalAmountInr}`}
              </span>
            </div>
          </div>

          <SimulatedPaymentPanel
            paymentMethod={paymentMethod}
            onSelectMethod={onSelectPaymentMethod}
            simulateFailure={simulateFailure}
            onToggleSimulateFailure={onToggleSimulateFailure}
            amountInr={activeHold.totalAmountInr}
            busy={busy}
            holdExpired={holdExpired}
            paymentDeclined={errorMessage?.toLowerCase().includes("declined") || errorMessage?.toLowerCase().includes("failed")}
            onConfirmPayment={onConfirmBooking}
          />
        </div>
      ) : selectedUnits.length > 0 ? (
        <form onSubmit={handleHoldSubmit} noValidate className="space-y-4">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#64748B]">
                Selected ({selectedUnits.length}):{" "}
                <strong className="font-mono text-[#172033]">
                  {selectedUnits.map((u) => u.unitCode).join(", ")}
                </strong>
              </span>
              <button
                type="button"
                onClick={onClearSelection}
                className="text-[11px] font-semibold text-[#7C3AED] hover:text-[#6D28D9]"
              >
                Clear
              </button>
            </div>
            <div className="mt-2 flex justify-between border-t border-[#E2E8F0] pt-2">
              <span className="font-medium text-[#172033]">Estimated Total</span>
              <span className="font-mono text-sm font-extrabold text-[#2563EB]">
                {selectedTotal === 0 ? "Free Slot" : `₹${selectedTotal}`}
              </span>
            </div>
          </div>

          <PassengerForm
            category={drop?.category}
            selectedUnits={selectedUnits}
            passengers={passengers}
            onChangePassenger={onChangePassenger}
            validationErrors={validationErrors}
          />

          <button
            type="submit"
            disabled={busy}
            className="te-btn-primary min-h-[46px] w-full shadow-sm"
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {busy
                ? "Acquiring 120s Hold..."
                : isAuthenticated
                ? "Hold Selected Berths (120s)"
                : "Sign In to Hold Berths"}
            </span>
          </button>
        </form>
      ) : (
        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5 text-center text-xs text-[#64748B]">
          <ShoppingBag className="mx-auto mb-2 h-6 w-6 text-[#94A3B8]" aria-hidden="true" />
          <p className="font-semibold text-[#172033]">No seats or units selected</p>
          <p className="mt-1 text-[11px] text-[#64748B]">
            Select up to 6 green available berths or seats on the map to enter details and lock a
            120s atomic hold.
          </p>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside className="no-print hidden lg:block">
        <div className="te-card sticky top-20 p-5">{drawerBody}</div>
      </aside>

      {(selectedUnits.length > 0 || activeHold) && (
        <div className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-[#E2E8F0] bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
            <div>
              {activeHold ? (
                <>
                  <div className="font-mono text-xs font-bold text-cyan-700">
                    HOLD ACTIVE • {remainingSeconds}s left
                  </div>
                  <div className="text-xs font-medium text-[#172033]">
                    {activeHold.units.map((u) => u.unitCode).join(", ")} • ₹{activeHold.totalAmountInr}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-bold text-[#172033]">
                    {selectedUnits.length} unit(s) selected
                  </div>
                  <div className="font-mono text-xs font-bold text-[#2563EB]">
                    {selectedTotal === 0 ? "Free Slot" : `₹${selectedTotal}`}
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="te-btn-primary px-4"
            >
              <span>{activeHold ? "Pay Now" : "Continue"}</span>
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {mobileOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-end bg-slate-900/50 backdrop-blur-sm lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Checkout Drawer"
        >
          <div className="max-h-[88dvh] w-full overflow-y-auto rounded-t-2xl border-t border-[#E2E8F0] bg-white p-5 pb-8 shadow-2xl">
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close mobile checkout"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#172033]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {drawerBody}
          </div>
        </div>
      )}
    </>
  );
}
