const path = require("node:path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "..", "..", ".env") });
dotenv.config({ path: path.resolve(__dirname, "..", ".env"), override: true });

const { connectDB, disconnectDB, inspectMongoUri } = require("../config/db");
const { cleanupLegacyDemoDrops, seedDatabase } = require("../services/seedService");

async function main() {
  const uriCheck = inspectMongoUri(process.env.MONGODB_URI);
  if (!uriCheck.valid) {
    console.error(`[TatkalEngine Cleanup] ${uriCheck.message}`);
    process.exit(1);
  }

  const includeLegacyBookings = process.argv.includes("--demo-force");

  try {
    await connectDB(process.env.MONGODB_URI);
    const cleanup = await cleanupLegacyDemoDrops({ includeLegacyBookings });
    const seed = await seedDatabase();
    console.log(
      "[TatkalEngine Cleanup] Completed cleanly:",
      JSON.stringify({ cleanup, seed }, null, 2)
    );
  } finally {
    await disconnectDB();
  }
}

main().catch((err) => {
  console.error("[TatkalEngine Cleanup] Failed:", err.message);
  process.exit(1);
});
