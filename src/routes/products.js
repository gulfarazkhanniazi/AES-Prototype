const express = require("express");
const Product = require("../models/Product");
const Suspect = require("../models/Suspect");
const { recountProductSuspectCounts } = require("../services/applyAutoClassify");

const router = express.Router();

router.get("/", async (_req, res) => {
  const items = await Product.find().sort({ createdAt: -1 }).lean();
  res.json({ success: true, data: items });
});

router.post("/", async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.sku) {
      return res.status(400).json({ success: false, message: "sku is required" });
    }
    const imageUrl = body.imageUrl ? String(body.imageUrl).trim() : null;
    const imageUrls = Array.isArray(body.imageUrls)
      ? body.imageUrls.map((u) => String(u).trim()).filter(Boolean)
      : imageUrl
        ? [imageUrl]
        : [];
    const product = await Product.create({
      sku: String(body.sku).trim(),
      title: body.title || "",
      brand: body.brand || "",
      condition: body.condition || "NEW",
      price: Number(body.price) || 0,
      floorPrice: body.floorPrice != null ? Number(body.floorPrice) : null,
      ceilingPrice: body.ceilingPrice != null ? Number(body.ceilingPrice) : null,
      mpn: body.mpn || "",
      oem: body.oem || "",
      ipn: body.ipn || "",
      imageUrl,
      imageUrls,
    });
    res.status(201).json({ success: true, data: product });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ success: false, message: "sku already exists" });
    }
    res.status(500).json({ success: false, message: err.message });
  }
});

// More specific routes before /:idOrSku
router.get("/:id/suspects", async (req, res) => {
  const product = await findProduct(req.params.id);
  if (!product) {
    return res.status(404).json({ success: false, message: "Product not found" });
  }
  const items = await Suspect.find({ productId: product._id }).sort({ createdAt: -1 }).lean();
  res.json({ success: true, data: items });
});

router.post("/:id/suspects", async (req, res) => {
  try {
    const product = await findProduct(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const rows = Array.isArray(req.body) ? req.body : [req.body];
    const created = [];
    for (const row of rows) {
      if (!row?.legacyItemId || !row?.title || row?.price == null) {
        return res.status(400).json({
          success: false,
          message: "Each suspect needs legacyItemId, title, and price",
        });
      }
      const imageUrl = row.imageUrl ? String(row.imageUrl).trim() : null;
      const imageUrls = Array.isArray(row.imageUrls)
        ? row.imageUrls.map((u) => String(u).trim()).filter(Boolean)
        : imageUrl
          ? [imageUrl]
          : [];
      const doc = await Suspect.findOneAndUpdate(
        { legacyItemId: String(row.legacyItemId).trim() },
        {
          $set: {
            productId: product._id,
            legacyItemId: String(row.legacyItemId).trim(),
            title: row.title,
            brand: row.brand || "",
            condition: row.condition || "NEW",
            price: Number(row.price),
            totalPrice: Number(row.totalPrice != null ? row.totalPrice : row.price),
            mpn: row.mpn ?? null,
            oem: row.oem ?? null,
            ipn: row.ipn ?? null,
            shortDescription: row.shortDescription ?? null,
            quantity: row.quantity != null ? Number(row.quantity) : 1,
            imageUrl,
            imageUrls,
            isCompetitor: row.isCompetitor === undefined ? null : row.isCompetitor,
            seller: row.seller || {
              username: "poc_seller",
              feedbackScore: 100,
              feedbackPercentage: "99.0",
            },
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
      created.push(doc);
    }

    await recountProductSuspectCounts(product._id);
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get("/:idOrSku", async (req, res) => {
  const key = req.params.idOrSku;
  let product = null;
  if (key.match(/^[a-f\d]{24}$/i)) {
    product = await Product.findById(key).lean();
  }
  if (!product) {
    product = await Product.findOne({ sku: key }).lean();
  }
  if (!product) {
    return res.status(404).json({ success: false, message: "Product not found" });
  }
  res.json({ success: true, data: product });
});

async function findProduct(idOrSku) {
  if (idOrSku.match(/^[a-f\d]{24}$/i)) {
    const byId = await Product.findById(idOrSku);
    if (byId) return byId;
  }
  return Product.findOne({ sku: idOrSku });
}

module.exports = router;
