const path = require("node:path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "..", "..", ".env") });
dotenv.config({ path: path.resolve(__dirname, "..", ".env"), override: true });

const { connectDB, disconnectDB, inspectMongoUri, verifyDatabaseConnection } = require("../config/db");
const { seedDatabase } = require("../services/seedService");

async function run() {
  const check = inspectMongoUri(process.env.MONGODB_URI);
  if (!check.valid) {
    console.error(`[TatkalEngine Seed] Aborted: ${check.message}`);
    process.exit(1);
  }

  await connectDB(process.env.MONGODB_URI);
  await verifyDatabaseConnection();
  const summary = await seedDatabase();
  console.log("[TatkalEngine Seed] Complete:", summary);
  await disconnectDB();
}

run().catch(async (err) => {
  console.error("[TatkalEngine Seed] Failed:", err.message);
  await disconnectDB().catch(() => {});
  process.exit(1);
});
