import { useEffect, useRef, useState } from "react";
import { createQueueSocket } from "../services/socket";

/**
 * Maintains ONE authenticated Socket.io client per signed-in session.
 * Subscribes safely to drop room and movie show room updates and cleans up listeners cleanly.
 */
export function useDropSocket({
  token,
  isAuthenticated,
  activeDropSlug,
  activeShowId = "",
  handlers = {}
}) {
  const [socketState, setSocketState] = useState("idle");
  const socketRef = useRef(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!isAuthenticated || !token) {
      setSocketState("idle");
      return undefined;
    }

    const socket = createQueueSocket(token);
    socketRef.current = socket;
    setSocketState("connecting");

    const onConnect = () => {
      setSocketState("connected");
      if (activeDropSlug) {
        socket.emit("queue:join-room", { dropSlug: activeDropSlug });
      }
      if (activeShowId) {
        socket.emit("movie:join-show", { showId: activeShowId });
      }
      handlersRef.current.onReconnect?.();
    };

    const onDisconnect = () => setSocketState("disconnected");
    const onConnectError = () => setSocketState("disconnected");

    const forward = (key) => (payload) => {
      handlersRef.current[key]?.(payload);
    };

    const onQueuePosition = forward("onQueuePosition");
    const onQueueAdmitted = forward("onQueueAdmitted");
    const onQueueExpired = forward("onQueueExpired");
    const onQueueBatchAdmitted = forward("onQueueBatchAdmitted");
    const onInventoryHeld = forward("onInventoryHeld");
    const onInventoryReleased = forward("onInventoryReleased");
    const onInventoryBooked = forward("onInventoryBooked");
    const onHoldExpired = forward("onHoldExpired");
    const onWaitlistPromoted = forward("onWaitlistPromoted");

    const onMovieSeatHeld = forward("onMovieSeatHeld");
    const onMovieSeatBooked = forward("onMovieSeatBooked");
    const onMovieSeatReleased = forward("onMovieSeatReleased");
    const onMovieHoldExpired = forward("onMovieHoldExpired");

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on("queue-position", onQueuePosition);
    socket.on("queue-admitted", onQueueAdmitted);
    socket.on("queue-expired", onQueueExpired);
    socket.on("queue-batch-admitted", onQueueBatchAdmitted);
    socket.on("inventory-held", onInventoryHeld);
    socket.on("inventory-released", onInventoryReleased);
    socket.on("inventory-booked", onInventoryBooked);
    socket.on("hold-expired", onHoldExpired);
    socket.on("waitlist-promoted", onWaitlistPromoted);
    socket.on("movie-seat-held", onMovieSeatHeld);
    socket.on("movie-seat-booked", onMovieSeatBooked);
    socket.on("movie-seat-released", onMovieSeatReleased);
    socket.on("movie-hold-expired", onMovieHoldExpired);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.off("queue-position", onQueuePosition);
      socket.off("queue-admitted", onQueueAdmitted);
      socket.off("queue-expired", onQueueExpired);
      socket.off("queue-batch-admitted", onQueueBatchAdmitted);
      socket.off("inventory-held", onInventoryHeld);
      socket.off("inventory-released", onInventoryReleased);
      socket.off("inventory-booked", onInventoryBooked);
      socket.off("hold-expired", onHoldExpired);
      socket.off("waitlist-promoted", onWaitlistPromoted);
      socket.off("movie-seat-held", onMovieSeatHeld);
      socket.off("movie-seat-booked", onMovieSeatBooked);
      socket.off("movie-seat-released", onMovieSeatReleased);
      socket.off("movie-hold-expired", onMovieHoldExpired);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [isAuthenticated, token]);

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !socket.connected || !activeDropSlug) return undefined;

    socket.emit("queue:join-room", { dropSlug: activeDropSlug });
    return () => {
      if (socket.connected) {
        socket.emit("queue:leave-room", { dropSlug: activeDropSlug });
      }
    };
  }, [activeDropSlug, socketState]);

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !socket.connected || !activeShowId) return undefined;

    socket.emit("movie:join-show", { showId: activeShowId });
    return () => {
      if (socket.connected) {
        socket.emit("movie:leave-show", { showId: activeShowId });
      }
    };
  }, [activeShowId, socketState]);

  return {
    socketState,
    emitJoinRoom: (slug) => {
      if (socketRef.current?.connected && slug) {
        socketRef.current.emit("queue:join-room", { dropSlug: slug });
      }
    },
    emitJoinMovieShow: (showId) => {
      if (socketRef.current?.connected && showId) {
        socketRef.current.emit("movie:join-show", { showId });
      }
    }
  };
}
