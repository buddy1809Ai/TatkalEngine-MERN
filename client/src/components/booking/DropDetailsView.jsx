import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { ArrowLeft, RefreshCw, AlertTriangle, Users, Info } from "lucide-react";
import * as dropApi from "../../services/dropApi";
import * as bookingApi from "../../services/bookingApi";
import { formatReadableDate } from "../../utils/dropMetadata";
import WaitingRoomDemo from "../queue/WaitingRoomDemo";
import UnitMap from "./UnitMap";
import CheckoutDrawer from "./CheckoutDrawer";
import BookingPass from "./BookingPass";

function createIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `idem-${crypto.randomUUID()}`;
  }
  return `idem-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export default function DropDetailsView({
  dropSummary,
  journeyDate = "",
  desiredPassengerCount = 1,
  token,
  user,
  isAuthenticated,
  socketState,
  queuePushEvent,
  liveRefreshTick,
  onBackToCatalog,
  onRequireAuth,
  onJoinRoom,
  onViewBookings,
  onBookingActivity
}) {
  const [dropDetail, setDropDetail] = useState(dropSummary || null);
  const [units, setUnits] = useState([]);
  const [loadingUnits, setLoadingUnits] = useState(true);
  const [activeSection, setActiveSection] = useState("");

  const [selectedUnitIds, setSelectedUnitIds] = useState([]);
  const [passengers, setPassengers] = useState([]);
  const [activeHold, setActiveHold] = useState(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [idempotencyKey, setIdempotencyKey] = useState("");

  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [confirmedResult, setConfirmedResult] = useState(null);

  const [waitlistName, setWaitlistName] = useState("");
  const [waitlistAge, setWaitlistAge] = useState(22);

  const [busy, setBusy] = useState(false);
  const [conflictNotice, setConflictNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [waitlistNotice, setWaitlistNotice] = useState("");

  const dropSlug = dropSummary?.slug || "";
  const dropSummaryRef = useRef(dropSummary);
  dropSummaryRef.current = dropSummary;
  const idempotencyKeysRef = useRef(new Map());

  const loadDropAndUnits = useCallback(async () => {
    if (!dropSlug) return;
    setLoadingUnits(true);
    try {
      const [detailRes, unitsRes] = await Promise.all([
        dropApi.getDropBySlug(dropSlug, token || null),
        dropApi.getDropUnits(dropSlug, { limit: 200 })
      ]);
      setDropDetail(detailRes.drop || dropSummaryRef.current);
      setUnits(unitsRes.units || []);
    } catch (err) {
      setActionError(err.message || "Could not load drop inventory.");
    } finally {
      setLoadingUnits(false);
    }
  }, [dropSlug, token]);

  useEffect(() => {
    loadDropAndUnits();
  }, [loadDropAndUnits, liveRefreshTick]);

  useEffect(() => {
    setSelectedUnitIds([]);
    setActiveHold(null);
    setConfirmedResult(null);
    setIdempotencyKey("");
    setConflictNotice("");
    setActionError("");
    setWaitlistNotice("");
    if (dropSummary?.sections?.length) {
      setActiveSection(dropSummary.sections[0].tierCode);
    }
  }, [dropSlug, token]);

  useEffect(() => {
    if (user?.name && !waitlistName) {
      setWaitlistName(user.name);
    }
  }, [user?.name, waitlistName]);

  useEffect(() => {
    if (selectedUnitIds.length === 0 || units.length === 0) return;
    const availableIdSet = new Set(units.filter((u) => u.status === "AVAILABLE").map((u) => u.id));
    const unavailableCodes = units
      .filter((u) => selectedUnitIds.includes(u.id) && !availableIdSet.has(u.id))
      .map((u) => u.unitCode);

    if (unavailableCodes.length > 0) {
      setSelectedUnitIds((prev) => prev.filter((id) => availableIdSet.has(id)));
      setConflictNotice(
        `Unit(s) ${unavailableCodes.join(", ")} were held or booked by another user just now.`
      );
    }
  }, [units, selectedUnitIds]);

  useEffect(() => {
    setPassengers((prev) =>
      selectedUnitIds.map((id, idx) => {
        if (prev[idx]) return prev[idx];
        const unit = units.find((u) => u.id === id);
        return {
          name: idx === 0 && user?.name ? user.name : `Passenger ${idx + 1}`,
          age: 22,
          preference: unit?.positionTag || "NA"
        };
      })
    );
  }, [selectedUnitIds, units, user?.name]);

  useEffect(() => {
    if (!activeHold?.holdExpiresAt) {
      setRemainingSeconds(0);
      return undefined;
    }
    const updateClock = () => {
      const diff = Math.max(0, Math.ceil((new Date(activeHold.holdExpiresAt).getTime() - Date.now()) / 1000));
      setRemainingSeconds(diff);
    };
    updateClock();
    const id = setInterval(updateClock, 1000);
    return () => clearInterval(id);
  }, [activeHold?.holdExpiresAt]);

  const activeDrop = dropDetail || dropSummary;

  const selectedUnits = useMemo(
    () => units.filter((u) => selectedUnitIds.includes(u.id)),
    [units, selectedUnitIds]
  );

  const myHeldUnitIds = useMemo(
    () => (activeHold?.units || []).map((u) => u.id),
    [activeHold]
  );

  const currentSectionStats = useMemo(() => {
    const code = activeSection || activeDrop?.sections?.[0]?.tierCode || "";
    const matching = units.filter((u) => u.sectionCode === code);
    return {
      code,
      total: matching.length,
      available: matching.filter((u) => u.status === "AVAILABLE").length
    };
  }, [units, activeSection, activeDrop]);

  const handleToggleUnit = (unit) => {
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    if (unit.status !== "AVAILABLE" || activeHold) return;
    setConflictNotice("");
    setActionError("");
    setConfirmedResult(null);

    setSelectedUnitIds((prev) => {
      if (prev.includes(unit.id)) {
        return prev.filter((id) => id !== unit.id);
      }
      if (prev.length >= 6) {
        setConflictNotice("Maximum 6 units can be selected in a single hold.");
        return prev;
      }
      return [...prev, unit.id];
    });
  };

  const handlePassengerChange = (idx, field, value) => {
    setPassengers((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row))
    );
  };

  const handleAcquireHold = async () => {
    if (!token || !dropSlug || selectedUnitIds.length === 0) return;
    setBusy(true);
    setActionError("");
    setConflictNotice("");
    setConfirmedResult(null);

    try {
      const res = await bookingApi.holdInventory(
        {
          dropSlug,
          unitIds: selectedUnitIds,
          passengers: passengers.map((p) => ({
            name: String(p.name || "").trim(),
            age: Number(p.age),
            preference: p.preference || "NA"
          }))
        },
        token
      );
      setActiveHold(res);
      idempotencyKeysRef.current.clear();
      const firstKey = createIdempotencyKey();
      idempotencyKeysRef.current.set(`${res.holdToken}:${paymentMethod}`, firstKey);
      setIdempotencyKey(firstKey);
      setSelectedUnitIds([]);
      await loadDropAndUnits();
      onBookingActivity?.();
    } catch (err) {
      setActionError(err.message || "Could not lock selected units.");
      await loadDropAndUnits();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmBooking = async () => {
    if (!activeHold?.holdToken || !token || busy) return;
    setBusy(true);
    setActionError("");

    const attemptScope = `${activeHold.holdToken}:${paymentMethod}`;
    let key = idempotencyKeysRef.current.get(attemptScope);
    if (!key) {
      key = createIdempotencyKey();
      idempotencyKeysRef.current.set(attemptScope, key);
    }
    setIdempotencyKey(key);

    try {
      const res = await bookingApi.confirmBooking(
        {
          holdToken: activeHold.holdToken,
          paymentMethod,
          simulateFailure
        },
        { token, idempotencyKey: key }
      );
      setConfirmedResult(res);
      setActiveHold(null);
      await loadDropAndUnits();
      onBookingActivity?.();
    } catch (err) {
      setActionError(err.message || "Payment simulation failed or hold expired.");
      await loadDropAndUnits();
    } finally {
      setBusy(false);
    }
  };

  const handleJoinWaitlist = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    if (!dropSlug || !currentSectionStats.code || !token) return;
    setBusy(true);
    setActionError("");
    setWaitlistNotice("");
    try {
      const res = await bookingApi.joinWaitlist(
        {
          dropSlug,
          sectionCode: currentSectionStats.code,
          passengers: [
            {
              name: waitlistName.trim() || user?.name || "Waitlist Applicant",
              age: Number(waitlistAge) || 22,
              preference: "ANY"
            }
          ]
        },
        token
      );
      setWaitlistNotice(
        `Waitlist entry created: PNR ${res.pnr} at queue position #${res.waitlistPosition}.`
      );
      await loadDropAndUnits();
      onBookingActivity?.();
    } catch (err) {
      setActionError(err.message || "Could not join section waitlist.");
    } finally {
      setBusy(false);
    }
  };

  if (!activeDrop) return null;

  return (
    <div className="space-y-6 pb-28 lg:pb-8">
      {/* Top White Context Card */}
      <section className="no-print te-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <button
              type="button"
              onClick={onBackToCatalog}
              className="te-btn-secondary min-h-[38px] px-3 py-1.5"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to All Trains</span>
            </button>

            <h1 className="text-xl font-extrabold text-[#172033] sm:text-2xl">{activeDrop.title}</h1>
            <p className="text-xs font-medium text-[#64748B] sm:text-sm">
              {activeDrop.routeOrVenue}
              {journeyDate ? ` • Journey Date: ${formatReadableDate(journeyDate)}` : ""}
              {activeDrop.scheduleText ? ` • ${activeDrop.scheduleText}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-right">
              <div className="text-[10px] font-medium text-[#64748B]">Live Availability</div>
              <div className="font-mono text-sm font-extrabold text-[#16A34A]">
                {activeDrop.availableCount} / {activeDrop.totalUnits} open
              </div>
            </div>
            <button
              type="button"
              onClick={loadDropAndUnits}
              disabled={loadingUnits}
              aria-label="Refresh drop inventory"
              className="te-btn-secondary px-3.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingUnits ? "animate-spin" : ""}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {/* Helpful Booking Instructions */}
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] px-3.5 py-2 text-[11px] text-[#1D4ED8]">
          <Info className="h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
          <span>
            Target selection: pick up to {desiredPassengerCount} unit(s) (max 6) below, lock a 120s
            atomic hold, and confirm via Demo Payment to issue your printable QR pass.
          </span>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {confirmedResult?.booking && (
            <BookingPass
              booking={confirmedResult.booking}
              pnr={confirmedResult.pnr}
              journeyDate={journeyDate}
              onViewBookings={onViewBookings}
            />
          )}

          <div className="no-print space-y-6">
            <WaitingRoomDemo
              drop={activeDrop}
              token={token}
              isAuthenticated={isAuthenticated}
              socketState={socketState}
              queuePushEvent={queuePushEvent}
              onRequireAuth={onRequireAuth}
              onJoinRoom={onJoinRoom}
            />

            {conflictNotice && (
              <div
                role="alert"
                className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-[#B45309]"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
                <span>{conflictNotice}</span>
              </div>
            )}

            <UnitMap
              drop={activeDrop}
              units={units}
              selectedUnitIds={selectedUnitIds}
              onUnitSelect={handleToggleUnit}
              currentUserId={user?.id || null}
              myHeldUnitIds={myHeldUnitIds}
              myHoldRemainingSeconds={remainingSeconds}
              activeSection={activeSection}
              onSectionChange={setActiveSection}
            />

            <section className="te-card p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-[#7C3AED]" aria-hidden="true" />
                  <h3 className="text-sm font-extrabold text-[#172033]">
                    FIFO Section Waitlist ({currentSectionStats.code || "Section"})
                  </h3>
                </div>
                <span className="text-xs font-medium text-[#64748B]">
                  {currentSectionStats.available === 0
                    ? "Section full — automatic waitlist promotion active"
                    : `${currentSectionStats.available} unit(s) open — select directly above`}
                </span>
              </div>

              {waitlistNotice && (
                <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#15803D]">
                  {waitlistNotice}
                </div>
              )}

              <form onSubmit={handleJoinWaitlist} className="mt-3 flex flex-wrap gap-2">
                <input
                  type="text"
                  required
                  minLength={2}
                  value={waitlistName}
                  onChange={(e) => setWaitlistName(e.target.value)}
                  placeholder="Full Name for Waitlist"
                  aria-label="Waitlist passenger name"
                  className="te-input min-w-[160px] flex-1"
                />
                <input
                  type="number"
                  required
                  min={1}
                  max={120}
                  value={waitlistAge}
                  onChange={(e) => setWaitlistAge(e.target.value)}
                  aria-label="Waitlist passenger age"
                  className="te-input w-20"
                />
                <button
                  type="submit"
                  disabled={busy || currentSectionStats.available > 0}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#DDD6FE] bg-[#F5F3FF] px-4 text-xs font-bold text-[#7C3AED] hover:bg-[#EDE9FE] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {currentSectionStats.available > 0 ? "Units Available" : "Join Section Waitlist"}
                </button>
              </form>
            </section>
          </div>
        </div>

        <div className="lg:col-span-4">
          <CheckoutDrawer
            drop={activeDrop}
            journeyDate={journeyDate}
            selectedUnits={selectedUnits}
            passengers={passengers}
            onChangePassenger={handlePassengerChange}
            onClearSelection={() => setSelectedUnitIds([])}
            activeHold={activeHold}
            remainingSeconds={remainingSeconds}
            paymentMethod={paymentMethod}
            onSelectPaymentMethod={setPaymentMethod}
            simulateFailure={simulateFailure}
            onToggleSimulateFailure={setSimulateFailure}
            busy={busy}
            errorMessage={actionError}
            isAuthenticated={isAuthenticated}
            onRequireAuth={onRequireAuth}
            onAcquireHold={handleAcquireHold}
            onConfirmBooking={handleConfirmBooking}
          />
        </div>
      </div>
    </div>
  );
}
