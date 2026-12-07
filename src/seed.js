/**
 * Seeds NEW + USED demo products with full rule-coverage suspects.
 *   node src/seed.js
 */
const { connectDb, disconnectDb } = require("./db");
const { resetAndAddUnlabeledSuspects } = require("./services/demoData");

async function seed() {
  await connectDb();
  const result = await resetAndAddUnlabeledSuspects();
  console.log(JSON.stringify(result, null, 2));
  if (!result.coverageOk) process.exitCode = 1;
  await disconnectDb();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
