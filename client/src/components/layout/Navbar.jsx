import { useState } from "react";
import { Menu, X, Train, Clapperboard, Ticket, FlaskConical, Bell, LogOut, LogIn } from "lucide-react";
import AccountModal from "../auth/AccountModal";

const NAV_ITEMS = [
  { id: "storefront", label: "Find Trains", icon: Train },
  { id: "movies", label: "Movies", icon: Clapperboard },
  { id: "bookings", label: "My Bookings", icon: Ticket },
  { id: "lab", label: "Engineering Lab", icon: FlaskConical }
];

export default function Navbar({
  activeTab,
  onNavigate,
  socketState,
  backendReachable = true,
  dbConnected,
  notificationCount = 0,
  onShowNotifications,
  user,
  isAuthenticated,
  onOpenAuth,
  onLogout
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const inMovieMode = activeTab === "movies";
  const isLabRoute = activeTab === "lab";
  const inLabMode = false;

  const handleNav = (id) => {
    onNavigate(id);
    setMobileMenuOpen(false);
  };

  return (
    <header
      className={`no-print sticky top-0 z-40 border-b backdrop-blur ${
        inLabMode
          ? "border-slate-800/90 bg-[#0B1222]/95 text-slate-100"
          : inMovieMode
          ? "border-[#E5E7F2] bg-white/95"
          : "border-[#E2E8F0] bg-white/95"
      }`}
    >
      <div className="te-container flex items-center justify-between gap-2 py-3 xl:gap-3">
        {/* Left Brand */}
        <button
          type="button"
          onClick={() => handleNav(inMovieMode ? "movies" : "storefront")}
          className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-xl text-left sm:gap-2.5"
          aria-label="TatkalEngine Home"
        >
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-sm ${
              inLabMode
                ? "bg-gradient-to-br from-cyan-500 to-indigo-600"
                : inMovieMode
                ? "bg-gradient-to-br from-[#6035E8] to-[#4B25C9]"
                : "bg-gradient-to-br from-[#2563EB] to-[#7C3AED]"
            }`}
          >
            {isLabRoute ? (
              <FlaskConical className="h-4 w-4" aria-hidden="true" />
            ) : inMovieMode ? (
              <Clapperboard className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Train className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
          <span className="min-w-0">
            <span
              className={`block truncate text-sm font-extrabold tracking-tight sm:text-base ${
                inLabMode ? "text-slate-100" : "text-[#172033]"
              }`}
            >
              TatkalEngine
            </span>
            <span
              className={`hidden truncate text-[11px] font-medium min-[360px]:block ${
                inLabMode ? "text-slate-400" : "text-[#64748B]"
              }`}
            >
              {isLabRoute
                ? "Engineering Proof Lab"
                : inMovieMode
                ? "Movie Ticket Booking"
                : "High-Demand Railway Booking"}
            </span>
          </span>
        </button>

        {/* Center Desktop Nav */}
        <nav aria-label="Primary Navigation" className="hidden items-center gap-0.5 lg:flex xl:gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const activeClasses = inLabMode
              ? "bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/40"
              : item.id === "movies"
              ? "bg-[#F3F0FF] text-[#6035E8] ring-1 ring-[#DDD6FE]"
              : inMovieMode
              ? "bg-[#F3F0FF] text-[#6035E8] ring-1 ring-[#DDD6FE]"
              : "bg-[#EFF6FF] text-[#2563EB] ring-1 ring-[#BFDBFE]";

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-xs font-semibold transition xl:gap-2 xl:px-3.5 ${
                  active
                    ? activeClasses
                    : inLabMode
                    ? "text-slate-400 hover:bg-slate-800/80 hover:text-slate-100"
                    : "text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#172033]"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Status & Auth */}
        <div className="flex shrink-0 items-center gap-1.5 xl:gap-2">
          <div
            className={`hidden items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-[11px] font-semibold sm:inline-flex xl:px-3 ${
              inLabMode
                ? "border-slate-700 bg-slate-900 text-slate-200"
                : "border-[#E2E8F0] bg-[#F8FAFC] text-[#172033]"
            }`}
            title={
              !backendReachable
                ? "Backend API Unreachable or Blocked by CORS"
                : !dbConnected
                ? "MongoDB Database Disconnected"
                : socketState === "connected"
                ? "Live Socket.io Queue & Inventory Updates Connected"
                : "Simulated Educational Environment"
            }
          >
            <span
              className={`h-2 w-2 rounded-full ${
                !backendReachable
                  ? "bg-[#DC2626]"
                  : dbConnected
                  ? socketState === "connected"
                    ? "bg-[#21A366]"
                    : inMovieMode
                    ? "bg-[#6035E8]"
                    : "bg-[#2563EB]"
                  : "bg-[#D97706]"
              }`}
              aria-hidden="true"
            />
            <span>
              {!backendReachable ? (
                "API Offline"
              ) : (
                <>
                  Demo<span className="hidden md:inline lg:hidden xl:inline"> Environment</span>
                </>
              )}
            </span>
          </div>

          {notificationCount > 0 && (
            <button
              type="button"
              onClick={onShowNotifications}
              aria-label={`${notificationCount} live notification(s)`}
              className="relative hidden min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#172033] sm:inline-flex"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              <span
                className={`absolute right-2 top-2 flex h-2 w-2 rounded-full ${
                  inMovieMode ? "bg-[#6035E8]" : "bg-[#2563EB]"
                }`}
              />
            </button>
          )}

          {isAuthenticated ? (
            <div className="hidden items-center gap-1.5 lg:flex xl:gap-2">
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                aria-label={`Account details for ${user?.name || "user"}`}
                className={`flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs transition xl:gap-2 xl:px-3 ${
                  inLabMode
                    ? "border-slate-700 bg-slate-900 hover:border-cyan-500/60"
                    : "border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#2563EB]/40"
                }`}
              >
                {user?.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.name}
                    referrerPolicy="no-referrer"
                    className="h-6 w-6 rounded-full object-cover"
                  />
                ) : (
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold text-white ${
                      inLabMode ? "bg-cyan-600" : inMovieMode ? "bg-[#6035E8]" : "bg-[#2563EB]"
                    }`}
                  >
                    {user?.name?.charAt(0)?.toUpperCase() || "U"}
                  </span>
                )}
                <span
                  className={`max-w-[84px] truncate font-semibold xl:max-w-[110px] ${
                    inLabMode ? "text-slate-100" : "text-[#172033]"
                  }`}
                >
                  {user?.name}
                </span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-2 text-xs font-semibold transition xl:px-3 ${
                  inLabMode
                    ? "border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white"
                    : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#172033]"
                }`}
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold text-white transition sm:px-4 ${
                inLabMode
                  ? "bg-cyan-600 hover:bg-cyan-500"
                  : inMovieMode
                  ? "bg-[#6035E8] hover:bg-[#4B25C9]"
                  : "bg-[#2563EB] hover:bg-[#1D4ED8]"
              }`}
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign In</span>
            </button>
          )}

          {/* Mobile & Tablet Menu Button (<1024px) */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label="Toggle navigation menu"
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border lg:hidden ${
              inLabMode
                ? "border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800"
                : "border-[#E2E8F0] bg-white text-[#172033] hover:bg-[#F1F5F9]"
            }`}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile & Tablet Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className={`border-t px-4 pb-4 pt-2 shadow-lg lg:hidden ${
            inLabMode
              ? "border-slate-800 bg-[#0B1222] text-slate-100"
              : "border-[#E2E8F0] bg-white"
          }`}
        >
          <nav aria-label="Mobile Navigation" className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold ${
                    active
                      ? inLabMode
                        ? "bg-cyan-500/15 text-cyan-300"
                        : item.id === "movies" || inMovieMode
                        ? "bg-[#F3F0FF] text-[#6035E8]"
                        : "bg-[#EFF6FF] text-[#2563EB]"
                      : inLabMode
                      ? "text-slate-300 hover:bg-slate-800"
                      : "text-[#64748B] hover:bg-[#F1F5F9]"
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className={`mt-3 border-t pt-3 ${inLabMode ? "border-slate-800" : "border-[#EDF2F7]"}`}>
            {isAuthenticated ? (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAccountModalOpen(true);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex min-h-[44px] min-w-0 items-center gap-2 text-left text-xs ${
                    inLabMode ? "text-slate-100" : "text-[#172033]"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-bold text-white ${
                      inLabMode ? "bg-cyan-600" : inMovieMode ? "bg-[#6035E8]" : "bg-[#2563EB]"
                    }`}
                  >
                    {user?.name?.charAt(0)?.toUpperCase() || "U"}
                  </span>
                  <span className="min-w-0">
                    <strong className={`block truncate ${inLabMode ? "text-slate-100" : "text-[#172033]"}`}>
                      {user?.name}
                    </strong>
                    <span className={`block truncate text-[11px] ${inLabMode ? "text-slate-400" : "text-[#64748B]"}`}>
                      {user?.email}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onLogout();
                    setMobileMenuOpen(false);
                  }}
                  className={`min-h-[44px] rounded-xl border px-3.5 text-xs font-semibold ${
                    inLabMode
                      ? "border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800"
                      : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F1F5F9]"
                  }`}
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onOpenAuth();
                  setMobileMenuOpen(false);
                }}
                className={`min-h-[44px] w-full rounded-xl text-xs font-bold text-white ${
                  inLabMode
                    ? "bg-cyan-600 hover:bg-cyan-500"
                    : inMovieMode
                    ? "bg-[#6035E8] hover:bg-[#4B25C9]"
                    : "bg-[#2563EB] hover:bg-[#1D4ED8]"
                }`}
              >
                Sign In / Quick Demo Login
              </button>
            )}
          </div>
        </div>
      )}
      <AccountModal
        isOpen={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        onLogout={onLogout}
      />
    </header>
  );
}
