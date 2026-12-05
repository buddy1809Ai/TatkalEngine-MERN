const { Server } = require("socket.io");
const DropEvent = require("../models/DropEvent");
const MovieShow = require("../models/MovieShow");
const User = require("../models/User");
const QueueTicket = require("../models/QueueTicket");
const { verifyAuthToken } = require("../utils/jwt");
const { extractBearerToken } = require("../middleware/authMiddleware");
const { formatQueueSnapshot } = require("../services/queueService");
const { buildCorsOriginOption } = require("../utils/corsOrigins");

function initSocketServer(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: buildCorsOriginOption(process.env.CLIENT_URL),
      methods: ["GET", "POST"],
      credentials: true
    }
  });

  // Authenticate every socket handshake via JWT
  io.use(async (socket, next) => {
    try {
      const authToken =
        socket.handshake.auth?.token ||
        extractBearerToken(socket.handshake.headers?.authorization);

      if (!authToken) {
        return next(new Error("Authentication required for real-time queue connection."));
      }

      const payload = verifyAuthToken(authToken);
      const user = await User.findById(payload.sub).select("_id name");
      if (!user) {
        return next(new Error("Authenticated user not found."));
      }

      socket.user = {
        id: String(user._id),
        _id: user._id,
        name: user.name
      };
      return next();
    } catch {
      return next(new Error("Invalid or expired socket authentication token."));
    }
  });

  io.on("connection", (socket) => {
    socket.data.joinedDropIds = new Set();
    socket.data.joinedShowIds = new Set();
    socket.join(`user:${socket.user.id}`);

    socket.on("queue:join-room", async (payload, ack) => {
      try {
        const dropSlug = String(payload?.dropSlug || "").trim().toLowerCase();
        if (!dropSlug) {
          if (typeof ack === "function") ack({ ok: false, message: "dropSlug is required." });
          return;
        }

        const drop = await DropEvent.findOne({ slug: dropSlug }).lean();
        if (!drop) {
          if (typeof ack === "function") ack({ ok: false, message: "Drop not found." });
          return;
        }

        const dropIdStr = String(drop._id);
        const dropRoom = `drop:${dropIdStr}`;
        const userRoom = `drop:${dropIdStr}:user:${socket.user.id}`;

        // Leave prior drop rooms cleanly so switching drops doesn't leak old broadcasts
        for (const prevId of socket.data.joinedDropIds) {
          if (prevId !== dropIdStr) {
            socket.leave(`drop:${prevId}`);
            socket.leave(`drop:${prevId}:user:${socket.user.id}`);
            socket.data.joinedDropIds.delete(prevId);
          }
        }

        if (!socket.data.joinedDropIds.has(dropIdStr)) {
          await socket.join(dropRoom);
          await socket.join(userRoom);
          socket.data.joinedDropIds.add(dropIdStr);
        }

        const ticket = await QueueTicket.findOne({
          dropId: drop._id,
          userId: socket.user._id,
          status: { $in: ["WAITING", "ADMITTED"] }
        }).lean();

        if (ticket) {
          const snapshot = await formatQueueSnapshot(drop, ticket);
          if (snapshot.status === "WAITING") {
            socket.emit("queue-position", {
              dropSlug: drop.slug,
              tokenNumber: snapshot.tokenNumber,
              position: snapshot.position,
              peopleAhead: snapshot.peopleAhead,
              status: "WAITING"
            });
          } else if (snapshot.status === "ADMITTED") {
            socket.emit("queue-admitted", {
              dropSlug: drop.slug,
              tokenNumber: snapshot.tokenNumber,
              status: "ADMITTED",
              admittedAt: snapshot.admittedAt,
              expiresAt: snapshot.expiresAt
            });
          }
        }

        if (typeof ack === "function") ack({ ok: true, dropSlug: drop.slug });
      } catch (err) {
        if (typeof ack === "function") ack({ ok: false, message: "Could not join queue room." });
      }
    });

    socket.on("queue:leave-room", async (payload, ack) => {
      try {
        const dropSlug = String(payload?.dropSlug || "").trim().toLowerCase();
        const drop = dropSlug ? await DropEvent.findOne({ slug: dropSlug }).select("_id").lean() : null;

        if (drop) {
          const dropIdStr = String(drop._id);
          await socket.leave(`drop:${dropIdStr}`);
          await socket.leave(`drop:${dropIdStr}:user:${socket.user.id}`);
          socket.data.joinedDropIds.delete(dropIdStr);
        }

        if (typeof ack === "function") ack({ ok: true });
      } catch {
        if (typeof ack === "function") ack({ ok: false });
      }
    });

    socket.on("movie:join-show", async (payload, ack) => {
      try {
        const showId = String(payload?.showId || "").trim();
        if (!showId || !/^[a-f\d]{24}$/i.test(showId)) {
          if (typeof ack === "function") ack({ ok: false, message: "Valid showId is required." });
          return;
        }

        const show = await MovieShow.findById(showId).select("_id showCode").lean();
        if (!show) {
          if (typeof ack === "function") ack({ ok: false, message: "Show not found." });
          return;
        }

        const showIdStr = String(show._id);
        for (const prevShowId of socket.data.joinedShowIds) {
          if (prevShowId !== showIdStr) {
            socket.leave(`movie-show:${prevShowId}`);
            socket.data.joinedShowIds.delete(prevShowId);
          }
        }

        if (!socket.data.joinedShowIds.has(showIdStr)) {
          await socket.join(`movie-show:${showIdStr}`);
          socket.data.joinedShowIds.add(showIdStr);
        }

        if (typeof ack === "function") ack({ ok: true, showId: showIdStr, showCode: show.showCode });
      } catch {
        if (typeof ack === "function") ack({ ok: false, message: "Could not join show room." });
      }
    });

    socket.on("movie:leave-show", async (payload, ack) => {
      try {
        const showId = String(payload?.showId || "").trim();
        if (showId) {
          await socket.leave(`movie-show:${showId}`);
          socket.data.joinedShowIds.delete(showId);
        }
        if (typeof ack === "function") ack({ ok: true });
      } catch {
        if (typeof ack === "function") ack({ ok: false });
      }
    });

    socket.on("disconnect", () => {
      socket.data.joinedDropIds.clear();
      socket.data.joinedShowIds.clear();
    });
  });

  return io;
}

module.exports = { initSocketServer };
