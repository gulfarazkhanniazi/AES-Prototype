const path = require("path");
const mongoose = require("mongoose");

// Always load Testing/.env only — never AES-Backend/.env or parent envs by accident.
require("dotenv").config({
  path: path.join(__dirname, "..", ".env"),
  override: true,
});

/** Allowed Atlas POC only */
const ALLOWED_HOST_FRAGMENT = "cluster0.rjapafk.mongodb.net";
const ALLOWED_DB_NAME = "repricer-poc";

const BLOCKED_URI_PATTERNS = [
  /digitalocean/i,
  /aes-db-mongodb/i,
  /doadmin/i,
  /aes-stg/i,
  /aes-sandbox/i,
  /AES-Backend/i,
];

function assertPocUriOnly(uri) {
  const raw = String(uri || "").trim();
  if (!raw) {
    throw new Error("MONGODB_URI is missing in Testing/.env");
  }

  for (const re of BLOCKED_URI_PATTERNS) {
    if (re.test(raw)) {
      throw new Error(
        `Blocked connection string (${re}). Testing POC must use Atlas ${ALLOWED_HOST_FRAGMENT} / DB ${ALLOWED_DB_NAME} only — not AES or DigitalOcean.`,
      );
    }
  }

  if (!raw.toLowerCase().includes(ALLOWED_HOST_FRAGMENT.toLowerCase())) {
    throw new Error(
      `MONGODB_URI host must be ${ALLOWED_HOST_FRAGMENT}. Refusing other clusters.`,
    );
  }

  // mongodb+srv://user:pass@host/dbname?...
  let dbName = "";
  try {
    const withoutProtocol = raw.replace(/^mongodb\+srv:\/\//i, "https://");
    const parsed = new URL(withoutProtocol);
    dbName = (parsed.pathname || "").replace(/^\//, "").split("?")[0];
  } catch (_) {
    throw new Error("MONGODB_URI could not be parsed");
  }

  if (dbName !== ALLOWED_DB_NAME) {
    throw new Error(
      `MONGODB_URI database must be "${ALLOWED_DB_NAME}" (got "${dbName || "(empty)"}").`,
    );
  }

  return raw;
}

async function connectDb() {
  const uri = assertPocUriOnly(process.env.MONGODB_URI);

  mongoose.set("strictQuery", false);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 20000,
  });

  if (mongoose.connection.name !== ALLOWED_DB_NAME) {
    await mongoose.disconnect();
    throw new Error(
      `Connected DB was "${mongoose.connection.name}" — expected "${ALLOWED_DB_NAME}". Disconnecting.`,
    );
  }

  const host = String(mongoose.connection.host || "");
  if (!host.toLowerCase().includes("rjapafk.mongodb.net")) {
    await mongoose.disconnect();
    throw new Error(`Connected host "${host}" is not Atlas Cluster0. Disconnecting.`);
  }

  return mongoose.connection;
}

async function disconnectDb() {
  await mongoose.disconnect();
}

module.exports = {
  connectDb,
  disconnectDb,
  ALLOWED_HOST_FRAGMENT,
  ALLOWED_DB_NAME,
  assertPocUriOnly,
};
