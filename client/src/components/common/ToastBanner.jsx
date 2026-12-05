import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";

export default function ToastBanner({ toasts = [], onDismiss }) {
  if (!toasts.length) return null;

  return (
    <div
      className="no-print pointer-events-none fixed inset-x-3 bottom-20 z-50 flex flex-col gap-2 sm:inset-x-auto sm:bottom-5 sm:right-4 sm:w-full sm:max-w-sm"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const tone =
          t.type === "success"
            ? "border-emerald-200 bg-white text-[#15803D]"
            : t.type === "warning"
            ? "border-amber-200 bg-white text-[#B45309]"
            : "border-[#BFDBFE] bg-white text-[#172033]";

        const Icon =
          t.type === "success" ? CheckCircle2 : t.type === "warning" ? AlertTriangle : Info;

        return (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-start justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg ${tone}`}
          >
            <div className="flex items-start gap-2">
              <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.message}</span>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="rounded p-1 text-[#64748B] hover:text-[#172033]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
