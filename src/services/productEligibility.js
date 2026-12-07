const { normalizeStoredCondition } = require("./mpnNormalize");

/** Proposal §4 identifier fields — product included only if at least one is filled. */
const ELIGIBILITY_FIELDS = Object.freeze([
  "mpn",
  "oem",
  "ipn",
  "interchange",
  "hollander",
  "upc",
  "ean",
  "epid",
]);

function fieldFilled(value) {
  if (value == null) return false;
  if (Array.isArray(value)) return value.some((v) => String(v || "").trim() !== "");
  return String(value).trim() !== "";
}

function conditionPath(product) {
  const cond = normalizeStoredCondition(product?.condition, "NEW");
  return cond === "NEW" ? "NEW" : "USED";
}

/**
 * Phase 1 — product eligibility + NEW/USED path.
 */
function evaluateProductEligibility(product) {
  if (!product) {
    return {
      eligible: false,
      path: null,
      reason: "missing_product",
      identifiersPresent: [],
      message: "Product missing — skipped.",
    };
  }

  const identifiersPresent = ELIGIBILITY_FIELDS.filter((f) => fieldFilled(product[f]));
  const path = conditionPath(product);

  if (!identifiersPresent.length) {
    return {
      eligible: false,
      path,
      reason: "no_identifiers",
      identifiersPresent: [],
      message:
        "No MPN / OEM / interchange / Hollander / UPC / EAN / ePID — skip automation, leave price unchanged.",
    };
  }

  return {
    eligible: true,
    path,
    reason: null,
    identifiersPresent,
    message: `Eligible · ${path} path · ids: ${identifiersPresent.join(", ")}`,
  };
}

module.exports = {
  ELIGIBILITY_FIELDS,
  evaluateProductEligibility,
  conditionPath,
};
