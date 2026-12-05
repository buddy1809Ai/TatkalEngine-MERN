const path = require("node:path");
const http = require("node:http");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "..", ".env") });
dotenv.config({ path: path.resolve(__dirname, ".env"), override: true });

const { createApp } = require("./app");
const { connectDB, disconnectDB, inspectMongoUri, verifyDatabaseConnection } = require("./config/db");
const { initSocketServer } = require("./sockets/socketServer");
const { parseAllowedOrigins } = require("./utils/corsOrigins");
const { startQueueProcessor, stopQueueProcessor } = require("./services/queueService");
const { startHoldSweeper, stopHoldSweeper } = require("./services/holdExpiryService");
const { warmInitialCatalog } = require("./services/movieCatalogService");

async function startServer() {
  const port = Number(process.env.PORT || 5000);
  const host = process.env.HOST || "0.0.0.0";
  const app = createApp();
  const server = http.createServer(app);
  const io = initSocketServer(server);
  app.set("io", io);

  const uriCheck = inspectMongoUri(process.env.MONGODB_URI);
  if (!uriCheck.valid) {
    console.error(`[TatkalEngine] Database configuration error: ${uriCheck.message}`);
  } else {
    try {
      await connectDB(process.env.MONGODB_URI);
      await verifyDatabaseConnection();
      console.log("[TatkalEngine] MongoDB connected cleanly.");
      startQueueProcessor(() => app.get("io"));
      startHoldSweeper(() => app.get("io"));
      setImmediate(() => {
        warmInitialCatalog().catch(() => {});
      });
    } catch (err) {
      console.error("[TatkalEngine] MongoDB connection failed:", err.message);
    }
  }

  await new Promise((resolve) => {
    server.listen(port, host, resolve);
  });

  const allowedOrigins = parseAllowedOrigins();
  console.log(`[TatkalEngine] CORS allowed origins (${allowedOrigins.length}): ${allowedOrigins.join(", ")}`);
  console.log(`[TatkalEngine] Server + Socket.io listening on http://${host}:${port}`);

  async function shutdown(signal) {
    console.log(`\n[TatkalEngine] Received ${signal}. Closing server gracefully...`);
    stopQueueProcessor();
    stopHoldSweeper();
    io.close();
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await disconnectDB();
    process.exit(0);
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  return { app, server, io };
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error("[TatkalEngine] Fatal startup error:", err.message);
    process.exit(1);
  });
}

module.exports = { startServer };
