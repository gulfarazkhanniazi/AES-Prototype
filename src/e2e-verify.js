/**
 * Full POC verification: wipe demo data, insert products/suspects, hit every API.
 *   node src/e2e-verify.js
 */
const { connectDb, disconnectDb } = require("./db");
const Product = require("./models/Product");
const Suspect = require("./models/Suspect");
const { recountProductSuspectCounts } = require("./services/applyAutoClassify");
const { classifyProductSuspects } = require("./services/classifyProductSuspects");
const { applyAutoClassify } = require("./services/applyAutoClassify");

const BASE = `http://127.0.0.1:${process.env.PORT || 5050}`;

async function http(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function main() {
  const results = [];
  const pass = (name) => {
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  };

  console.log("Connecting DB…");
  await connectDb();

  // Clean previous POC skus
  const old = await Product.find({
    sku: { $in: ["POC-TAIL-LIGHT-001", "POC-FILTER-002", "POC-API-CREATED"] },
  }).lean();
  const oldIds = old.map((p) => p._id);
  if (oldIds.length) {
    await Suspect.deleteMany({ productId: { $in: oldIds } });
    await Product.deleteMany({ _id: { $in: oldIds } });
  }
  await Suspect.deleteMany({ legacyItemId: /^poc-/ });
  pass("cleanup old POC data");

  // Insert product 1 + 3 suspects directly
  const p1 = await Product.create({
    sku: "POC-TAIL-LIGHT-001",
    title: "INFINITI Q50 REAR RIGHT OUTER TAIL LIGHT",
    brand: "Infiniti",
    condition: "NEW",
    price: 81.48,
    floorPrice: 37.7,
    ceilingPrice: 125.35,
    mpn: "26550-4HB0C, 265504HB0C",
    oem: "265504HB0C",
  });

  const stamp = Date.now();
  await Suspect.insertMany([
    {
      productId: p1._id,
      legacyItemId: `poc-compete-${stamp}`,
      title: "265504HB0C Aftermarket Tail Light Compatible",
      brand: "Infiniti",
      condition: "NEW",
      price: 79.99,
      totalPrice: 79.99,
      mpn: "265504HB0C",
      quantity: 1,
      isCompetitor: null,
    },
    {
      productId: p1._id,
      legacyItemId: `poc-used-${stamp}`,
      title: "265504HB0C Used Tail Light",
      brand: "Infiniti",
      condition: "USED",
      price: 40,
      totalPrice: 40,
      mpn: "265504HB0C",
      quantity: 1,
      isCompetitor: null,
    },
    {
      productId: p1._id,
      legacyItemId: `poc-junk-${stamp}`,
      title: "Random Phone Case Unrelated",
      brand: "OtherBrand",
      condition: "NEW",
      price: 2,
      totalPrice: 2,
      mpn: null,
      quantity: 1,
      isCompetitor: null,
    },
  ]);
  await recountProductSuspectCounts(p1._id);
  pass("insert product POC-TAIL-LIGHT-001 + 3 suspects");

  // Second product
  const p2 = await Product.create({
    sku: "POC-FILTER-002",
    title: "Cabin Air Filter AF1068",
    brand: "ACME",
    condition: "NEW",
    price: 25,
    floorPrice: 10,
    ceilingPrice: 40,
    mpn: "AF1068",
  });
  await Suspect.create({
    productId: p2._id,
    legacyItemId: `poc-filter-compete-${stamp}`,
    title: "AF1068 Cabin Filter Compatible",
    brand: "ACME",
    condition: "NEW",
    price: 22,
    totalPrice: 22,
    mpn: "AF1068",
    quantity: 1,
    isCompetitor: null,
  });
  await recountProductSuspectCounts(p2._id);
  pass("insert product POC-FILTER-002 + 1 suspect");

  // Service-level classify
  const preview1 = await classifyProductSuspects({ sku: "POC-TAIL-LIGHT-001" });
  assert(!preview1.error, preview1.error);
  assert(preview1.summary.total === 3, `expected 3 suspects got ${preview1.summary.total}`);
  assert(preview1.summary.compete >= 1, "expected at least 1 compete");
  assert(preview1.summary.dont_compete >= 2, "expected at least 2 dont_compete");
  pass(
    `service preview: compete=${preview1.summary.compete} dont=${preview1.summary.dont_compete} review=${preview1.summary.review}`,
  );

  // Dry-run apply (flag off)
  const dry = await applyAutoClassify({
    sku: "POC-TAIL-LIGHT-001",
    dryRun: true,
    onlyUnlabeled: true,
  });
  assert(dry.wrote === false, "dry-run should not write");
  assert(dry.applySummary.candidates === 3, "all 3 should be candidates");
  pass("service apply dry-run (no writes)");

  // Real apply via service with env override for this process
  process.env.APPLY_ENABLED = "true";
  const applied = await applyAutoClassify({
    sku: "POC-TAIL-LIGHT-001",
    dryRun: false,
    onlyUnlabeled: true,
  });
  assert(applied.wrote === true, "should write when APPLY_ENABLED");
  assert(applied.applySummary.modified >= 1, "should modify suspects");
  const after = await Suspect.find({ productId: p1._id }).lean();
  const labeled = after.filter((s) => s.isCompetitor === true || s.isCompetitor === false);
  assert(labeled.length === 3, `expected 3 labeled got ${labeled.length}`);
  pass(`service apply write: modified=${applied.applySummary.modified}, labeled=${labeled.length}`);

  // Second apply should skip already labeled
  const again = await applyAutoClassify({
    sku: "POC-TAIL-LIGHT-001",
    dryRun: false,
    onlyUnlabeled: true,
  });
  assert(again.applySummary.candidates === 0, "should skip labeled");
  assert(again.applySummary.skipped === 3, "3 skipped as already_labeled");
  pass("onlyUnlabeled skip works");

  await disconnectDb();

  // HTTP API tests (server must be running)
  console.log("\nHTTP checks against", BASE);
  const health = await http("GET", "/health");
  assert(health.status === 200 && health.json.success, "health failed");
  pass("GET /health");

  const list = await http("GET", "/products");
  assert(list.status === 200 && Array.isArray(list.json.data), "list products failed");
  assert(list.json.data.length >= 2, "expected >=2 products");
  pass(`GET /products (${list.json.data.length})`);

  const one = await http("GET", "/products/POC-TAIL-LIGHT-001");
  assert(one.status === 200 && one.json.data?.sku === "POC-TAIL-LIGHT-001", "get product failed");
  pass("GET /products/:sku");

  const suspects = await http("GET", "/products/POC-TAIL-LIGHT-001/suspects");
  assert(suspects.status === 200 && suspects.json.data.length === 3, "list suspects failed");
  pass(`GET /products/:sku/suspects (${suspects.json.data.length})`);

  const created = await http("POST", "/products", {
    sku: "POC-API-CREATED",
    title: "API created product",
    brand: "Test",
    condition: "NEW",
    price: 15,
    floorPrice: 5,
    ceilingPrice: 30,
    mpn: "API1234",
  });
  assert(created.status === 201 || created.status === 409, "create product failed");
  pass("POST /products");

  const addSuspect = await http("POST", "/products/POC-API-CREATED/suspects", {
    legacyItemId: `poc-api-suspect-${stamp}`,
    title: "API1234 Compatible Part",
    price: 14,
    condition: "NEW",
    brand: "Test",
    mpn: "API1234",
  });
  assert(addSuspect.status === 201, `add suspect failed: ${JSON.stringify(addSuspect.json)}`);
  pass("POST /products/:sku/suspects");

  const prevHttp = await http("POST", "/classify/preview", { sku: "POC-FILTER-002" });
  assert(prevHttp.status === 200 && prevHttp.json.success, "preview http failed");
  assert(prevHttp.json.data.summary.compete >= 1, "filter preview should compete");
  pass("POST /classify/preview");

  const applyHttp = await http("POST", "/classify/apply", {
    sku: "POC-FILTER-002",
    dryRun: true,
  });
  assert(applyHttp.status === 200 && applyHttp.json.success, "apply http failed");
  pass("POST /classify/apply dryRun");

  console.log("\n=== ALL CHECKS PASSED ===");
  console.log(results.map((r) => `✓ ${r.name}`).join("\n"));
}

main().catch(async (err) => {
  console.error("\nFAILED:", err.message || err);
  try {
    await disconnectDb();
  } catch (_) {}
  process.exit(1);
});
