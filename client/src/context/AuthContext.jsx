import { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { setUnauthorizedHandler } from "../services/api";
import * as authApi from "../services/authApi";

const AuthContext = createContext(null);
const TOKEN_STORAGE_KEY = "tatkal_mern_jwt";
const AUTH_SYNC_CHANNEL = "tatkal_auth_sync";

function readStoredToken() {
  if (typeof window === "undefined") return "";
  try {
    const localToken = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (localToken) return localToken;
    const legacySessionToken = window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (legacySessionToken) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, legacySessionToken);
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      return legacySessionToken;
    }
  } catch {
    // Fallback gracefully if storage is restricted
  }
  return "";
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => readStoredToken());
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(() => Boolean(readStoredToken()));
  const [authNotice, setAuthNotice] = useState("");
  const syncChannelRef = useRef(null);

  const clearSession = useCallback((notice = "", { broadcast = false } = {}) => {
    setToken("");
    setUser(null);
    try {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // Ignore storage removal errors
    }
    if (notice) setAuthNotice(notice);
    if (broadcast && syncChannelRef.current) {
      try {
        syncChannelRef.current.postMessage({ type: "LOGOUT" });
      } catch {
        // Ignore BroadcastChannel post errors
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    let channel = null;
    if (typeof window.BroadcastChannel === "function") {
      channel = new window.BroadcastChannel(AUTH_SYNC_CHANNEL);
      syncChannelRef.current = channel;
      channel.onmessage = (event) => {
        if (event?.data?.type === "LOGOUT") {
          clearSession("You were signed out in another tab.", { broadcast: false });
        } else if (event?.data?.type === "LOGIN" && event?.data?.token) {
          setToken(event.data.token);
          setAuthNotice("");
        }
      };
    }

    const onStorageSync = (event) => {
      if (event.key !== TOKEN_STORAGE_KEY) return;
      if (!event.newValue) {
        clearSession("You were signed out in another tab.", { broadcast: false });
      } else if (event.newValue !== event.oldValue) {
        setToken(event.newValue);
        setAuthNotice("");
      }
    };
    window.addEventListener("storage", onStorageSync);

    return () => {
      window.removeEventListener("storage", onStorageSync);
      syncChannelRef.current = null;
      channel?.close();
    };
  }, [clearSession]);

  useEffect(() => {
    setUnauthorizedHandler((msg) => {
      clearSession(msg);
    });
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  useEffect(() => {
    if (!token) {
      setAuthLoading(false);
      return;
    }

    let cancelled = false;
    setAuthLoading(true);

    authApi
      .getMe(token)
      .then((res) => {
        if (!cancelled) {
          setUser(res.user);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (err?.status === 401 || err?.status === 403) {
            clearSession("Your previous session expired or is no longer valid. Please sign in again.");
          } else {
            // Transient network/server startup failure: keep UI unblocked with clear notice
            setAuthNotice(err?.message || "Unable to restore session right now. Please sign in or retry.");
          }
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAuthLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, clearSession]);

  const applyAuthResponse = useCallback((res) => {
    try {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, res.token);
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // Ignore storage write errors
    }
    setToken(res.token);
    setUser(res.user);
    setAuthNotice("");
    if (syncChannelRef.current) {
      try {
        syncChannelRef.current.postMessage({ type: "LOGIN", token: res.token });
      } catch {
        // Ignore BroadcastChannel post errors
      }
    }
    return res.user;
  }, []);

  const login = useCallback(async (email, password) => {
    const res = await authApi.login({ email, password });
    return applyAuthResponse(res);
  }, [applyAuthResponse]);

  const register = useCallback(async (name, email, password) => {
    const res = await authApi.register({ name, email, password });
    return applyAuthResponse(res);
  }, [applyAuthResponse]);

  const demoLogin = useCallback(async (persona) => {
    const res = await authApi.demoLogin(persona);
    return applyAuthResponse(res);
  }, [applyAuthResponse]);

  const googleLogin = useCallback(async (idToken) => {
    const res = await authApi.googleLogin(idToken);
    return applyAuthResponse(res);
  }, [applyAuthResponse]);

  const linkGoogleAccount = useCallback(async (idToken) => {
    const res = await authApi.linkGoogle(idToken, token);
    if (res?.user) setUser(res.user);
    return res.user;
  }, [token]);

  const logout = useCallback(() => {
    clearSession("", { broadcast: true });
  }, [clearSession]);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        authLoading,
        authNotice,
        isAuthenticated: Boolean(token && user),
        login,
        register,
        demoLogin,
        googleLogin,
        linkGoogleAccount,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
