import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { X, ShieldCheck, CheckCircle2, Mail, Sparkles } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import GoogleSignInButton from "./GoogleSignInButton";

const PROVIDER_LABELS = {
  GOOGLE: "Google Account (Verified)",
  LOCAL_AND_GOOGLE: "Email + Google Linked",
  LOCAL: "Email & Password"
};

export default function AccountModal({ isOpen, onClose, onLogout }) {
  const { user } = useAuth();
  const [linkError, setLinkError] = useState("");
  const [linkSuccess, setLinkSuccess] = useState("");

  useEffect(() => {
    if (!isOpen) return undefined;
    setLinkError("");
    setLinkSuccess("");
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !user || typeof document === "undefined") return null;

  const canLinkGoogle = !user.hasGoogleLinked && !user.isDemoPersona;
  const providerLabel = user.isDemoPersona
    ? "Demo Sandbox Persona"
    : PROVIDER_LABELS[user.authProvider] || "Email & Password";

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="max-h-[92dvh] w-full max-w-md overflow-x-hidden overflow-y-auto rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="h-11 w-11 rounded-full border border-[#E2E8F0] object-cover"
              />
            ) : (
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-[#2563EB] to-[#6035E8] text-sm font-bold text-white">
                {user.name?.charAt(0)?.toUpperCase() || "U"}
              </span>
            )}
            <div className="min-w-0">
              <h2 id="account-modal-title" className="truncate text-base font-extrabold text-[#172033]">
                {user.name}
              </h2>
              <p className="flex items-center gap-1 truncate text-xs text-[#64748B]">
                <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{user.email}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close account details"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#172033]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[#64748B]">Authentication</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 font-semibold text-[#172033] ring-1 ring-[#E2E8F0]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
              {providerLabel}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[#64748B]">Google Sign-In Status</span>
            {user.hasGoogleLinked ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-[#15803D]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Linked ({user.emailVerified ? "Verified" : "Pending"})
              </span>
            ) : user.isDemoPersona ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F0FF] px-2.5 py-0.5 font-semibold text-[#6035E8]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Built-in Demo User
              </span>
            ) : (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-[#64748B]">
                Not Linked
              </span>
            )}
          </div>
        </div>

        {canLinkGoogle && (
          <div className="mt-4 space-y-2 rounded-xl border border-[#DDD6FE] bg-[#F8F9FF] p-3.5">
            <p className="text-xs font-bold text-[#171A3B]">Link Google Identity</p>
            <p className="text-[11px] leading-relaxed text-[#6B7190]">
              Link your matching Google account (<span className="font-semibold text-[#171A3B]">{user.email}</span>) for faster one-tap sign-in next time.
            </p>
            <GoogleSignInButton
              mode="link"
              onSuccess={() => {
                setLinkError("");
                setLinkSuccess("Google account linked securely to your profile.");
              }}
              onError={(msg) => {
                setLinkSuccess("");
                setLinkError(msg || "Unable to link Google account.");
              }}
            />
            {linkError && (
              <p role="alert" className="text-[11px] font-medium text-[#DC2626]">
                {linkError}
              </p>
            )}
            {linkSuccess && (
              <p role="status" className="text-[11px] font-semibold text-[#15803D]">
                {linkSuccess}
              </p>
            )}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="te-btn-secondary px-4"
          >
            Done
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onLogout?.();
            }}
            className="min-h-[44px] rounded-xl bg-[#DC2626] px-4 text-xs font-bold text-white transition hover:bg-red-700"
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
