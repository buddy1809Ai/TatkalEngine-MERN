import { useState, useEffect, useCallback, useRef } from "react";
import { Users, CheckCircle2, RefreshCw, LogOut, Clock } from "lucide-react";
import * as queueApi from "../../services/queueApi";

export default function WaitingRoomDemo({
  drop,
  token,
  isAuthenticated,
  socketState = "idle",
  queuePushEvent = null,
  onRequireAuth,
  onJoinRoom
}) {
  const [ticket, setTicket] = useState(null);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const lastEventIdRef = useRef("");

  const dropSlug = drop?.slug || "";

  const refreshAuthoritativeStatus = useCallback(
    async (slug) => {
      if (!slug || !token) return;
      try {
        const res = await queueApi.getQueueStatus(slug, token);
        setTicket(res);
        setErrorMessage("");
      } catch (err) {
        if (err.status === 404) {
          setTicket(null);
        } else if (err.status === 410) {
          setTicket({
            dropSlug: slug,
            status: "EXPIRED",
            tokenNumber: null,
            position: null,
            peopleAhead: null
          });
          setStatusMessage(err.message);
        } else {
          setErrorMessage(err.message || "Could not sync queue status.");
        }
      }
    },
    [token]
  );

  useEffect(() => {
    setStatusMessage("");
    setErrorMessage("");
    if (!isAuthenticated || !dropSlug) {
      setTicket(null);
      return;
    }
    refreshAuthoritativeStatus(dropSlug);
  }, [isAuthenticated, dropSlug, refreshAuthoritativeStatus]);

  useEffect(() => {
    if (!isAuthenticated || !dropSlug || ticket?.status !== "WAITING" || socketState === "connected") {
      return undefined;
    }
    const pollTimer = setInterval(() => {
      refreshAuthoritativeStatus(dropSlug);
    }, 4000);
    return () => clearInterval(pollTimer);
  }, [isAuthenticated, dropSlug, ticket?.status, socketState, refreshAuthoritativeStatus]);

  useEffect(() => {
    if (!queuePushEvent || queuePushEvent.dropSlug !== dropSlug) return;
    if (queuePushEvent.eventId && queuePushEvent.eventId === lastEventIdRef.current) return;
    if (queuePushEvent.eventId) lastEventIdRef.current = queuePushEvent.eventId;

    if (queuePushEvent.type === "queue-position") {
      setTicket((prev) => ({ ...(prev || {}), ...queuePushEvent.payload }));
    } else if (queuePushEvent.type === "queue-admitted") {
      setTicket((prev) => ({
        ...(prev || {}),
        ...queuePushEvent.payload,
        position: 0,
        peopleAhead: 0,
        estimatedWaitSeconds: 0
      }));
      setStatusMessage("You have been admitted from the FIFO waiting room.");
    } else if (queuePushEvent.type === "queue-expired") {
      setTicket((prev) => {
        if (prev?.status === "WAITING") return prev;
        return {
          ...(prev || {}),
          status: "EXPIRED",
          position: null,
          peopleAhead: null
        };
      });
      setStatusMessage("Your admission window expired. Join the queue again for a new token.");
    } else if (queuePushEvent.type === "queue-batch-admitted") {
      refreshAuthoritativeStatus(dropSlug);
    }
  }, [queuePushEvent, dropSlug, refreshAuthoritativeStatus]);

  const handleJoin = async () => {
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    if (!dropSlug || !token) return;

    setBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const res = await queueApi.joinQueue(dropSlug, token);
      setTicket(res);
      onJoinRoom?.(dropSlug);
      setStatusMessage(
        res.created ? "Joined FIFO Waiting Room." : "Returned your active waiting room token."
      );
    } catch (err) {
      setErrorMessage(err.message || "Could not join waiting room.");
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    if (!dropSlug || !token) return;
    setBusy(true);
    setErrorMessage("");
    try {
      const res = await queueApi.leaveQueue(dropSlug, token);
      setTicket((prev) => ({ ...(prev || {}), status: res.status, position: null, peopleAhead: null }));
      setStatusMessage("Left the virtual waiting queue.");
    } catch (err) {
      setErrorMessage(err.message || "Could not leave waiting queue.");
    } finally {
      setBusy(false);
    }
  };

  const progressPct =
    ticket?.status === "ADMITTED"
      ? 100
      : ticket?.status === "WAITING" && ticket?.position
      ? Math.max(15, Math.min(92, Math.round((1 / Math.max(1, ticket.position)) * 90)))
      : 0;

  return (
    <section className="te-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
            <Users className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-[#172033] sm:text-base">
              FIFO Virtual Waiting Room
            </h2>
            <p className="text-xs text-[#64748B]">
              {ticket?.status === "WAITING"
                ? "You're in the queue. We'll admit your batch automatically in order."
                : ticket?.status === "ADMITTED"
                ? "Admitted — select available berths or seats below before your window closes."
                : drop?.rushModeActive
                ? "High-rush queue active for fair first-in-first-out admission."
                : "Optional virtual waiting room for fair sequential admission."}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
            socketState === "connected"
              ? "border-emerald-200 bg-emerald-50 text-[#15803D]"
              : "border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              socketState === "connected" ? "bg-[#16A34A]" : "bg-[#94A3B8]"
            }`}
          />
          <span>{socketState === "connected" ? "Live Queue Sync" : "Queue Standby"}</span>
        </span>
      </div>

      {isAuthenticated && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="text-[11px] font-medium text-[#64748B]">Queue Status</div>
              <div
                className={`mt-1 text-sm font-extrabold ${
                  ticket?.status === "ADMITTED"
                    ? "text-[#16A34A]"
                    : ticket?.status === "WAITING"
                    ? "text-[#2563EB]"
                    : "text-[#172033]"
                }`}
              >
                {ticket?.status || "NOT JOINED"}
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="text-[11px] font-medium text-[#64748B]">Token Number</div>
              <div className="mt-1 font-mono text-sm font-extrabold text-[#172033]">
                {ticket?.tokenNumber ? `#${ticket.tokenNumber}` : "—"}
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="text-[11px] font-medium text-[#64748B]">Position</div>
              <div className="mt-1 font-mono text-sm font-extrabold text-[#2563EB]">
                {ticket?.status === "ADMITTED" ? "ADMITTED" : ticket?.position ?? "—"}
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="text-[11px] font-medium text-[#64748B]">
                {ticket?.status === "WAITING" && ticket?.estimatedWaitSeconds ? "Est. Wait" : "People Ahead"}
              </div>
              <div className="mt-1 font-mono text-sm font-extrabold text-[#172033]">
                {ticket?.status === "WAITING" && Number.isFinite(ticket?.estimatedWaitSeconds)
                  ? `~${ticket.estimatedWaitSeconds}s (${ticket.peopleAhead ?? 0} ahead)`
                  : ticket?.peopleAhead ?? "—"}
              </div>
            </div>
          </div>

          {(ticket?.status === "WAITING" || ticket?.status === "ADMITTED") && (
            <div className="space-y-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    ticket.status === "ADMITTED"
                      ? "bg-[#16A34A]"
                      : "animate-pulse bg-[#2563EB]"
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              {ticket.status === "ADMITTED" && ticket.expiresAt && (
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#15803D]">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    Admission window active until {new Date(ticket.expiresAt).toLocaleTimeString()}
                  </span>
                </div>
              )}
            </div>
          )}

          {statusMessage && (
            <div
              className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                ticket?.status === "EXPIRED" || statusMessage.toLowerCase().includes("expired")
                  ? "border-amber-200 bg-amber-50 text-[#B45309]"
                  : "border-emerald-200 bg-emerald-50 text-[#15803D]"
              }`}
            >
              {statusMessage}
            </div>
          )}
          {errorMessage && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]">
              {errorMessage}
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={
            busy ||
            !dropSlug ||
            ticket?.status === "WAITING" ||
            ticket?.status === "ADMITTED"
          }
          onClick={handleJoin}
          className="te-btn-primary"
        >
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{busy ? "Updating..." : isAuthenticated ? "Join Waiting Room" : "Sign In to Join Queue"}</span>
        </button>

        {isAuthenticated && (
          <button
            type="button"
            disabled={busy || !dropSlug}
            onClick={() => refreshAuthoritativeStatus(dropSlug)}
            className="te-btn-secondary"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh Status</span>
          </button>
        )}

        {isAuthenticated && ticket?.status === "WAITING" && (
          <button
            type="button"
            disabled={busy}
            onClick={handleLeave}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-[#DC2626] hover:bg-red-100 disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Leave Queue</span>
          </button>
        )}
      </div>
    </section>
  );
}
