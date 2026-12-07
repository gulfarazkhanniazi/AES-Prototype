const express = require("express");
const {
  resetAndAddUnlabeledSuspects,
  unlabelAllSuspects,
} = require("../services/demoData");

const router = express.Router();

/** Reset labels to null + add fresh unlabeled suspects */
router.post("/reset-suspects", async (_req, res) => {
  try {
    const result = await resetAndAddUnlabeledSuspects();
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/** Only clear labels — keep existing suspect rows */
router.post("/unlabel-all", async (_req, res) => {
  try {
    const result = await unlabelAllSuspects();
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
