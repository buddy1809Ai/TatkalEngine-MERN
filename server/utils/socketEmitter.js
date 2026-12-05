/**
 * Broadcasts strictly redacted, public inventory/queue lifecycle events to a specific drop room.
 * Never includes JWTs, holdTokens, userIds, payment credentials, or private passenger data.
 */
function emitInventoryDropEvent(
  io,
  dropId,
  eventName,
  { dropSlug, unitCode = null, sectionCode = "", status }
) {
  if (!io || !dropId || !dropSlug) return;

  io.to(`drop:${String(dropId)}`).emit(eventName, {
    dropSlug: String(dropSlug),
    unitCode: unitCode ? String(unitCode) : null,
    sectionCode: String(sectionCode || ""),
    status: String(status || ""),
    timestamp: new Date().toISOString()
  });
}

module.exports = { emitInventoryDropEvent };
