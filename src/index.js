// DB module loads Testing/.env only and blocks AES / DigitalOcean URIs.
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const { connectDb } = require("./db");
const productsRouter = require("./routes/products");
const classifyRouter = require("./routes/classify");
const demoRouter = require("./routes/demo");

const app = express();
const PORT = Number(process.env.PORT) || 5050;

app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.get("/health", (_req, res) => {
  res.json({
    success: true,
    service: "repricer-classify-poc",
    db: mongoose.connection?.name || null,
    host: mongoose.connection?.host || null,
    applyEnabled: String(process.env.APPLY_ENABLED || "false"),
    photoEnabled: String(process.env.PHOTO_ENABLED || "false"),
    photoMode: String(process.env.PHOTO_MODE || "mock"),
    photoProvider: String(process.env.PHOTO_PROVIDER || "gemini"),
  });
});

app.use("/products", productsRouter);
app.use("/classify", classifyRouter);
app.use("/demo", demoRouter);

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ success: false, message: err?.message || "Internal error" });
});

async function main() {
  const conn = await connectDb();
  console.log(`Mongo connected: db=${conn.name}`);

  const server = app.listen(PORT, () => {
    console.log(`POC API listening on http://localhost:${PORT}`);
    console.log(`Health:  GET  http://localhost:${PORT}/health`);
    console.log(`Preview: POST http://localhost:${PORT}/classify/preview`);
    console.log(`Apply:   POST http://localhost:${PORT}/classify/apply`);
  });

  server.on("error", (err) => {
    if (err && err.code === "EADDRINUSE") {
      console.error(
        `Port ${PORT} is already in use. Stop the other process, then run npm run dev again.`,
      );
      process.exit(1);
    }
    throw err;
  });
}

main().catch((err) => {
  console.error("Failed to start:", err.message || err);
  process.exit(1);
});
