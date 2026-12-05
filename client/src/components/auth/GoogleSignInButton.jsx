import { useEffect, useRef, useState } from "react";
import { ShieldAlert, RotateCcw } from "lucide-react";
import * as authApi from "../../services/authApi";
import { useAuth } from "../../context/AuthContext";

const GSI_SCRIPT_SRC = "https://accounts.google.com/gsi/client";

// Module-level GIS singleton prevents duplicate `initialize()` warnings under React StrictMode
// and modal open/close transitions while cleanly updating the active credential callback.
let gsiInitializedClientId = "";
let activeCredentialCallback = null;
let gsiScriptPromise = null;

function ensureGsiScriptLoaded(forceRetry = false) {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Browser window unavailable."));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve(window.google.accounts.id);
  }
  if (forceRetry) {
    gsiScriptPromise = null;
  }
  if (gsiScriptPromise) {
    return gsiScriptPromise;
  }

  gsiScriptPromise = new Promise((resolve, reject) => {
    let settled = false;
    const finish = (ok, err = null) => {
      if (settled) return;
      settled = true;
      clearInterval(pollId);
      clearTimeout(timeoutId);
      if (ok && window.google?.accounts?.id) {
        resolve(window.google.accounts.id);
      } else {
        gsiScriptPromise = null;
        reject(err || new Error("Google Identity Services script failed to load."));
      }
    };

    const pollId = setInterval(() => {
      if (window.google?.accounts?.id) {
        finish(true);
      }
    }, 150);

    const timeoutId = setTimeout(() => {
      finish(false, new Error("Timed out waiting for Google Identity Services."));
    }, 6500);

    let script = document.querySelector(`script[src^="${GSI_SCRIPT_SRC}"]`);
    if (!script || forceRetry) {
      if (script && forceRetry) {
        script.remove();
      }
      script = document.createElement("script");
      script.src = GSI_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    script.addEventListener(
      "load",
      () => {
        if (window.google?.accounts?.id) finish(true);
      },
      { once: true }
    );
    script.addEventListener(
      "error",
      () => finish(false, new Error("Blocked or unreachable Google Identity script.")),
      { once: true }
    );
  });

  return gsiScriptPromise;
}

/**
 * Renders an official Google Identity Services sign-in or account-link button.
 * Sends the Google ID token credential to TatkalEngine's backend (`POST /api/auth/google` or `/link`)
 * for cryptographic verification via `google-auth-library`.
 */
export default function GoogleSignInButton({ mode = "login", onSuccess, onError }) {
  const { googleLogin, linkGoogleAccount } = useAuth();
  const buttonContainerRef = useRef(null);
  const onSuccessRef = useRef(onSuccess);
  const onErrorRef = useRef(onError);
  onSuccessRef.current = onSuccess;
  onErrorRef.current = onError;

  const envClientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();

  const [clientId, setClientId] = useState(envClientId);
  const [gsiReady, setGsiReady] = useState(false);
  const [gsiLoadFailed, setGsiLoadFailed] = useState(false);
  const [loadingBackend, setLoadingBackend] = useState(!envClientId);
  const [verifying, setVerifying] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    if (envClientId) {
      setClientId(envClientId);
      setLoadingBackend(false);
      return undefined;
    }

    let cancelled = false;
    authApi
      .getGoogleConfig()
      .then((res) => {
        if (!cancelled && (res?.configured || res?.enabled) && res.clientId) {
          setClientId(res.clientId);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingBackend(false);
      });

    return () => {
      cancelled = true;
    };
  }, [envClientId]);

  useEffect(() => {
    if (!clientId) return undefined;

    let mounted = true;
    let resizeObserver = null;
    setGsiReady(false);
    setGsiLoadFailed(false);

    activeCredentialCallback = async (response) => {
      if (!response?.credential) {
        onErrorRef.current?.("Google sign-in did not return an ID token. If you closed the popup, please try again.", "GOOGLE_NO_CREDENTIAL");
        return;
      }
      setVerifying(true);
      onErrorRef.current?.("", "");
      try {
        if (mode === "link") {
          await linkGoogleAccount(response.credential);
        } else {
          await googleLogin(response.credential);
        }
        onSuccessRef.current?.();
      } catch (err) {
        onErrorRef.current?.(
          err?.message || "Google authentication verification failed.",
          err?.code || "GOOGLE_AUTH_FAILED"
        );
      } finally {
        if (mounted) setVerifying(false);
      }
    };

    const renderGsiButton = (gsi) => {
      const container = buttonContainerRef.current;
      if (!gsi || !container || !mounted) return;

      if (gsiInitializedClientId !== clientId) {
        gsi.initialize({
          client_id: clientId,
          callback: (resp) => activeCredentialCallback?.(resp),
          cancel_on_tap_outside: true
        });
        gsiInitializedClientId = clientId;
      }

      const containerWidth = container.clientWidth || 300;
      const buttonWidth = Math.min(340, Math.max(200, containerWidth - 12));
      container.innerHTML = "";
      gsi.renderButton(container, {
        theme: "outline",
        size: "large",
        shape: "pill",
        text: mode === "register" ? "signup_with" : mode === "link" ? "continue_with" : "signin_with",
        width: buttonWidth
      });
      setGsiReady(true);
      setGsiLoadFailed(false);
    };

    ensureGsiScriptLoaded(retryNonce > 0)
      .then((gsi) => {
        if (!mounted) return;
        renderGsiButton(gsi);

        if (typeof ResizeObserver === "function" && buttonContainerRef.current) {
          let lastWidth = buttonContainerRef.current.clientWidth || 0;
          resizeObserver = new ResizeObserver((entries) => {
            const nextWidth = Math.round(entries[0]?.contentRect?.width || 0);
            if (Math.abs(nextWidth - lastWidth) >= 20 && window.google?.accounts?.id) {
              lastWidth = nextWidth;
              renderGsiButton(window.google.accounts.id);
            }
          });
          resizeObserver.observe(buttonContainerRef.current);
        }
      })
      .catch(() => {
        if (mounted) setGsiLoadFailed(true);
      });

    return () => {
      mounted = false;
      resizeObserver?.disconnect();
    };
  }, [clientId, mode, googleLogin, linkGoogleAccount, retryNonce]);

  if (loadingBackend) {
    return (
      <div className="h-11 w-full animate-pulse rounded-full border border-[#E5E7F2] bg-[#F8F9FF]" />
    );
  }

  if (!clientId) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-[#E5E7F2] bg-[#F8F9FF] px-3 py-2.5 text-[11px] text-[#6B7190]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#6035E8]" aria-hidden="true" />
        <span>
          <strong className="text-[#171A3B]">Sign in with Google unavailable:</strong> configure{" "}
          <code className="font-mono">GOOGLE_CLIENT_ID</code> (<code className="font-mono">server/.env</code>) &{" "}
          <code className="font-mono">VITE_GOOGLE_CLIENT_ID</code> (<code className="font-mono">client/.env.local</code>) to enable Google Identity Services. Use Demo or Email login below.
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div
        ref={buttonContainerRef}
        className="flex min-h-[44px] w-full items-center justify-center overflow-hidden rounded-xl border border-[#E5E7F2] bg-white px-1.5 py-1 shadow-xs"
      />
      {!gsiReady && !gsiLoadFailed && !verifying && (
        <p className="text-center text-[11px] text-[#6B7190]">
          Loading Google Identity Services button...
        </p>
      )}
      {gsiLoadFailed && !gsiReady && !verifying && (
        <div className="flex flex-col items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center text-[11px] text-amber-800">
          <span>
            Google Sign-In script did not finish loading (network offline, popup/tracker blocker, or slow CDN).
          </span>
          <button
            type="button"
            onClick={() => setRetryNonce((n) => n + 1)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Retry Google Sign-In</span>
          </button>
        </div>
      )}
      {verifying && (
        <p role="status" className="text-center text-[11px] font-semibold text-[#6035E8]">
          Verifying Google ID token with TatkalEngine server...
        </p>
      )}
    </div>
  );
}
