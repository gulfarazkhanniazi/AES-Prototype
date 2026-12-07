const { conditionPath } = require("./productEligibility");
const { normalizeStoredCondition } = require("./mpnNormalize");

/** Proposal §5.2 search price band: 80% of floor → ceiling */
const SEARCH_FLOOR_FACTOR = 0.8;

const DEFAULT_OUR_SELLERS = ["aes_official", "our_store", "aes_parts"];

const KIT_RE =
  /\b(kit|set|pair|both\s+sides|2\s*pcs|2pc|two[\s-]?piece|multi[\s-]?piece|lh\s*&\s*rh|left\s*&\s*right)\b/i;

const JUNK_TITLE_RE =
  /\b(for\s*parts|not\s*working|does\s*not\s*work|cracked|broken|missing|as[\s-]?is|salvage\s+only|core\s+only|damaged|smashed)\b/i;

const SIDE_PAIRS = [
  ["left", "right"],
  ["lh", "rh"],
  ["l\\.h\\.?", "r\\.h\\.?"],
  ["driver", "passenger"],
  ["front", "rear"],
];

function titleOf(entity) {
  return String(entity?.title || "");
}

function hasKitWording(text) {
  return KIT_RE.test(text || "");
}

function hasSideToken(text, tokenPattern) {
  return new RegExp(`\\b${tokenPattern}\\b`, "i").test(text || "");
}

function oppositeSideConflict(ourTitle, theirTitle) {
  const a = ourTitle || "";
  const b = theirTitle || "";
  for (const [x, y] of SIDE_PAIRS) {
    const aX = hasSideToken(a, x);
    const aY = hasSideToken(a, y);
    const bX = hasSideToken(b, x);
    const bY = hasSideToken(b, y);
    if (aX && !aY && bY && !bX) return `${x}_vs_${y}`;
    if (aY && !aX && bX && !bY) return `${y}_vs_${x}`;
  }
  return null;
}

function suspectTotalPrice(suspect) {
  const total = Number(suspect?.totalPrice);
  if (Number.isFinite(total) && total > 0) return total;
  const price = Number(suspect?.price) || 0;
  const ship = Number(suspect?.shippingCost) || 0;
  const sum = price + ship;
  return Number.isFinite(sum) && sum > 0 ? sum : Number.isFinite(price) ? price : null;
}

function resolveOurSellers(extra = []) {
  const fromEnv = String(process.env.OUR_SELLERS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set([...DEFAULT_OUR_SELLERS, ...fromEnv, ...extra].map((s) => s.toLowerCase()))];
}

function priceBandReject(product, price, reasons) {
  if (price == null) return false;
  const floor = Number(product?.floorPrice);
  const ceiling = Number(product?.ceilingPrice);
  const ourPrice = Number(product?.price);

  let lo = null;
  let hi = null;
  if (Number.isFinite(floor) && floor > 0) lo = floor * SEARCH_FLOOR_FACTOR;
  else if (Number.isFinite(ourPrice) && ourPrice > 0) lo = ourPrice * SEARCH_FLOOR_FACTOR;
  if (Number.isFinite(ceiling) && ceiling > 0) hi = ceiling;
  else if (Number.isFinite(ourPrice) && ourPrice > 0) hi = ourPrice * 1.5;

  if (lo != null && price < lo) {
    reasons.push(`cheap_price_below_band:${price}<${lo.toFixed(2)}`);
    return true;
  }
  if (hi != null && price > hi) {
    reasons.push(`cheap_price_above_band:${price}>${hi.toFixed(2)}`);
    return true;
  }
  return false;
}

/**
 * Phase 3 — complete cheap filter (proposal §5.2 + §6).
 * Fail → Don't Compete (obvious junk before matching).
 */
function cheapTitleFilter(product, suspect, { ourSellers = [] } = {}) {
  const reasons = [];
  const title = titleOf(suspect);
  const ourTitle = titleOf(product);
  const path = conditionPath(product);

  // Own sellers
  const seller = String(suspect?.seller?.username || "").trim();
  const blocked = resolveOurSellers(ourSellers);
  if (seller && blocked.includes(seller.toLowerCase())) {
    reasons.push(`cheap_own_seller:${seller}`);
    return { pass: false, reasons, stage: "cheap_filter" };
  }

  // Location: United States only
  const location = String(suspect?.itemLocation || suspect?.location || "US").trim();
  if (location && !/^(us|usa|united\s*states)$/i.test(location)) {
    reasons.push(`cheap_location_not_us:${location}`);
    return { pass: false, reasons, stage: "cheap_filter" };
  }

  // Buying option: Fixed price only
  const buying = String(suspect?.buyingFormat || "FIXED_PRICE").trim().toUpperCase();
  if (buying && buying !== "FIXED_PRICE" && buying !== "FIXED" && buying !== "BUY_IT_NOW") {
    reasons.push(`cheap_not_fixed_price:${buying}`);
    return { pass: false, reasons, stage: "cheap_filter" };
  }

  // Kit / set / pair mismatch
  const ourKit = hasKitWording(ourTitle);
  const theirKit = hasKitWording(title);
  if (ourKit !== theirKit) {
    reasons.push(
      ourKit
        ? "cheap_kit_mismatch:ours_kit_theirs_single"
        : "cheap_kit_mismatch:ours_single_theirs_kit",
    );
    return { pass: false, reasons, stage: "cheap_filter" };
  }

  // Opposite side / position
  const side = oppositeSideConflict(ourTitle, title);
  if (side) {
    reasons.push(`cheap_opposite_side:${side}`);
    return { pass: false, reasons, stage: "cheap_filter" };
  }

  // Junk title wording
  if (JUNK_TITLE_RE.test(title)) {
    reasons.push("cheap_junk_title");
    return { pass: false, reasons, stage: "cheap_filter" };
  }

  // Condition class at card level (NEW path only NEW; USED path only USED)
  const theirCond = normalizeStoredCondition(suspect?.condition, path === "NEW" ? "USED" : "NEW");
  if (path === "NEW" && theirCond !== "NEW") {
    reasons.push(`cheap_condition_path:NEW_requires_NEW_got_${theirCond}`);
    return { pass: false, reasons, stage: "cheap_filter" };
  }
  if (path === "USED" && theirCond === "NEW") {
    reasons.push("cheap_condition_path:USED_rejects_NEW");
    return { pass: false, reasons, stage: "cheap_filter" };
  }

  // USED path: seller condition for parts / not working
  if (
    path === "USED" &&
    /for[\s_-]*parts|not[\s_-]*working/i.test(String(suspect?.condition || ""))
  ) {
    reasons.push("cheap_used_for_parts_condition");
    return { pass: false, reasons, stage: "cheap_filter" };
  }

  // Price band 80% floor → ceiling (total = item + shipping)
  const price = suspectTotalPrice(suspect);
  if (priceBandReject(product, price, reasons)) {
    return { pass: false, reasons, stage: "cheap_filter" };
  }

  return { pass: true, reasons: [], stage: "cheap_filter" };
}

module.exports = {
  cheapTitleFilter,
  SEARCH_FLOOR_FACTOR,
  oppositeSideConflict,
  hasKitWording,
  suspectTotalPrice,
  resolveOurSellers,
  DEFAULT_OUR_SELLERS,
};
