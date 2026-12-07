const Product = require("../models/Product");
const Suspect = require("../models/Suspect");
const { recountProductSuspectCounts } = require("./applyAutoClassify");
const { classifySuspect } = require("./classifySuspect");
const { evaluateProductEligibility } = require("./productEligibility");
const { SEARCH_FLOOR_FACTOR } = require("./cheapTitleFilter");
const { DEMO_IMAGES, demoImage } = require("./demoImages");
const { clearPhotoMemoryCache } = require("./photoVerify");

const SHARED_IDS = {
  mpn: "26550-4HB0C, 26550 4HB0C, 265504HB0C",
  oem: "265504HB0C",
  interchange: "265504HB0C",
  hollander: "HO1165155",
  upc: "012345678905",
  ean: "5901234123457",
  epid: "25012345678",
};

const DEMO_PRODUCTS = [
  {
    sku: "POC-NEW-001",
    title: "FOR 14-17 INFINITI Q50 REAR RIGHT OUTER TAIL LIGHT (NEW)",
    brand: "Infiniti",
    condition: "NEW",
    price: 81.48,
    floorPrice: 37.7,
    ceilingPrice: 125.35,
    imageUrl: DEMO_IMAGES.productNew,
    imageUrls: [DEMO_IMAGES.productNew],
    ...SHARED_IDS,
  },
  {
    sku: "POC-USED-001",
    title: "FOR 14-17 INFINITI Q50 REAR RIGHT OUTER TAIL LIGHT (USED)",
    brand: "Infiniti",
    condition: "USED",
    price: 54.99,
    floorPrice: 24.0,
    ceilingPrice: 89.0,
    imageUrl: DEMO_IMAGES.productUsed,
    imageUrls: [DEMO_IMAGES.productUsed],
    ...SHARED_IDS,
  },
  {
    sku: "POC-SKIP-001",
    title: "Generic product with no identifiers (eligibility skip)",
    brand: "Unknown",
    condition: "NEW",
    price: 40,
    floorPrice: 20,
    ceilingPrice: 60,
    imageUrl: DEMO_IMAGES.productSkip,
    imageUrls: [DEMO_IMAGES.productSkip],
    mpn: "",
    oem: "",
    ipn: "",
    interchange: "",
    hollander: "",
    upc: "",
    ean: "",
    epid: "",
  },
];

function primaryMpn(product) {
  const raw = String(product.mpn || product.oem || "TESTMPN");
  const token =
    raw
      .split(",")[0]
      .replace(/[^a-zA-Z0-9]/g, "")
      .toUpperCase() || "TESTMPN";
  return token.length >= 4 ? token : `${token}0000`.slice(0, 8);
}

function money(n) {
  return Math.round(Number(n) * 100) / 100;
}

function baseSeller(username = "poc_seller") {
  return { username, feedbackScore: 100, feedbackPercentage: "99.0" };
}

/**
 * Full proposal coverage: cheap filter + all ID families + pricing pool.
 */
function buildRuleCoverageSuspects(product, stamp = Date.now()) {
  const sku = product.sku;
  const brand = product.brand || "ACME";
  const cond = String(product.condition || "NEW").toUpperCase() === "USED" ? "USED" : "NEW";
  const oppositeCond = cond === "USED" ? "NEW" : "USED";
  const mpn = primaryMpn(product);

  const ourPrice = Number(product.price) || 50;
  const floor = Number(product.floorPrice);
  const ceiling = Number(product.ceilingPrice);
  const lo =
    Number.isFinite(floor) && floor > 0
      ? floor * SEARCH_FLOOR_FACTOR
      : ourPrice * SEARCH_FLOOR_FACTOR;
  const hi = Number.isFinite(ceiling) && ceiling > 0 ? ceiling : ourPrice * 1.5;

  const inBand = money(ourPrice);
  const below = money(Math.max(0.5, lo * 0.5));
  const above = money(hi * 1.25);

  // Pricing demo: one outlier cheap Compete + two clustered Competes
  const outlierCompete = money(Math.max(lo + 1, ourPrice * 0.55));
  const refCompete = money(ourPrice * 0.98);
  const midCompete = money(ourPrice * 1.02);

  const rows = [
    // --- Compete / ID families (Phase 4) ---
    {
      legacyItemId: `cov-compete-${sku}-${stamp}`,
      title: `[COMPETE · MPN] ${mpn} matching ${cond} RIGHT light`,
      brand,
      condition: cond,
      price: refCompete,
      shippingCost: 0,
      totalPrice: refCompete,
      mpn,
      oem: mpn,
      quantity: 2,
      imageUrl: demoImage('compete', cond),
      metadata: {
        expect: "compete",
        talkTrack: "Phase 4: typed MPN/OEM match → Compete (pricing pool)",
      },
    },
    {
      legacyItemId: `cov-interchange-${sku}-${stamp}`,
      title: `[COMPETE · interchange] Compatible RIGHT listing`,
      brand: "AftermarketBrand",
      condition: cond,
      price: midCompete,
      shippingCost: 0,
      totalPrice: midCompete,
      mpn: "DIFFERENTBRANDMPN9999",
      interchange: mpn,
      quantity: 1,
      imageUrl: demoImage('interchange', cond),
      metadata: {
        expect: "compete",
        talkTrack: "Phase 4: our MPN ↔ seller interchange → Compete",
      },
    },
    {
      legacyItemId: `cov-hollander-${sku}-${stamp}`,
      title: `[COMPETE · Hollander] Salvage interchange RIGHT`,
      brand,
      condition: cond,
      price: outlierCompete,
      shippingCost: 0,
      totalPrice: outlierCompete,
      hollander: product.hollander,
      quantity: 3,
      imageUrl: demoImage('hollander', cond),
      metadata: {
        expect: "compete",
        talkTrack: "Phase 4: Hollander family match → Compete (likely 15% outlier)",
      },
    },
    {
      legacyItemId: `cov-upc-${sku}-${stamp}`,
      title: `[COMPETE · UPC] GTIN barcode match RIGHT`,
      brand,
      condition: cond,
      price: money(ourPrice * 0.99),
      shippingCost: 5,
      totalPrice: money(ourPrice * 0.99 + 5),
      upc: product.upc,
      quantity: 1,
      imageUrl: demoImage('upc', cond),
      metadata: {
        expect: "compete",
        talkTrack: "Phase 4: UPC/GTIN family match → Compete (total = item+ship)",
      },
    },
    {
      legacyItemId: `cov-ean-${sku}-${stamp}`,
      title: `[COMPETE · EAN] European GTIN match RIGHT`,
      brand,
      condition: cond,
      price: money(ourPrice * 1.01),
      shippingCost: 0,
      totalPrice: money(ourPrice * 1.01),
      ean: product.ean,
      quantity: 1,
      imageUrl: demoImage('ean', cond),
      metadata: {
        expect: "compete",
        talkTrack: "Phase 4: EAN/GTIN family match → Compete",
      },
    },
    {
      legacyItemId: `cov-epid-${sku}-${stamp}`,
      title: `[COMPETE · ePID] eBay product ID match RIGHT`,
      brand,
      condition: cond,
      price: money(ourPrice * 1.0),
      shippingCost: 0,
      totalPrice: money(ourPrice * 1.0),
      epid: product.epid,
      quantity: 1,
      imageUrl: demoImage('epid', cond),
      metadata: {
        expect: "compete",
        talkTrack: "Phase 4: ePID family match → Compete",
      },
    },

    // --- Phase 7 photo (ID match first; mock verdicts when PHOTO_ENABLED) ---
    {
      legacyItemId: `cov-photo-ok-${sku}-${stamp}`,
      title: `[PHOTO · ok] ${mpn} clean part photo RIGHT`,
      brand,
      condition: cond,
      price: money(ourPrice * 0.97),
      totalPrice: money(ourPrice * 0.97),
      mpn,
      quantity: 1,
      imageUrl: demoImage('photoOk', cond),
      metadata: {
        expect: "compete",
        talkTrack:
          "Phase 7: mock forces ok_new → Compete; live = Gemini judges image",
        demoPhoto: { v: "ok_new", c: 0.92 },
      },
    },
    {
      legacyItemId: `cov-photo-used-${sku}-${stamp}`,
      title: `[PHOTO · used-look] ${mpn} worn part photo RIGHT`,
      brand,
      condition: cond,
      price: money(ourPrice * 0.96),
      totalPrice: money(ourPrice * 0.96),
      mpn,
      quantity: 1,
      imageUrl: demoImage('photoUsed', cond),
      metadata: {
        // Seed checks matching only (no photo). Mock: NEW→Don't, USED→Compete
        expect: "compete",
        talkTrack:
          cond === "NEW"
            ? "Phase 7: mock ok_used on NEW → Don't; live = Gemini judges image"
            : "Phase 7: mock ok_used on USED → Compete; live = Gemini judges image",
        demoPhoto: { v: "ok_used", c: 0.91 },
      },
    },
    {
      legacyItemId: `cov-photo-reject-${sku}-${stamp}`,
      title: `[PHOTO · reject] ${mpn} reject-case photo RIGHT`,
      brand,
      condition: cond,
      price: money(ourPrice * 0.95),
      totalPrice: money(ourPrice * 0.95),
      mpn,
      quantity: 1,
      imageUrl: demoImage('photoReject', cond),
      metadata: {
        expect: "compete",
        talkTrack: "Phase 7: mock reject → Don't; live = Gemini judges image",
        demoPhoto: { v: "reject", c: 0.93 },
      },
    },
    {
      legacyItemId: `cov-photo-lowconf-${sku}-${stamp}`,
      title: `[PHOTO · low-conf] ${mpn} unclear photo RIGHT`,
      brand,
      condition: cond,
      price: money(ourPrice * 0.94),
      totalPrice: money(ourPrice * 0.94),
      mpn,
      quantity: 1,
      imageUrl: demoImage('photoLow', cond),
      metadata: {
        expect: "compete",
        talkTrack: "Phase 7: mock low conf → Review; live = Gemini judges image",
        demoPhoto: { v: "ok_new", c: 0.55 },
      },
    },

    // --- Cheap filter rejects (Phase 3) ---
    {
      legacyItemId: `cov-cond-${sku}-${stamp}`,
      title: `[DONT · cheap condition] ${mpn} listed as ${oppositeCond}`,
      brand,
      condition: oppositeCond,
      price: inBand,
      totalPrice: inBand,
      mpn,
      imageUrl: demoImage('condition', cond),
      metadata: {
        expect: "dont_compete",
        talkTrack: `Phase 3: ${cond} path rejects ${oppositeCond} → Don't`,
      },
    },
    {
      legacyItemId: `cov-side-${sku}-${stamp}`,
      title: `[DONT · cheap side] Tail light LEFT outer assembly`,
      brand,
      condition: cond,
      price: inBand,
      totalPrice: inBand,
      mpn,
      imageUrl: demoImage('side', cond),
      metadata: {
        expect: "dont_compete",
        talkTrack: "Phase 3: opposite side RIGHT vs LEFT → Don't",
      },
    },
    {
      legacyItemId: `cov-kit-${sku}-${stamp}`,
      title: `[DONT · cheap kit] Tail light kit set pair both sides`,
      brand,
      condition: cond,
      price: inBand,
      totalPrice: inBand,
      mpn,
      imageUrl: demoImage('kit', cond),
      metadata: {
        expect: "dont_compete",
        talkTrack: "Phase 3: single part vs kit/set/pair → Don't",
      },
    },
    {
      legacyItemId: `cov-junk-${sku}-${stamp}`,
      title: `[DONT · cheap junk] Tail light cracked for parts as-is not working`,
      brand,
      condition: cond,
      price: inBand,
      totalPrice: inBand,
      mpn,
      imageUrl: demoImage('junk', cond),
      metadata: {
        expect: "dont_compete",
        talkTrack: "Phase 3: for-parts / cracked / as-is title → Don't",
      },
    },
    {
      legacyItemId: `cov-own-${sku}-${stamp}`,
      title: `[DONT · cheap own-seller] ${mpn} our store listing`,
      brand,
      condition: cond,
      price: inBand,
      totalPrice: inBand,
      mpn,
      imageUrl: demoImage('own', cond),
      seller: baseSeller("aes_official"),
      metadata: {
        expect: "dont_compete",
        talkTrack: "Phase 3: own connected seller → Don't",
      },
    },
    {
      legacyItemId: `cov-loc-${sku}-${stamp}`,
      title: `[DONT · cheap location] ${mpn} overseas listing`,
      brand,
      condition: cond,
      price: inBand,
      totalPrice: inBand,
      mpn,
      itemLocation: "CN",
      imageUrl: demoImage('loc', cond),
      metadata: {
        expect: "dont_compete",
        talkTrack: "Phase 3: location not United States → Don't",
      },
    },
    {
      legacyItemId: `cov-auction-${sku}-${stamp}`,
      title: `[DONT · cheap auction] ${mpn} auction listing`,
      brand,
      condition: cond,
      price: inBand,
      totalPrice: inBand,
      mpn,
      buyingFormat: "AUCTION",
      imageUrl: demoImage('auction', cond),
      metadata: {
        expect: "dont_compete",
        talkTrack: "Phase 3: not fixed-price → Don't",
      },
    },
    {
      legacyItemId: `cov-low-${sku}-${stamp}`,
      title: `[DONT · cheap price-low] Unrelated cheap listing`,
      brand: "OtherBrandLow",
      condition: cond,
      price: below,
      totalPrice: below,
      imageUrl: demoImage('low', cond),
      metadata: {
        expect: "dont_compete",
        talkTrack: "Phase 3: total below 80% floor band → Don't",
      },
    },
    {
      legacyItemId: `cov-high-${sku}-${stamp}`,
      title: `[DONT · cheap price-high] Unrelated expensive listing`,
      brand: "OtherBrandHigh",
      condition: cond,
      price: above,
      totalPrice: above,
      imageUrl: demoImage('high', cond),
      metadata: {
        expect: "dont_compete",
        talkTrack: "Phase 3: total above ceiling → Don't",
      },
    },

    // --- Matching outcomes ---
    {
      legacyItemId: `cov-nomatch-${sku}-${stamp}`,
      title: `[DONT · ids no match] Different part number listing`,
      brand,
      condition: cond,
      price: inBand,
      totalPrice: inBand,
      mpn: "ZZZ9999NOMATCH",
      oem: "ZZZ9999NOMATCH",
      imageUrl: demoImage('nomatch', cond),
      metadata: {
        expect: "dont_compete",
        talkTrack: "Phase 4: IDs both sides, no match → Don't",
      },
    },
    {
      legacyItemId: `cov-review-${sku}-${stamp}`,
      title: `[REVIEW · no-id] Similar looking part without identifiers`,
      brand,
      condition: cond,
      price: inBand,
      totalPrice: inBand,
      imageUrl: demoImage('review', cond),
      metadata: {
        expect: "review",
        talkTrack: "Phase 4: no seller identifiers → Review",
      },
    },
  ];

  if (cond === "USED") {
    rows.push({
      legacyItemId: `cov-forparts-${sku}-${stamp}`,
      title: `[DONT · cheap for-parts cond] ${mpn} used for parts`,
      brand,
      condition: "FOR_PARTS_OR_NOT_WORKING",
      price: inBand,
      totalPrice: inBand,
      mpn,
      imageUrl: demoImage('forparts', cond),
      metadata: {
        expect: "dont_compete",
        talkTrack: "Phase 3 USED path: for-parts condition → Don't",
      },
    });
  }

  return rows;
}

async function upsertDemoProducts() {
  const products = [];
  for (const spec of DEMO_PRODUCTS) {
    const product = await Product.findOneAndUpdate(
      { sku: spec.sku },
      { $set: spec },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    products.push(product);
  }
  return products;
}

async function replaceSuspectsForProduct(product, stamp) {
  const eligibility = evaluateProductEligibility(product);
  await Suspect.deleteMany({ productId: product._id });

  if (!eligibility.eligible) {
    const counts = await recountProductSuspectCounts(product._id);
    return {
      sku: product.sku,
      condition: product.condition,
      eligibility,
      counts,
      suspects: [],
    };
  }

  const rows = buildRuleCoverageSuspects(product, stamp);
  const inserted = [];

  for (const r of rows) {
    const doc = await Suspect.create({
      productId: product._id,
      legacyItemId: r.legacyItemId,
      title: r.title,
      brand: r.brand || "",
      condition: r.condition,
      price: r.price,
      shippingCost: r.shippingCost || 0,
      totalPrice: r.totalPrice ?? r.price,
      mpn: r.mpn ?? null,
      oem: r.oem ?? null,
      interchange: r.interchange ?? null,
      hollander: r.hollander ?? null,
      upc: r.upc ?? null,
      ean: r.ean ?? null,
      epid: r.epid ?? null,
      imageUrl: r.imageUrl || null,
      imageUrls: r.imageUrl ? [r.imageUrl] : [],
      itemLocation: r.itemLocation || "US",
      buyingFormat: r.buyingFormat || "FIXED_PRICE",
      quantity: r.quantity ?? 1,
      isCompetitor: null,
      metadata: r.metadata || {},
      seller: r.seller || baseSeller(),
    });

    const proposed = classifySuspect(product, doc.toObject());
    inserted.push({
      legacyItemId: doc.legacyItemId,
      expect: r.metadata?.expect,
      proposed: proposed.decision,
      match: r.metadata?.expect === proposed.decision,
      stage: proposed.stage,
      talkTrack: r.metadata?.talkTrack,
      explanations: proposed.explanations,
    });
  }

  const counts = await recountProductSuspectCounts(product._id);
  return {
    sku: product.sku,
    condition: product.condition,
    eligibility,
    counts,
    suspects: inserted,
  };
}

async function resetAndAddUnlabeledSuspects() {
  clearPhotoMemoryCache();
  const products = await upsertDemoProducts();
  const keepSkus = DEMO_PRODUCTS.map((p) => p.sku);
  await Product.deleteMany({ sku: { $nin: keepSkus } });
  await Suspect.deleteMany({});

  const stamp = Date.now();
  const coverage = [];
  for (const p of products) {
    coverage.push(await replaceSuspectsForProduct(p, stamp));
  }

  const withSuspects = coverage.filter((c) => c.suspects.length);
  const summary = coverage.map((c) => ({
    sku: c.sku,
    condition: c.condition,
    eligible: c.eligibility?.eligible !== false,
    path: c.eligibility?.path,
    total: c.suspects.length,
    unlabeled: c.suspects.length,
    ruleHits: c.suspects.map((s) => ({
      expect: s.expect,
      proposed: s.proposed,
      ok: s.match,
      stage: s.stage,
    })),
  }));

  const allOk = withSuspects.every((c) => c.suspects.every((s) => s.match));
  const failed = withSuspects.flatMap((c) =>
    c.suspects.filter((s) => !s.match).map((s) => ({ sku: c.sku, ...s })),
  );

  return {
    resetModified: "all_suspects_replaced",
    added: coverage.reduce((n, c) => n + c.suspects.length, 0),
    products: summary,
    coverageOk: allOk,
    failed,
    message: allOk
      ? "Full proposal coverage loaded (IDs + cheap filter + pricing pool). All unlabeled."
      : "Coverage loaded with mismatches — see failed[].",
    detail: coverage,
  };
}

async function unlabelAllSuspects() {
  const result = await Suspect.updateMany({}, { $set: { isCompetitor: null } });
  const products = await Product.find().select("_id").lean();
  for (const p of products) {
    await recountProductSuspectCounts(p._id);
  }
  return {
    modified: result.modifiedCount || 0,
    message: "All suspects unmarked (isCompetitor=null).",
  };
}

module.exports = {
  DEMO_PRODUCTS,
  buildRuleCoverageSuspects,
  upsertDemoProducts,
  resetAndAddUnlabeledSuspects,
  unlabelAllSuspects,
};
