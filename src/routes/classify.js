const express = require("express");
const { classifyProductSuspects } = require("../services/classifyProductSuspects");
const { applyAutoClassify } = require("../services/applyAutoClassify");

const router = express.Router();

/**
 * Phase 1 — dry-run preview (never writes).
 * Body: { productId } or { sku }
 */
router.post("/preview", async (req, res) => {
  try {
    const productId = req.body?.productId;
    const sku = req.body?.sku;
    const result = await classifyProductSuspects({ productId, sku });
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * Phase 2 — apply decisions.
 * Body: { productId|sku, dryRun?, onlyUnlabeled? }
 * Writes only when APPLY_ENABLED=true and dryRun is not true.
 */
router.post("/apply", async (req, res) => {
  try {
    const productId = req.body?.productId;
    const sku = req.body?.sku;
    const dryRun = req.body?.dryRun === true;
    const onlyUnlabeled = req.body?.onlyUnlabeled !== false;

    const result = await applyAutoClassify({
      productId,
      sku,
      dryRun,
      onlyUnlabeled,
    });

    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
