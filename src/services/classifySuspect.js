const { normalizeMpnTokens, normalizeStoredCondition } = require("./mpnNormalize");
const { cheapTitleFilter } = require("./cheapTitleFilter");

const DECISIONS = Object.freeze({
  COMPETE: "compete",
  DONT_COMPETE: "dont_compete",
  REVIEW: "review",
});

/**
 * Proposal §8.2 — match only within compatible identifier families.
 */
const ID_GROUPS = Object.freeze([
  {
    name: "part_number",
    fields: ["mpn", "oem", "ipn", "interchange", "hollander"],
  },
  {
    name: "gtin",
    fields: ["upc", "ean", "gtin"],
  },
  {
    name: "epid",
    fields: ["epid"],
  },
]);

const MIN_TOKEN_LEN = 4;

function explainReason(code) {
  if (!code) return "";
  const raw = String(code);

  const map = {
    missing_product_or_suspect: "Missing product or suspect data — Review.",
    no_identifiers_on_suspect: "Suspect has no typed identifiers — Review (do not auto Compete).",
    ids_both_sides_no_match:
      "Identifiers present on both sides but none match within a compatible group → Don't Compete.",
    cheap_junk_title: "Cheap filter: title looks like for-parts / damaged / as-is → Don't Compete.",
    cheap_used_for_parts_condition:
      "Cheap filter (USED path): seller condition is for-parts / not working → Don't Compete.",
    "cheap_condition_path:USED_rejects_NEW":
      "Cheap filter: USED path rejects NEW listings → Don't Compete.",
  };
  if (map[raw]) return map[raw];

  let m = raw.match(/^condition_mismatch:(.+)!=(.+)$/);
  if (m) return `Condition mismatch: ours ${m[1]} vs theirs ${m[2]} → Don't Compete.`;

  m = raw.match(/^cheap_condition_path:NEW_requires_NEW_got_(.+)$/);
  if (m) return `Cheap filter: NEW path requires NEW, got ${m[1]} → Don't Compete.`;

  m = raw.match(/^cheap_own_seller:(.+)$/);
  if (m) return `Cheap filter: our own seller (${m[1]}) → Don't Compete.`;

  m = raw.match(/^cheap_location_not_us:(.+)$/);
  if (m) return `Cheap filter: location ${m[1]} is not United States → Don't Compete.`;

  m = raw.match(/^cheap_not_fixed_price:(.+)$/);
  if (m) return `Cheap filter: buying format ${m[1]} is not fixed price → Don't Compete.`;

  m = raw.match(/^cheap_kit_mismatch:(.+)$/);
  if (m) return `Cheap filter: kit/set/pair mismatch (${m[1].replace(/_/g, " ")}) → Don't Compete.`;

  m = raw.match(/^cheap_opposite_side:(.+)$/);
  if (m) return `Cheap filter: opposite side/position (${m[1]}) → Don't Compete.`;

  m = raw.match(/^cheap_price_below_band:(.+)<(.+)$/);
  if (m) return `Cheap filter: total $${m[1]} below 80% floor band ($${m[2]}) → Don't Compete.`;

  m = raw.match(/^cheap_price_above_band:(.+)>(.+)$/);
  if (m) return `Cheap filter: total $${m[1]} above ceiling ($${m[2]}) → Don't Compete.`;

  m = raw.match(/^id_match:(.+)$/);
  if (m) return `Typed ID match: ${m[1]} → Compete.`;

  return raw.replace(/_/g, " ");
}

function withExplanations(result) {
  const reasons = result.reasons || [];
  return {
    ...result,
    reasons,
    explanations: reasons.map(explainReason),
  };
}

function valuesFromField(entity, field) {
  const raw = entity?.[field];
  if (raw == null || raw === "") return [];
  return normalizeMpnTokens(raw).filter((t) => t && t.length >= MIN_TOKEN_LEN);
}

/**
 * Collect typed IDs per group from structured fields.
 * Also allow part_number tokens found as whole tokens in the title (item specifics may be empty).
 */
function collectGroupEntries(entity, group, { includeTitle = false } = {}) {
  const entries = [];
  const seen = new Set();

  for (const field of group.fields) {
    for (const token of valuesFromField(entity, field)) {
      const key = `${field}:${token}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({ field, token, group: group.name });
    }
  }

  if (includeTitle && group.name === "part_number") {
    const titleTokens = normalizeMpnTokens(entity?.title || "");
    for (const token of titleTokens) {
      if (!token || token.length < MIN_TOKEN_LEN) continue;
      const key = `title:${token}`;
      if (seen.has(key)) continue;
      // Only keep title tokens that look like part ids (has a digit)
      if (!/\d/.test(token)) continue;
      seen.add(key);
      entries.push({ field: "title", token, group: group.name });
    }
  }

  return entries;
}

/**
 * Whole-token equality only (proposal §8.1 — ABC123 must not match inside ABC1234).
 */
function findTypedMatches(product, suspect) {
  const matches = [];

  for (const group of ID_GROUPS) {
    const ours = collectGroupEntries(product, group, { includeTitle: false });
    const theirs = collectGroupEntries(suspect, group, { includeTitle: true });
    if (!ours.length || !theirs.length) continue;

    const theirByToken = new Map();
    for (const t of theirs) {
      if (!theirByToken.has(t.token)) theirByToken.set(t.token, t);
    }

    for (const o of ours) {
      const hit = theirByToken.get(o.token);
      if (hit) {
        matches.push({
          group: group.name,
          token: o.token,
          ourField: o.field,
          theirField: hit.field,
        });
      }
    }
  }

  return matches;
}

function hasAnyTypedId(entity) {
  for (const group of ID_GROUPS) {
    if (collectGroupEntries(entity, group, { includeTitle: false }).length) return true;
  }
  return false;
}

/**
 * Phase 4 typed matching + Phase 3 cheap filter pipeline.
 * Pure — does not write DB.
 */
function classifySuspect(product, suspect, options = {}) {
  const reasons = [];

  if (!product || !suspect) {
    return withExplanations({
      decision: DECISIONS.REVIEW,
      confidence: 0,
      reasons: ["missing_product_or_suspect"],
      stage: "validate",
      matches: [],
    });
  }

  // --- Phase 3 cheap filter ---
  const cheap = cheapTitleFilter(product, suspect, {
    ourSellers: options.ourSellers || [],
  });
  if (!cheap.pass) {
    return withExplanations({
      decision: DECISIONS.DONT_COMPETE,
      confidence: 0.92,
      reasons: cheap.reasons,
      stage: "cheap_filter",
      matches: [],
    });
  }

  // --- Condition class (NEW vs USED) ---
  const ourCond = normalizeStoredCondition(product.condition, "NEW");
  const theirCond = normalizeStoredCondition(suspect.condition, "USED");
  if (ourCond && theirCond && ourCond !== theirCond) {
    reasons.push(`condition_mismatch:${ourCond}!=${theirCond}`);
    return withExplanations({
      decision: DECISIONS.DONT_COMPETE,
      confidence: 0.9,
      reasons,
      stage: "matching",
      matches: [],
    });
  }

  // --- Phase 4 typed ID matching ---
  const matches = findTypedMatches(product, suspect);
  if (matches.length > 0) {
    const pretty = matches
      .map((m) => `our ${m.ourField}↔seller ${m.theirField} (${m.token})`)
      .join("; ");
    reasons.push(`id_match:${pretty}`);
    return withExplanations({
      decision: DECISIONS.COMPETE,
      confidence: Math.min(0.95, 0.75 + 0.05 * matches.length),
      reasons,
      stage: "matching",
      matches,
    });
  }

  const weHaveIds = hasAnyTypedId(product);
  const theyHaveIds = hasAnyTypedId(suspect);

  if (weHaveIds && theyHaveIds) {
    reasons.push("ids_both_sides_no_match");
    return withExplanations({
      decision: DECISIONS.DONT_COMPETE,
      confidence: 0.85,
      reasons,
      stage: "matching",
      matches: [],
    });
  }

  reasons.push("no_identifiers_on_suspect");
  return withExplanations({
    decision: DECISIONS.REVIEW,
    confidence: 0.35,
    reasons,
    stage: "matching",
    matches: [],
  });
}

function humanLabelFromIsCompetitor(isCompetitor) {
  if (isCompetitor === true) return DECISIONS.COMPETE;
  if (isCompetitor === false) return DECISIONS.DONT_COMPETE;
  return null;
}

module.exports = {
  DECISIONS,
  ID_GROUPS,
  classifySuspect,
  explainReason,
  findTypedMatches,
  humanLabelFromIsCompetitor,
};
