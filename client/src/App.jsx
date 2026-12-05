import { useEffect, useState, useCallback, useRef, lazy, Suspense } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import * as authApi from "./services/authApi";
import { getApiBaseUrl } from "./services/api";
import * as dropApi from "./services/dropApi";
import { useDropSocket } from "./hooks/useDropSocket";
import { getDefaultJourneyDate } from "./utils/dropMetadata";
import Navbar from "./components/layout/Navbar";
import AuthModal from "./components/auth/AuthModal";
import ToastBanner from "./components/common/ToastBanner";
import DropsStorefront from "./components/catalog/DropsStorefront";
import DropDetailsView from "./components/booking/DropDetailsView";
import MyBookingsPanel from "./components/booking/MyBookingsPanel";

const loadEngineeringLab = () => import("./components/lab/EngineeringLab");
const loadMoviesModule = () => import("./components/movies/MoviesModule");

const EngineeringLab = lazy(loadEngineeringLab);
const MoviesModule = lazy(loadMoviesModule);

// Preload Movies chunk immediately when landing directly on #movies
if (typeof window !== "undefined" && String(window.location.hash || "").startsWith("#movies")) {
  loadMoviesModule();
}

function parseHashRoute() {
  if (typeof window === "undefined") {
    return { tab: "storefront", movieView: "HOME" };
  }
  const raw = String(window.location.hash || "").replace(/^#\/?/, "").trim();
  if (!raw || raw === "trains") {
    return { tab: "storefront", trainSlug: "", movieView: "HOME" };
  }
  if (raw === "lab") {
    return { tab: "lab", movieView: "HOME" };
  }
  if (raw === "bookings" || raw === "bookings/trains") {
    return { tab: "bookings", bookingsCategory: "trains", movieView: "HOME" };
  }
  if (raw === "bookings/movies") {
    return { tab: "bookings", bookingsCategory: "movies", movieView: "HOME" };
  }

  const parts = raw.split("/").map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });

  if (parts[0] === "trains") {
    return { tab: "storefront", trainSlug: parts[1] || "", movieView: "HOME" };
  }

  if (parts[0] === "movies") {
    if (parts[1] === "checkout" && parts[2]) {
      return { tab: "movies", movieView: "CHECKOUT", holdToken: parts[2] };
    }
    if (parts[1] === "ticket" && parts[2]) {
      return { tab: "movies", movieView: "TICKET", bookingReference: parts[2] };
    }
    if (parts[1] && parts[2] === "seats" && parts[3]) {
      return { tab: "movies", movieView: "SEATS", movieSlug: parts[1], showId: parts[3] };
    }
    if (parts[1]) {
      return { tab: "movies", movieView: "DETAILS", movieSlug: parts[1] };
    }
    return { tab: "movies", movieView: "HOME" };
  }

  return { tab: "storefront", movieView: "HOME" };
}

function AppShell() {
  const { token, user, isAuthenticated, authLoading, authNotice, logout } = useAuth();

  const [routeState, setRouteState] = useState(() => parseHashRoute());
  const selectedDropSlug = routeState.trainSlug || "";
  const lastHandledHashRef = useRef(
    typeof window !== "undefined" ? String(window.location.hash || "") : ""
  );
  const [activeMovieShowId, setActiveMovieShowId] = useState("");
  const [movieCity, setMovieCity] = useState("Nagpur");
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine === false : false
  );

  const [backendReachable, setBackendReachable] = useState(true);
  const [backendError, setBackendError] = useState("");
  const [dbConnected, setDbConnected] = useState(true);
  const [healthData, setHealthData] = useState(null);
  const [drops, setDrops] = useState([]);
  const [loadingDrops, setLoadingDrops] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [category, setCategory] = useState("ALL");
  const [search, setSearch] = useState("");
  const [journeyDate, setJourneyDate] = useState(() => getDefaultJourneyDate());
  const [passengerCount, setPassengerCount] = useState(1);

  const [liveRefreshTick, setLiveRefreshTick] = useState(0);
  const [queuePushEvent, setQueuePushEvent] = useState(null);
  const [toasts, setToasts] = useState([]);

  const navigateHash = useCallback((hash) => {
    if (typeof window !== "undefined") {
      const normalized = hash.startsWith("#") ? hash : `#${hash}`;
      lastHandledHashRef.current = normalized;
      if (window.location.hash !== normalized) {
        window.location.hash = normalized;
      }
      setRouteState(parseHashRoute());
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const currentHash = String(window.location.hash || "");
      if (currentHash === lastHandledHashRef.current) {
        return;
      }
      lastHandledHashRef.current = currentHash;
      setRouteState(parseHashRoute());
      window.scrollTo({ top: 0, behavior: "auto" });
    };
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const activeTab = routeState.tab || "storefront";

  const toastTimersRef = useRef(new Map());

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timerId of timers.values()) {
        clearTimeout(timerId);
      }
      timers.clear();
    };
  }, []);

  const pushToast = useCallback((message, type = "info") => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    const timerId = setTimeout(() => {
      toastTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
    toastTimersRef.current.set(id, timerId);
  }, []);

  const dismissToast = useCallback((id) => {
    const timerId = toastTimersRef.current.get(id);
    if (timerId) {
      clearTimeout(timerId);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const bumpRefresh = useCallback(() => {
    setLiveRefreshTick((prev) => prev + 1);
  }, []);

  const loadHealth = useCallback(async () => {
    try {
      const res = await authApi.getHealth();
      setHealthData(res);
      setBackendReachable(true);
      setBackendError("");
      setDbConnected(Boolean(res?.database?.connected));
    } catch (err) {
      setHealthData(null);
      const isDbUnavailable =
        err?.status === 503 || err?.code === "DATABASE_UNAVAILABLE" || err?.data?.database?.connected === false;
      if (isDbUnavailable) {
        setBackendReachable(true);
        setBackendError("");
        setDbConnected(false);
      } else {
        setBackendReachable(false);
        setBackendError(
          err?.message ||
            "Unable to reach TatkalEngine API from this browser origin (check backend URL and CORS CLIENT_URL)."
        );
        // Do not report MongoDB as disconnected when the API transport or CORS preflight failed
        setDbConnected(true);
      }
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    setLoadingDrops(true);
    try {
      const res = await dropApi.listDrops({ category, search });
      setDrops(res.drops || []);
      setCatalogError("");
    } catch (err) {
      setCatalogError(err.message || "Could not load drops catalog.");
    } finally {
      setLoadingDrops(false);
    }
  }, [category, search]);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    if (activeTab === "storefront" || activeTab === "lab") {
      loadCatalog();
    }
  }, [activeTab, loadCatalog, liveRefreshTick]);

  const activeDropSummary =
    drops.find((d) => d.slug === selectedDropSlug) || null;

  const { socketState, emitJoinRoom } = useDropSocket({
    token,
    isAuthenticated,
    activeDropSlug: activeTab === "storefront" ? selectedDropSlug : "",
    activeShowId: activeTab === "movies" ? activeMovieShowId : "",
    handlers: {
      onReconnect: bumpRefresh,
      onQueuePosition: (payload) =>
        setQueuePushEvent({
          eventId: `${Date.now()}-${Math.random()}`,
          type: "queue-position",
          dropSlug: payload?.dropSlug,
          payload
        }),
      onQueueAdmitted: (payload) => {
        setQueuePushEvent({
          eventId: `${Date.now()}-${Math.random()}`,
          type: "queue-admitted",
          dropSlug: payload?.dropSlug,
          payload
        });
        pushToast("You have been admitted from the FIFO waiting room!", "success");
      },
      onQueueExpired: (payload) => {
        setQueuePushEvent({
          eventId: `${Date.now()}-${Math.random()}`,
          type: "queue-expired",
          dropSlug: payload?.dropSlug,
          payload
        });
        pushToast("Queue admission window expired.", "warning");
      },
      onQueueBatchAdmitted: (payload) =>
        setQueuePushEvent({
          eventId: `${Date.now()}-${Math.random()}`,
          type: "queue-batch-admitted",
          dropSlug: payload?.dropSlug,
          payload
        }),
      onInventoryHeld: () => bumpRefresh(),
      onInventoryBooked: () => bumpRefresh(),
      onInventoryReleased: (payload) => {
        bumpRefresh();
        if (payload?.unitCode) {
          pushToast(`${payload.unitCode} returned to available inventory.`, "info");
        }
      },
      onHoldExpired: (payload) => {
        bumpRefresh();
        if (payload?.unitCode) {
          pushToast(`Hold expired for ${payload.unitCode}.`, "warning");
        }
      },
      onWaitlistPromoted: (payload) => {
        bumpRefresh();
        pushToast(
          `Waitlist update: section ${payload?.sectionCode || ""} promoted a booking!`,
          "success"
        );
      },
      onMovieSeatHeld: () => bumpRefresh(),
      onMovieSeatBooked: () => bumpRefresh(),
      onMovieSeatReleased: (payload) => {
        bumpRefresh();
        if (payload?.seatCode) {
          pushToast(`Cinema seat ${payload.seatCode} returned to available inventory.`, "info");
        }
      },
      onMovieHoldExpired: (payload) => {
        bumpRefresh();
        if (payload?.seatCode) {
          pushToast(`Seat lock expired for ${payload.seatCode}.`, "warning");
        }
      }
    }
  });

  const handleNavigate = (tabId) => {
    if (tabId === "movies") {
      navigateHash("#movies");
      return;
    }
    if (tabId === "bookings") {
      navigateHash(activeTab === "movies" ? "#bookings/movies" : "#bookings/trains");
      return;
    }
    if (tabId === "lab") {
      navigateHash("#lab");
      return;
    }
    navigateHash("#trains");
  };

  const handleEnterDrop = (slug) => {
    navigateHash(slug ? `#trains/${encodeURIComponent(slug)}` : "#trains");
  };

  const inMovieTheme = activeTab === "movies";

  return (
    <div
      className={`min-h-[100dvh] ${
        inMovieTheme ? "bg-[#F8F9FF] text-[#171A3B]" : "bg-[#F7F9FC] text-[#172033]"
      }`}
    >
      <Navbar
        activeTab={activeTab}
        onNavigate={handleNavigate}
        socketState={socketState}
        backendReachable={backendReachable}
        dbConnected={dbConnected}
        notificationCount={toasts.length}
        onShowNotifications={() => {
          if (toasts.length === 0) {
            pushToast("All real-time socket, queue, and booking alerts are up to date.", "info");
          }
        }}
        user={user}
        isAuthenticated={isAuthenticated}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={() => {
          logout();
          pushToast("Signed out cleanly.", "info");
        }}
      />

      <main className="te-container py-6">
        {isOffline && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-[#B45309] shadow-sm"
          >
            <span>
              <strong>Offline detected:</strong> Your device appears to be offline. Live seat updates and checkout requests require an active connection.
            </span>
          </div>
        )}

        {!isAuthenticated && authNotice && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2.5 text-xs text-[#1D4ED8] shadow-sm"
          >
            <span>{authNotice}</span>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#1D4ED8]"
            >
              Sign In
            </button>
          </div>
        )}

        {!backendReachable && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-[#DC2626] shadow-sm"
          >
            <span>
              <strong>Backend connection blocked or unreachable:</strong>{" "}
              {backendError} Target API: <code className="font-mono">{getApiBaseUrl() || "(unset)"}</code> — verify backend availability and CORS <code className="font-mono">CLIENT_URL</code> allowlist.
            </span>
            <button
              type="button"
              onClick={() => {
                loadHealth();
                loadCatalog();
              }}
              className="rounded-xl border border-red-300 bg-white px-3 py-1.5 text-xs font-bold text-[#DC2626] hover:bg-red-100"
            >
              Retry Connection
            </button>
          </div>
        )}

        {backendReachable && !dbConnected && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-[#B45309] shadow-sm"
          >
            <span>
              <strong>Database unavailable:</strong> TatkalEngine&apos;s MongoDB connection is currently disconnected. Data operations fail fast with HTTP 503 until MongoDB reconnects.
            </span>
            <button
              type="button"
              onClick={() => {
                loadHealth();
                loadCatalog();
              }}
              className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-[#B45309] hover:bg-amber-100"
            >
              Retry Connection
            </button>
          </div>
        )}

        {activeTab === "movies" ? (
          <Suspense
            fallback={
              <div className="rounded-2xl border border-[#E5E7F2] bg-white p-10 text-center shadow-sm">
                <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-[#6035E8] border-t-transparent" />
                <p className="mt-3 text-xs font-semibold text-[#6B7190]">
                  Loading Cinema Discovery & Seat Maps...
                </p>
              </div>
            }
          >
            <MoviesModule
              routeState={routeState}
              onNavigateHash={navigateHash}
              city={movieCity}
              onCityChange={setMovieCity}
              token={token}
              isAuthenticated={isAuthenticated}
              authLoading={authLoading}
              liveRefreshTick={liveRefreshTick}
              onRequireAuth={() => setAuthModalOpen(true)}
              onActiveShowChange={setActiveMovieShowId}
              onViewMovieBookings={() => navigateHash("#bookings/movies")}
              onBookingCreated={(bk) => {
                bumpRefresh();
                if (bk?.bookingReference) {
                  pushToast(`Confirmed Movie E-Ticket ${bk.bookingReference}!`, "success");
                }
              }}
            />
          </Suspense>
        ) : activeTab === "bookings" ? (
          <MyBookingsPanel
            token={token}
            isAuthenticated={isAuthenticated}
            refreshTick={liveRefreshTick}
            journeyDate={journeyDate}
            bookingCategory={routeState.bookingsCategory || "trains"}
            onBookingCategoryChange={(cat) =>
              navigateHash(cat === "movies" ? "#bookings/movies" : "#bookings/trains")
            }
            onRequireAuth={() => setAuthModalOpen(true)}
            onBookingChanged={bumpRefresh}
          />
        ) : activeTab === "lab" ? (
          <Suspense
            fallback={
              <div className="te-card p-10 text-center">
                <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-[#2563EB] border-t-transparent" />
                <p className="mt-3 text-xs font-semibold text-[#64748B]">
                  Loading Engineering Proof Lab...
                </p>
              </div>
            }
          >
            <EngineeringLab
              drops={drops}
              selectedDrop={activeDropSummary || drops[0] || null}
              onSelectSlug={(slug) => handleEnterDrop(slug)}
              token={token}
              isAuthenticated={isAuthenticated}
              onRequireAuth={() => setAuthModalOpen(true)}
              healthData={healthData}
            />
          </Suspense>
        ) : selectedDropSlug && loadingDrops && !activeDropSummary ? (
          <div className="te-card p-10 text-center">
            <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-[#2563EB] border-t-transparent" />
            <p className="mt-3 text-xs font-semibold text-[#64748B]">
              Loading train details and coach availability...
            </p>
          </div>
        ) : activeDropSummary ? (
          <DropDetailsView
            dropSummary={activeDropSummary}
            journeyDate={journeyDate}
            desiredPassengerCount={passengerCount}
            token={token}
            user={user}
            isAuthenticated={isAuthenticated}
            socketState={socketState}
            queuePushEvent={queuePushEvent}
            liveRefreshTick={liveRefreshTick}
            onBackToCatalog={() => navigateHash("#trains")}
            onRequireAuth={() => setAuthModalOpen(true)}
            onJoinRoom={emitJoinRoom}
            onViewBookings={() => navigateHash("#bookings/trains")}
            onBookingActivity={bumpRefresh}
          />
        ) : (
          <DropsStorefront
            drops={drops}
            loading={loadingDrops}
            error={catalogError}
            onRetry={loadCatalog}
            category={category}
            onCategoryChange={setCategory}
            search={search}
            onSearchChange={setSearch}
            journeyDate={journeyDate}
            onJourneyDateChange={setJourneyDate}
            passengerCount={passengerCount}
            onPassengerCountChange={setPassengerCount}
            onEnterDrop={handleEnterDrop}
          />
        )}
      </main>

      <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      <ToastBanner toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
