const mongoose = require("mongoose");
const Suspect = require("../models/Suspect");
const Product = require("../models/Product");
const { classifyProductSuspects } = require("./classifyProductSuspects");
const { DECISIONS } = require("./classifySuspect");

function isApplyEnabled() {
  const raw = String(process.env.APPLY_ENABLED || "false").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes" || raw === "on";
}

async function recountProductSuspectCounts(productId) {
  const oid = new mongoose.Types.ObjectId(productId);
  const counts = await Suspect.aggregate([
    { $match: { productId: oid } },
    {
      $group: {
        _id: null,
        suspectsCount: {
          $sum: { $cond: [{ $eq: ["$isCompetitor", null] }, 1, 0] },
        },
        competitorsCount: {
          $sum: {
            $cond: [
              {
                $and: [{ $eq: ["$isCompetitor", true] }, { $gt: ["$quantity", 0] }],
              },
              1,
              0,
            ],
          },
        },
        nonCompetitorsCount: {
          $sum: { $cond: [{ $eq: ["$isCompetitor", false] }, 1, 0] },
        },
      },
    },
  ]);

  const updateData = {
    suspectsCounts: counts[0]?.suspectsCount || 0,
    competitorsCounts: counts[0]?.competitorsCount || 0,
    nonCompetitorsCounts: counts[0]?.nonCompetitorsCount || 0,
  };

  await Product.updateOne({ _id: oid }, { $set: updateData });
  return updateData;
}

/**
 * Apply classifier decisions + Phase 6 price update.
 * - Never writes "review"
 * - Default onlyUnlabeled=true
 * - Writes only when APPLY_ENABLED and not dryRun
 */
async function applyAutoClassify({
  productId,
  sku,
  dryRun = false,
  onlyUnlabeled = true,
  applyPrice = true,
} = {}) {
  const flagOn = isApplyEnabled();
  const preview = await classifyProductSuspects({ productId, sku });
  if (preview.error) return { error: preview.error };

  if (preview.skipped) {
    return {
      productId: preview.productId,
      sku: preview.sku,
      eligibility: preview.eligibility,
      skipped: true,
      flagEnabled: flagOn,
      dryRun: true,
      wrote: false,
      onlyUnlabeled,
      summary: preview.summary,
      pricing: preview.pricing,
      applySummary: { candidates: 0, skipped: 0, modified: 0, priceUpdated: false, productCounts: null },
      applied: [],
      skippedRows: [],
      message: preview.message || "Product not eligible — nothing applied.",
    };
  }

  const toApply = [];
  const skipped = [];

  for (const item of preview.items) {
    if (
      item.proposedDecision !== DECISIONS.COMPETE &&
      item.proposedDecision !== DECISIONS.DONT_COMPETE
    ) {
      skipped.push({
        legacyItemId: item.legacyItemId,
        reason: "review_or_undecided",
        proposedDecision: item.proposedDecision,
      });
      continue;
    }

    if (onlyUnlabeled && item.currentIsCompetitor != null) {
      skipped.push({
        legacyItemId: item.legacyItemId,
        reason: "already_labeled",
        currentIsCompetitor: item.currentIsCompetitor,
        proposedDecision: item.proposedDecision,
      });
      continue;
    }

    toApply.push({
      legacyItemId: item.legacyItemId,
      isCompetitor: item.proposedDecision === DECISIONS.COMPETE,
      proposedDecision: item.proposedDecision,
      confidence: item.confidence,
      reasons: item.reasons,
      talkTrack: item.talkTrack,
    });
  }

  const wouldWrite = flagOn && !dryRun;
  let modified = 0;
  let counts = null;
  let priceUpdated = false;
  let pricingResult = preview.pricing?.fromProposedCompete || null;

  if (wouldWrite && toApply.length > 0) {
    const now = new Date();
    const ops = toApply.map((row) => ({
      updateOne: {
        filter: {
          productId: new mongoose.Types.ObjectId(preview.productId),
          legacyItemId: row.legacyItemId,
        },
        update: {
          $set: {
            isCompetitor: row.isCompetitor,
            updatedAt: now,
            "metadata.autoClassify": {
              source: "poc_v3",
              decision: row.proposedDecision,
              confidence: row.confidence,
              reasons: row.reasons,
              decidedAt: now,
            },
            "metadata.talkTrack": row.talkTrack || undefined,
          },
        },
      },
    }));

    const result = await Suspect.bulkWrite(ops, { ordered: false });
    modified = result.modifiedCount || 0;
    counts = await recountProductSuspectCounts(preview.productId);
  }

  if (wouldWrite && applyPrice) {
    const after = await classifyProductSuspects({
      productId: preview.productId,
      sku: preview.sku,
    });
    pricingResult = after.pricing?.fromSavedCompete || pricingResult;
    if (pricingResult?.changed) {
      await Product.updateOne(
        { _id: preview.productId },
        {
          $set: {
            price: pricingResult.proposedPrice,
            "metadata.lastPriceAuto": {
              from: pricingResult.currentPrice,
              to: pricingResult.proposedPrice,
              reference: pricingResult.referencePrice,
              at: new Date(),
              steps: pricingResult.steps,
            },
          },
        },
      );
      priceUpdated = true;
    }
  }

  return {
    productId: preview.productId,
    sku: preview.sku,
    flagEnabled: flagOn,
    dryRun: dryRun || !flagOn,
    wrote: wouldWrite,
    onlyUnlabeled,
    summary: preview.summary,
    pricing: {
      preview: preview.pricing,
      applied: pricingResult,
      priceUpdated,
    },
    applySummary: {
      candidates: toApply.length,
      skipped: skipped.length,
      modified,
      priceUpdated,
      productCounts: counts,
    },
    eligibility: preview.eligibility,
    applied: toApply,
    skipped,
    message: !flagOn
      ? "APPLY_ENABLED is off — no writes."
      : dryRun
        ? "dryRun=true — no writes"
        : `Applied ${modified} labels` +
          (priceUpdated
            ? `; price → $${pricingResult.proposedPrice}`
            : pricingResult?.message
              ? `; price unchanged (${pricingResult.message})`
              : ""),
  };
}

module.exports = {
  applyAutoClassify,
  recountProductSuspectCounts,
  isApplyEnabled,
};
