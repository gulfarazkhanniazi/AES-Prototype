const { DECISIONS } = require("./classifySuspect");
const { suspectTotalPrice } = require("./cheapTitleFilter");
const { normalizeStoredCondition } = require("./mpnNormalize");

/** Proposal §10 */
const OUTLIER_PCT = 0.15; // ignore cheapest if >15% under next
const UNDERCUT = 0.001; // ~0.1% under reference

function money(n) {
  return Math.round(Number(n) * 100) / 100;
}

function globalFloor() {
  const n = Number(process.env.GLOBAL_REPRICER_FLOOR);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Build Compete pricing pool from classify items (proposed) or saved labels.
 * @param {'proposed'|'saved'} mode
 */
function collectCompetePool(product, items, mode = "proposed") {
  const ourCond = normalizeStoredCondition(product.condition, "NEW");
  const pool = [];

  for (const item of items || []) {
    const isCompete =
      mode === "proposed"
        ? item.proposedDecision === DECISIONS.COMPETE
        : item.currentIsCompetitor === true;

    if (!isCompete) continue;

    const theirCond = normalizeStoredCondition(item.condition, ourCond);
    if (theirCond !== ourCond) continue; // Used never follows New (and reverse)

    const qty = Number(item.quantity ?? 1);
    if (!(qty > 0)) continue;

    const total = suspectTotalPrice(item);
    if (total == null || !(total > 0)) continue;

    pool.push({
      legacyItemId: item.legacyItemId,
      title: item.title,
      totalPrice: money(total),
      quantity: qty,
      condition: theirCond,
    });
  }

  pool.sort((a, b) => a.totalPrice - b.totalPrice);
  return pool;
}

/**
 * Phase 6 — propose new price from Compete pool.
 * Does not write DB.
 */
function proposePrice(product, items, { mode = "proposed" } = {}) {
  const current = Number(product?.price) || 0;
  const floor = Number(product?.floorPrice);
  const ceiling = Number(product?.ceilingPrice);
  const gFloor = globalFloor();
  const hardFloor = Math.max(
    Number.isFinite(floor) && floor > 0 ? floor : 0,
    gFloor,
  );
  const hardCeil =
    Number.isFinite(ceiling) && ceiling > 0 ? ceiling : null;

  const pool = collectCompetePool(product, items, mode);
  const steps = [];

  if (pool.length < 2) {
    steps.push(
      pool.length === 0
        ? "Zero Compete in-stock listings — keep current price."
        : "Only one Compete listing — keep current price (need ≥2).",
    );
    return {
      changed: false,
      mode,
      currentPrice: money(current),
      proposedPrice: money(current),
      referencePrice: null,
      ignoredOutlier: null,
      competeUsed: pool,
      floor: hardFloor || null,
      ceiling: hardCeil,
      undercut: UNDERCUT,
      outlierPct: OUTLIER_PCT,
      steps,
      message: steps[0],
    };
  }

  let reference = pool[0];
  let ignoredOutlier = null;

  // If cheapest is >15% under the next, ignore cheapest
  const cheapest = pool[0].totalPrice;
  const next = pool[1].totalPrice;
  if (next > 0 && (next - cheapest) / next > OUTLIER_PCT) {
    ignoredOutlier = pool[0];
    reference = pool[1];
    steps.push(
      `Ignored outlier $${cheapest} (>${OUTLIER_PCT * 100}% under next $${next}).`,
    );
  } else {
    steps.push(`Cheapest Compete $${cheapest} is within ${OUTLIER_PCT * 100}% of next — use it.`);
  }

  let proposed = money(reference.totalPrice * (1 - UNDERCUT));
  steps.push(
    `Reference $${reference.totalPrice} → undercut ${(UNDERCUT * 100).toFixed(1)}% → $${proposed}.`,
  );

  if (hardFloor > 0 && proposed < hardFloor) {
    steps.push(`Clamped up to floor $${hardFloor}.`);
    proposed = money(hardFloor);
  }
  if (hardCeil != null && proposed > hardCeil) {
    steps.push(`Clamped down to ceiling $${hardCeil}.`);
    proposed = money(hardCeil);
  }

  const changed = money(proposed) !== money(current);
  steps.push(
    changed
      ? `Would set price $${current} → $${proposed}.`
      : `Proposed equals current $${current} — no change.`,
  );

  return {
    changed,
    mode,
    currentPrice: money(current),
    proposedPrice: money(proposed),
    referencePrice: reference.totalPrice,
    ignoredOutlier,
    competeUsed: pool,
    floor: hardFloor || null,
    ceiling: hardCeil,
    undercut: UNDERCUT,
    outlierPct: OUTLIER_PCT,
    steps,
    message: steps[steps.length - 1],
  };
}

module.exports = {
  proposePrice,
  collectCompetePool,
  OUTLIER_PCT,
  UNDERCUT,
};
