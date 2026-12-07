/**
 * Lightweight MPN normalization for the POC (standalone — not imported from AES).
 */

function collapseRepeatedMpnToken(n) {
  if (!n || typeof n !== "string" || n.length === 0) return n;
  const len = n.length;
  for (let k = len; k >= 2; k--) {
    if (len % k !== 0) continue;
    const segLen = len / k;
    const seg = n.slice(0, segLen);
    if (seg.repeat(k) === n) return seg;
  }
  return n;
}

function normalizeMpnSingleSegment(input) {
  if (input == null || input === "") return "";
  let s = String(input).normalize("NFKC").trim().toUpperCase();
  s = s.split(/\s*\/\s*/)[0];
  s = s.replace(/[\s\-_./\\]+/g, "");
  s = s.replace(/[^A-Z0-9]/g, "");
  return collapseRepeatedMpnToken(s);
}

function splitMpnListRawSegments(input) {
  if (input == null || input === "") return [];
  if (Array.isArray(input)) {
    const out = [];
    for (const x of input) {
      if (x == null || x === "") continue;
      const parts = String(x)
        .normalize("NFKC")
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      out.push(...parts);
    }
    return out;
  }
  return String(input)
    .normalize("NFKC")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
}

function normalizeMpnTokens(input) {
  const rawSegs = splitMpnListRawSegments(input);
  const out = [];
  const seen = new Set();
  for (const seg of rawSegs) {
    const t = normalizeMpnSingleSegment(seg);
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function getMpnAsArray(val) {
  if (val == null) return [];
  if (Array.isArray(val)) return normalizeMpnTokens(val);
  if (typeof val === "string") {
    const t = val.trim();
    if (!t) return [];
    return normalizeMpnTokens(t);
  }
  return normalizeMpnTokens(String(val));
}

function normalizeStoredCondition(value, fallback = "USED") {
  const text = String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
  if (!text) return fallback;
  if (text === "NEW" || text.startsWith("NEW_")) return "NEW";
  if (
    text === "USED" ||
    text.startsWith("USED_") ||
    text === "LIKE_NEW" ||
    text === "FOR_PARTS_OR_NOT_WORKING" ||
    text.includes("REFURBISH")
  ) {
    return "USED";
  }
  return text;
}

module.exports = {
  normalizeMpnTokens,
  getMpnAsArray,
  normalizeStoredCondition,
};
