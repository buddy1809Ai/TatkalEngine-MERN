import { ShieldCheck, Smartphone, CreditCard, AlertCircle, CheckCircle2 } from "lucide-react";

const METHODS = [
  { id: "UPI", label: "Demo UPI", subtitle: "Instant Sandbox", icon: Smartphone },
  { id: "CARD", label: "Demo Card", subtitle: "Virtual Test Card", icon: CreditCard }
];

export default function SimulatedPaymentPanel({
  paymentMethod = "UPI",
  onSelectMethod,
  simulateFailure = false,
  onToggleSimulateFailure,
  amountInr = 0,
  busy = false,
  holdExpired = false,
  paymentDeclined = false,
  onConfirmPayment,
  accent = "blue",
  payButtonLabel = ""
}) {
  const isViolet = accent === "violet";
  const effectiveMethod = paymentMethod === "CARD" ? "CARD" : "UPI";

  return (
    <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
      {/* Required Clear Educational Banner */}
      <div
        className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] ${
          isViolet
            ? "border-[#DDD6FE] bg-[#F3F0FF] text-[#4B25C9]"
            : "border-[#DBEAFE] bg-[#EFF6FF] text-[#1D4ED8]"
        }`}
      >
        <ShieldCheck
          className={`mt-0.5 h-4 w-4 shrink-0 ${isViolet ? "text-[#6035E8]" : "text-[#2563EB]"}`}
          aria-hidden="true"
        />
        <span>
          <strong>Demo Payment – No real money will be charged.</strong> No real card numbers, CVVs, or real UPI PINs are collected.
        </span>
      </div>

      {/* Simulated Method Tabs: Demo UPI & Demo Card */}
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Demo Payment Method">
        {METHODS.map((m) => {
          const Icon = m.icon;
          const active = effectiveMethod === m.id;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={busy}
              onClick={() => onSelectMethod(m.id)}
              className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-xl border px-3 py-2 text-xs transition ${
                active
                  ? isViolet
                    ? "border-[#6035E8] bg-[#6035E8] text-white shadow-sm"
                    : "border-[#2563EB] bg-white font-bold text-[#2563EB] ring-1 ring-[#BFDBFE]"
                  : "border-[#E2E8F0] bg-white text-[#64748B] hover:border-[#CBD5E1] hover:text-[#172033]"
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold">
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{m.label}</span>
              </div>
              <span className={`text-[10px] ${active && isViolet ? "text-white/85" : "text-[#94A3B8]"}`}>
                {m.subtitle}
              </span>
            </button>
          );
        })}
      </div>

      {effectiveMethod === "UPI" ? (
        <div className="space-y-1.5 rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs">
          <div className="flex items-center justify-between text-[11px] text-[#64748B]">
            <span>Demo Virtual Payment Address</span>
            <span className="font-mono font-semibold text-[#16A34A]">Sandbox VPA</span>
          </div>
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-xs text-[#172033]">
            demo.passenger@tatkal.sim
          </div>
        </div>
      ) : (
        <div className="space-y-1.5 rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs">
          <div className="flex items-center justify-between text-[11px] text-[#64748B]">
            <span>Demo Virtual Card Token</span>
            <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#172033]">
              TEST-4242
            </span>
          </div>
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-xs text-[#172033]">
            DEMO HOLDER • •••• •••• •••• 4242
          </div>
        </div>
      )}

      {/* Predictable Outcome Selector (Success vs Failure Retry Scenario) */}
      <div className="space-y-1.5 rounded-xl border border-[#E2E8F0] bg-white p-3">
        <div className="text-[11px] font-semibold text-[#172033]">
          Simulated Payment Outcome Scenario
        </div>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Simulated Payment Outcome">
          <button
            type="button"
            role="radio"
            aria-checked={!simulateFailure}
            disabled={busy}
            onClick={() => onToggleSimulateFailure(false)}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
              !simulateFailure
                ? "border-emerald-300 bg-emerald-50 text-[#15803D]"
                : "border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] hover:text-[#172033]"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Succeed</span>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={simulateFailure}
            disabled={busy}
            onClick={() => onToggleSimulateFailure(true)}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
              simulateFailure
                ? "border-amber-300 bg-amber-50 text-[#B45309]"
                : "border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] hover:text-[#172033]"
            }`}
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Test Decline</span>
          </button>
        </div>
        <p className="text-[10px] text-[#64748B]">
          Booking confirms ONLY after simulated payment succeeds; retries remain strictly idempotent.
        </p>
      </div>

      {paymentDeclined && !holdExpired && (
        <div
          role="status"
          className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-[#B45309]"
        >
          <strong>Payment was declined cleanly.</strong> Your seats remain locked on hold — choose{" "}
          <strong>Succeed</strong> above and retry before hold expiry.
        </div>
      )}

      {holdExpired && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Hold expired. Re-select open seats to start a fresh hold before paying.</span>
        </div>
      )}

      <button
        type="button"
        disabled={busy || holdExpired}
        onClick={onConfirmPayment}
        className={`inline-flex min-h-[46px] w-full items-center justify-center rounded-xl px-4 text-xs font-bold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
          isViolet
            ? "bg-[#6035E8] hover:bg-[#4B25C9]"
            : "bg-[#2563EB] hover:bg-[#1D4ED8]"
        }`}
      >
        {busy
          ? "Processing Demo Payment..."
          : holdExpired
          ? "Hold Window Expired"
          : payButtonLabel ||
            `${paymentDeclined ? "Retry Demo Payment" : "Pay & Confirm Demo Booking"} (₹${amountInr})`}
      </button>
    </div>
  );
}
