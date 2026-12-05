import { useState, useEffect } from "react";
import { X } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import DemoLoginButtons from "./DemoLoginButtons";
import GoogleSignInButton from "./GoogleSignInButton";

export default function AuthModal({ isOpen, onClose }) {
  const { isAuthenticated, login, register, authNotice } = useAuth();
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isAuthenticated && isOpen) {
      onClose();
    }
  }, [isAuthenticated, isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleAuthError = (msg, code = "") => {
    setError(msg || "");
    setErrorCode(code || "");
    if (code === "ACCOUNT_LINK_REQUIRED") {
      setMode("login");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setErrorCode("");
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await register(name, email, password);
      }
      onClose();
    } catch (err) {
      setError(err.message || "Authentication failed.");
      setErrorCode(err.code || "");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="auth-modal-title" className="text-lg font-extrabold text-[#172033]">
              Sign in to TatkalEngine
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              One-click demo passenger personas, Google Sign-In, or email account
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#172033]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {authNotice && (
          <div
            role="status"
            className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-[#B45309]"
          >
            {authNotice}
          </div>
        )}

        <div className="mt-4 space-y-3">
          <div>
            <p className="mb-2 text-xs font-semibold text-[#7C3AED]">Quick Seeded Demo Accounts</p>
            <DemoLoginButtons onError={(msg) => handleAuthError(msg)} />
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold text-[#6035E8]">Sign in with Google</p>
            <GoogleSignInButton
              mode={mode}
              onSuccess={onClose}
              onError={handleAuthError}
            />
          </div>
        </div>

        <div className="my-4 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#E2E8F0]" />
          <span className="text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
            or sign in with email
          </span>
          <div className="h-px flex-1 bg-[#E2E8F0]" />
        </div>

        <div className="flex rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1 text-xs">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError("");
              setErrorCode("");
            }}
            className={`min-h-[40px] flex-1 rounded-lg font-semibold transition ${
              mode === "login"
                ? "bg-white text-[#2563EB] shadow-sm"
                : "text-[#64748B] hover:text-[#172033]"
            }`}
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError("");
              setErrorCode("");
            }}
            className={`min-h-[40px] flex-1 rounded-lg font-semibold transition ${
              mode === "register"
                ? "bg-white text-[#2563EB] shadow-sm"
                : "text-[#64748B] hover:text-[#172033]"
            }`}
          >
            Register
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className={`mt-3 rounded-xl border px-3 py-2 text-xs font-medium ${
              errorCode === "ACCOUNT_LINK_REQUIRED"
                ? "border-amber-200 bg-amber-50 text-amber-900"
                : "border-red-200 bg-red-50 text-[#DC2626]"
            }`}
          >
            <p>{error}</p>
            {errorCode === "ACCOUNT_LINK_REQUIRED" && (
              <p className="mt-1 text-[11px] text-amber-800">
                After signing in with your password below, click your profile badge in the top navigation to safely link Google.
              </p>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {mode === "register" && (
            <div>
              <label htmlFor="auth-name" className="mb-1 block text-xs font-semibold text-[#172033]">
                Full Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your full name"
                className="te-input text-sm"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1 block text-xs font-semibold text-[#172033]">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="te-input text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1 block text-xs font-semibold text-[#172033]"
            >
              Password (min 6 characters)
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="te-input text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="te-btn-primary w-full py-2.5 text-sm"
          >
            {submitting ? "Signing in..." : mode === "login" ? "Sign In" : "Create Account"}
          </button>
        </form>
      </div>
    </div>
  );
}
