/**
 * Reset all suspects to isCompetitor=null and add extra unlabeled suspects.
 *   npm run reset-suspects
 */
const { connectDb, disconnectDb } = require("./db");
const { resetAndAddUnlabeledSuspects } = require("./services/demoData");

(async () => {
  await connectDb();
  const result = await resetAndAddUnlabeledSuspects();
  if (result.error) {
    console.error(result.error);
    process.exitCode = 1;
  } else {
    console.log(JSON.stringify(result, null, 2));
  }
  await disconnectDb();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
