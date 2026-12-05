const { getDatabaseStatus } = require("../config/db");

/**
 * Fails fast with 503 Service Unavailable for database-dependent routes
 * whenever MongoDB is not actively connected.
 */
function requireDatabase(req, res, next) {
  const dbStatus = getDatabaseStatus();
  if (!dbStatus.connected) {
    return res.status(503).json({
      success: false,
      code: "DATABASE_UNAVAILABLE",
      message:
        "Service temporarily unavailable because the MongoDB database is disconnected. Please verify database configuration and retry.",
      database: {
        connected: false,
        status: dbStatus.status
      }
    });
  }
  return next();
}

module.exports = requireDatabase;
