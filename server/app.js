const express = require("express");
const cors = require("cors");
const { getDatabaseStatus } = require("./config/db");
const { buildCorsOriginOption } = require("./utils/corsOrigins");
const { getCatalogHealthMetadata } = require("./services/movieCatalogService");
const requireDatabase = require("./middleware/requireDatabase");
const { notFoundHandler, errorHandler } = require("./middleware/errorHandler");
const authRoutes = require("./routes/authRoutes");
const dropRoutes = require("./routes/dropRoutes");
const queueRoutes = require("./routes/queueRoutes");
const bookingRoutes = require("./routes/bookingRoutes");
const labRoutes = require("./routes/labRoutes");
const movieRoutes = require("./routes/movieRoutes");

/**
 * Builds and configures the Express application without starting a network listener.
 * This allows automated test suites to test HTTP routes safely in isolation.
 */
function createApp() {
  const app = express();

  // Trust first reverse-proxy hop (Railway / Render) so rate limiting uses client IP accurately
  app.set("trust proxy", 1);

  app.use(
    cors({
      origin: buildCorsOriginOption(process.env.CLIENT_URL),
      credentials: true
    })
  );
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (req, res) => {
    const database = getDatabaseStatus();
    const io = req.app.get("io") || null;
    const connectedClients =
      typeof io?.engine?.clientsCount === "number" ? io.engine.clientsCount : 0;
    const movieCatalog = getCatalogHealthMetadata();

    res.status(200).json({
      success: true,
      app: "TatkalEngine",
      status: database.connected ? "ok" : "degraded",
      ready: Boolean(database.connected),
      api: {
        status: "up"
      },
      database,
      socket: {
        initialized: Boolean(io),
        status: io ? "active" : "standby",
        connectedClients
      },
      movieCatalog,
      timestamp: new Date().toISOString()
    });
  });

  app.use("/api/auth", requireDatabase, authRoutes);
  app.use("/api/drops", requireDatabase, dropRoutes);
  app.use("/api/queue", requireDatabase, queueRoutes);
  app.use("/api/bookings", requireDatabase, bookingRoutes);
  app.use("/api/lab", requireDatabase, labRoutes);
  app.use("/api/movies", requireDatabase, movieRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
