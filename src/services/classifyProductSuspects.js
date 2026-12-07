const mongoose = require("mongoose");
const Product = require("../models/Product");
const Suspect = require("../models/Suspect");
const {
  classifySuspect,
  humanLabelFromIsCompetitor,
  DECISIONS,
} = require("./classifySuspect");
const { evaluateProductEligibility } = require("./productEligibility");
const { proposePrice } = require("./pricing");
const {
  applyPhotoToCompeteResult,
  isPhotoEnabled,
  photoMode,
  photoProvider,
} = require("./photoVerify");

async function loadProduct({ productId, sku }) {
  if (productId) {
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return { error: "Invalid productId" };
    }
    const product = await Product.findById(productId).lean();
    if (!product) return { error: "Product not found" };
    return { product };
  }
  if (sku) {
    const product = await Product.findOne({ sku: String(sku).trim() }).lean();
    if (!product) return { error: "Product not found" };
    return { product };
  }
  return { error: "productId or sku is required" };
}

function emptySummary() {
  return {
    total: 0,
    compete: 0,
    dont_compete: 0,
    review: 0,
    unlabeled: 0,
    agreeWithHuman: 0,
    disagreeWithHuman: 0,
    cheapFilterRejects: 0,
    photoChecks: 0,
  };
}

/**
 * Pipeline: eligibility → cheap+match → photo (Compete only) → pricing.
 */
async function classifyProductSuspects({ productId, sku, ourSellers = [] } = {}) {
  const loaded = await loadProduct({ productId, sku });
  if (loaded.error) return { error: loaded.error };

  const { product } = loaded;
  const eligibility = evaluateProductEligibility(product);

  if (!eligibility.eligible) {
    return {
      productId: String(product._id),
      sku: product.sku || null,
      eligibility,
      skipped: true,
      summary: emptySummary(),
      items: [],
      pricing: null,
      photo: {
        enabled: isPhotoEnabled(),
        mode: photoMode(),
        provider: photoProvider(),
      },
      message: eligibility.message,
      product: {
        title: product.title,
        brand: product.brand,
        condition: product.condition,
        price: product.price,
        floorPrice: product.floorPrice,
        ceilingPrice: product.ceilingPrice,
        mpn: product.mpn,
        path: eligibility.path,
      },
    };
  }

  const suspects = await Suspect.find({ productId: product._id }).lean();
  const summary = emptySummary();
  summary.total = suspects.length;

  const items = [];
  for (const suspect of suspects) {
    let proposed = classifySuspect(product, suspect, { ourSellers });
    proposed = await applyPhotoToCompeteResult(product, suspect, proposed);

    if (proposed.stage === "photo" || proposed.photo?.v) {
      summary.photoChecks += 1;
    }

    const currentLabel = humanLabelFromIsCompetitor(suspect.isCompetitor);

    if (proposed.decision === DECISIONS.COMPETE) summary.compete += 1;
    else if (proposed.decision === DECISIONS.DONT_COMPETE) summary.dont_compete += 1;
    else summary.review += 1;

    if (proposed.stage === "cheap_filter") summary.cheapFilterRejects += 1;

    let agreement = "unlabeled";
    if (currentLabel == null) summary.unlabeled += 1;
    else if (currentLabel === proposed.decision) {
      agreement = "agree";
      summary.agreeWithHuman += 1;
    } else if (proposed.decision === DECISIONS.REVIEW) {
      agreement = "review_vs_labeled";
    } else {
      agreement = "disagree";
      summary.disagreeWithHuman += 1;
    }

    // Persist usable photo cache only (skip near-zero confidence poison)
    const photoC = Number(proposed.photo?.c);
    const photoOkToCache =
      proposed.photo?.v &&
      proposed.photo?.imageUrl &&
      !proposed.photo?.cached &&
      Number.isFinite(photoC) &&
      photoC >= 0.15;
    if (photoOkToCache) {
      await Suspect.updateOne(
        { _id: suspect._id },
        {
          $set: {
            "metadata.photoVerify": {
              imageUrl: proposed.photo.imageUrl,
              v: proposed.photo.v,
              c: proposed.photo.c,
              source: proposed.photo.source,
              at: new Date(),
            },
          },
        },
      );
    }

    items.push({
      legacyItemId: suspect.legacyItemId,
      title: suspect.title,
      price: suspect.price,
      shippingCost: suspect.shippingCost || 0,
      totalPrice: suspect.totalPrice,
      condition: suspect.condition,
      brand: suspect.brand,
      quantity: suspect.quantity ?? 1,
      imageUrl: suspect.imageUrl || suspect.metadata?.imageUrl || null,
      itemLocation: suspect.itemLocation || "US",
      buyingFormat: suspect.buyingFormat || "FIXED_PRICE",
      currentIsCompetitor: suspect.isCompetitor ?? null,
      currentLabel,
      proposedDecision: proposed.decision,
      confidence: proposed.confidence,
      reasons: proposed.reasons,
      explanations: proposed.explanations || [],
      stage: proposed.stage || null,
      matches: proposed.matches || [],
      photo: proposed.photo || null,
      talkTrack: suspect.metadata?.talkTrack || null,
      demoRule: suspect.metadata?.demoRule || null,
      expect: suspect.metadata?.expect || null,
      agreement,
    });
  }

  const pricingProposed = proposePrice(product, items, { mode: "proposed" });
  const pricingSaved = proposePrice(product, items, { mode: "saved" });

  return {
    productId: String(product._id),
    sku: product.sku || null,
    eligibility,
    skipped: false,
    photo: {
      enabled: isPhotoEnabled(),
      mode: photoMode(),
      provider: photoProvider(),
    },
    product: {
      title: product.title,
      brand: product.brand,
      condition: product.condition,
      price: product.price,
      floorPrice: product.floorPrice,
      ceilingPrice: product.ceilingPrice,
      mpn: product.mpn,
      hollander: product.hollander,
      upc: product.upc,
      ean: product.ean,
      epid: product.epid,
      path: eligibility.path,
      identifiersPresent: eligibility.identifiersPresent,
    },
    summary,
    items,
    pricing: {
      fromProposedCompete: pricingProposed,
      fromSavedCompete: pricingSaved,
    },
  };
}

module.exports = {
  classifyProductSuspects,
  loadProduct,
};
