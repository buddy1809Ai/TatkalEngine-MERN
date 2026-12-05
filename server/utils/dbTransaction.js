const mongoose = require("mongoose");

let cachedClientRef = null;
let cachedSupportsTx = null;

mongoose.connection.on("disconnected", () => {
  cachedClientRef = null;
  cachedSupportsTx = null;
});

mongoose.connection.on("close", () => {
  cachedClientRef = null;
  cachedSupportsTx = null;
});

/**
 * Checks whether the active MongoDB topology supports multi-document ACID transactions.
 * Result is memoized per active MongoDB client to avoid redundant admin hello RPC calls.
 */
async function supportsMultiDocTransactions() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    cachedClientRef = null;
    cachedSupportsTx = null;
    return false;
  }

  const activeClient = mongoose.connection.getClient ? mongoose.connection.getClient() : mongoose.connection.db;
  if (cachedClientRef === activeClient && cachedSupportsTx !== null) {
    return cachedSupportsTx;
  }

  try {
    const info = await mongoose.connection.db.admin().command({ hello: 1 });
    const supported = Boolean(info && (info.setName || info.msg === "isdbgrid"));
    cachedClientRef = activeClient;
    cachedSupportsTx = supported;
    return supported;
  } catch {
    return false;
  }
}

/**
 * Runs work inside a Mongoose ClientSession transaction when connected to a Replica Set.
 * On standalone MongoDB (such as local single-node dev/test servers), passes session = null
 * so callers rely cleanly on conditional atomic updates and deterministic compensation.
 */
async function runWithOptionalTransaction(workFn) {
  const canUseTransactions = await supportsMultiDocTransactions();
  if (!canUseTransactions) {
    const result = await workFn(null, { usedTransaction: false });
    return { result, usedTransaction: false };
  }

  const session = await mongoose.startSession();
  try {
    let txResult;
    await session.withTransaction(async () => {
      txResult = await workFn(session, { usedTransaction: true });
    });
    return { result: txResult, usedTransaction: true };
  } finally {
    await session.endSession();
  }
}

module.exports = {
  supportsMultiDocTransactions,
  runWithOptionalTransaction
};
