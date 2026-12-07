const { conditionPath } = require("./productEligibility");
const { DECISIONS } = require("./classifySuspect");

const PHOTO_CONF_MIN = 0.8;
/** Was 24 — Gemini often truncated JSON to c:0. Keep room for full {"v","c"}. */
const MAX_TOKENS = 96;
const SHORT_PROMPT = [
  "Auto-parts listing photo check for eBay.",
  "Vehicle lights/taillights/headlights/body parts count as parts even if still on a car.",
  'JSON only: {"v":"ok_new"|"ok_used"|"reject","c":0.5-1}',
  "Prefer ok_new for clean cars/lights/parts. ok_used if dirt/wear is obvious.",
  "reject only for landscape/people/food/unrelated OR cracked junk for-parts.",
  "c high when sure. Never c=0.",
].join(" ");

/**
 * When live: PHOTO_CHECK_ALL=true (default) = Gemini every Compete row.
 * Set PHOTO_CHECK_ALL=false to only check seeded [PHOTO · …] demo rows (saves quota).
 */
function photoCheckAll() {
  const raw = String(process.env.PHOTO_CHECK_ALL ?? "true").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes" || raw === "on";
}

function isPhotoDemoRow(suspect) {
  return Boolean(suspect?.metadata?.demoPhoto?.v);
}

/** In-process cache: imageUrl → { v, c, at } */
const memoryCache = new Map();

function isPhotoEnabled() {
  const raw = String(process.env.PHOTO_ENABLED || "false").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes" || raw === "on";
}

/** mock | live */
function photoMode() {
  const mode = String(process.env.PHOTO_MODE || "mock").trim().toLowerCase();
  if (mode === "live" || mode === "openai" || mode === "gemini" || mode === "google") {
    return "live";
  }
  return "mock";
}

/** gemini | openai — used when PHOTO_MODE=live */
function photoProvider() {
  const explicit = String(process.env.PHOTO_PROVIDER || "").trim().toLowerCase();
  if (explicit === "openai") return "openai";
  if (explicit === "gemini" || explicit === "google") return "gemini";

  const mode = String(process.env.PHOTO_MODE || "").trim().toLowerCase();
  if (mode === "openai") return "openai";
  if (mode === "gemini" || mode === "google") return "gemini";

  return "gemini";
}

function firstImageUrl(suspect) {
  if (suspect?.imageUrl) return String(suspect.imageUrl).trim();
  if (Array.isArray(suspect?.imageUrls) && suspect.imageUrls[0]) {
    return String(suspect.imageUrls[0]).trim();
  }
  if (suspect?.metadata?.imageUrl) return String(suspect.metadata.imageUrl).trim();
  return "";
}

function normalizeConfidence(raw) {
  let c = Number(raw);
  if (!Number.isFinite(c)) return null;
  // Model sometimes returns 0-100
  if (c > 1 && c <= 100) c /= 100;
  c = Math.max(0, Math.min(1, c));
  return c;
}

/** Cache entries with near-zero confidence are treated as invalid (old truncation bug). */
function isUsablePhotoCache(entry) {
  if (!entry?.v) return false;
  const c = normalizeConfidence(entry.c);
  if (c == null) return false;
  if (c < 0.15) return false;
  return ["ok_new", "ok_used", "reject"].includes(String(entry.v).toLowerCase());
}

function cachedFromSuspect(suspect, imageUrl) {
  const cached = suspect?.metadata?.photoVerify;
  if (cached && cached.imageUrl === imageUrl && isUsablePhotoCache(cached)) {
    return {
      v: String(cached.v).toLowerCase(),
      c: normalizeConfidence(cached.c),
      source: cached.source || "db",
      imageUrl,
    };
  }
  if (memoryCache.has(imageUrl)) {
    const hit = memoryCache.get(imageUrl);
    if (isUsablePhotoCache(hit)) {
      return { ...hit, source: hit.source || "memory", imageUrl };
    }
    memoryCache.delete(imageUrl);
  }
  return null;
}

function storeMemory(imageUrl, result) {
  if (!isUsablePhotoCache(result)) return;
  memoryCache.set(imageUrl, {
    v: result.v,
    c: result.c,
    source: result.source,
    at: Date.now(),
  });
}

function parseShortPhotoJson(text) {
  const cleaned = String(text || "")
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("bad_photo_json");
  let raw = match[0];
  // Repair truncated {"v":"ok_new","c":0.9  (missing closing)
  if (!raw.endsWith("}")) {
    const cMatch = raw.match(/"c"\s*:\s*([0-9]*\.?[0-9]*)/);
    if (cMatch && cMatch[1] !== "") {
      raw = `{"v":"${(raw.match(/"v"\s*:\s*"([^"]+)"/) || [])[1] || "reject"}","c":${cMatch[1]}}`;
    } else {
      throw new Error("bad_photo_json_truncated");
    }
  }
  const parsed = JSON.parse(raw);
  const v = String(parsed.v || "").toLowerCase();
  let c = normalizeConfidence(parsed.c);
  if (!["ok_new", "ok_used", "reject"].includes(v)) throw new Error("bad_photo_v");
  if (c == null) throw new Error("bad_photo_c");
  // Truncation often produced c:0 — treat as low but usable Review band
  if (c < 0.15) c = 0.4;
  return { v, c };
}

function mapPhotoToDecision(product, photo) {
  const path = conditionPath(product);
  const v = String(photo.v || "").toLowerCase();
  const c = Number(photo.c);

  if (!Number.isFinite(c) || c < PHOTO_CONF_MIN) {
    return {
      decision: DECISIONS.REVIEW,
      reason: `photo_low_confidence:${v || "unknown"}:${Number.isFinite(c) ? c : "?"}`,
    };
  }

  if (v === "reject") {
    return { decision: DECISIONS.DONT_COMPETE, reason: "photo_reject" };
  }
  if (v === "ok_used") {
    if (path === "NEW") {
      return { decision: DECISIONS.DONT_COMPETE, reason: "photo_ok_used_on_new" };
    }
    return { decision: DECISIONS.COMPETE, reason: "photo_ok_used_on_used" };
  }
  if (v === "ok_new") {
    return { decision: DECISIONS.COMPETE, reason: "photo_ok_new" };
  }

  return {
    decision: DECISIONS.REVIEW,
    reason: `photo_unknown_verdict:${v || "empty"}`,
  };
}

function explainPhotoReason(code) {
  const raw = String(code || "");
  if (raw === "photo_reject") return "Photo: reject → Don't Compete.";
  if (raw === "photo_ok_new") return "Photo: ok_new → stay Compete.";
  if (raw === "photo_ok_used_on_used") return "Photo: ok_used on USED path → stay Compete.";
  if (raw === "photo_ok_used_on_new") return "Photo: ok_used on NEW path → Don't Compete.";
  if (raw === "photo_skipped_disabled") return "Photo skipped (PHOTO_ENABLED=false).";
  if (raw === "photo_skipped_no_image") return "Photo skipped (no image URL).";
  if (raw === "photo_skipped_not_demo_row") {
    return "Photo skipped (live checks PHOTO demo rows only; set PHOTO_CHECK_ALL=true for all).";
  }
  let m = raw.match(/^photo_low_confidence:(.+):(.+)$/);
  if (m) return `Photo confidence ${m[2]} < 0.8 (${m[1]}) → Review.`;
  m = raw.match(/^photo_unknown_verdict:(.+)$/);
  if (m) return `Photo unknown verdict (${m[1]}) → Review.`;
  m = raw.match(/^photo_error:(.+)$/);
  if (m) return `Photo error (${m[1]}) → Review.`;
  return raw.replace(/_/g, " ");
}

function mimeFromUrlOrHeader(url, contentType) {
  const ct = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (ct.startsWith("image/")) return ct;
  const lower = String(url || "").toLowerCase();
  if (lower.includes(".png")) return "image/png";
  if (lower.includes(".webp")) return "image/webp";
  if (lower.includes(".gif")) return "image/gif";
  return "image/jpeg";
}

async function fetchImageAsBase64(imageUrl) {
  const res = await fetch(imageUrl, {
    redirect: "follow",
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; repricer-poc-photo/1.0)",
      Accept: "image/*,*/*;q=0.8",
    },
  });
  if (!res.ok) throw new Error(`image_fetch_${res.status}`);
  const mime = mimeFromUrlOrHeader(imageUrl, res.headers.get("content-type"));
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error("image_empty");
  if (buf.length > 4 * 1024 * 1024) throw new Error("image_too_large");
  return { mime, data: buf.toString("base64") };
}

async function callOpenAiVision(imageUrl) {
  const key = String(process.env.OPENAI_API_KEY || "").trim();
  if (!key) throw new Error("OPENAI_API_KEY missing");

  const body = {
    model: process.env.OPENAI_PHOTO_MODEL || "gpt-4o-mini",
    max_tokens: MAX_TOKENS,
    temperature: 0,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: SHORT_PROMPT },
          { type: "image_url", image_url: { url: imageUrl, detail: "low" } },
        ],
      },
    ],
  };

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`openai_${res.status}:${errText.slice(0, 80)}`);
  }

  const json = await res.json();
  return parseShortPhotoJson(json?.choices?.[0]?.message?.content || "");
}

function geminiTextFromResponse(json) {
  const parts = json?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts) && parts.length) {
    return parts.map((p) => p?.text || "").join("");
  }
  return "";
}

async function callGeminiVision(imageUrl) {
  const key = String(
    process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "",
  ).trim();
  if (!key) throw new Error("GEMINI_API_KEY missing");

  const model = process.env.GEMINI_PHOTO_MODEL || "gemini-flash-lite-latest";
  const { mime, data } = await fetchImageAsBase64(imageUrl);

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:generateContent?key=${encodeURIComponent(key)}`;

  const body = {
    contents: [
      {
        role: "user",
        parts: [
          { text: SHORT_PROMPT },
          { inline_data: { mime_type: mime, data } },
        ],
      },
    ],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: MAX_TOKENS,
      responseMimeType: "application/json",
    },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`gemini_${res.status}:${errText.slice(0, 100)}`);
  }

  const json = await res.json();
  const text = geminiTextFromResponse(json);
  if (!text) {
    const block = json?.promptFeedback?.blockReason || json?.candidates?.[0]?.finishReason;
    throw new Error(`gemini_empty:${block || "no_text"}`);
  }
  return parseShortPhotoJson(text);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callLiveVision(imageUrl) {
  const provider = photoProvider();
  // Soft rate-limit free-tier Gemini (avoid burst 429 on Preview)
  await sleep(Number(process.env.PHOTO_LIVE_DELAY_MS) || 400);
  if (provider === "openai") {
    const r = await callOpenAiVision(imageUrl);
    return { ...r, source: "openai" };
  }
  const r = await callGeminiVision(imageUrl);
  return { ...r, source: "gemini" };
}

function mockPhotoResult(suspect) {
  const forced = suspect?.metadata?.demoPhoto;
  if (forced?.v) {
    return {
      v: String(forced.v).toLowerCase(),
      c: Number(forced.c) >= 0 ? Number(forced.c) : 0.9,
      source: "mock",
    };
  }
  return { v: "ok_new", c: 0.9, source: "mock" };
}

/**
 * Phase 7 — photo verification (only after Compete).
 * PHOTO_MODE=mock|live
 * PHOTO_PROVIDER=gemini|openai (default gemini)
 */
async function verifySuspectPhoto(product, suspect) {
  if (!isPhotoEnabled()) {
    return {
      ran: false,
      skipped: true,
      reason: "photo_skipped_disabled",
      photo: null,
    };
  }

  const imageUrl = firstImageUrl(suspect);
  if (!imageUrl) {
    return {
      ran: false,
      skipped: true,
      reason: "photo_skipped_no_image",
      photo: null,
    };
  }

  const mode = photoMode();
  const demoRow = isPhotoDemoRow(suspect);

  // Live + non-demo Compete rows: skip API (keep Compete pricing pool)
  if (mode === "live" && !demoRow && !photoCheckAll()) {
    return {
      ran: false,
      skipped: true,
      reason: "photo_skipped_not_demo_row",
      photo: null,
    };
  }

  const cached = cachedFromSuspect(suspect, imageUrl);
  if (cached) {
    return {
      ran: true,
      skipped: false,
      reason: null,
      photo: cached,
      cached: true,
    };
  }

  try {
    let photo;
    if (mode === "live") {
      try {
        const live = await callLiveVision(imageUrl);
        photo = { ...live, imageUrl };
      } catch (liveErr) {
        // Quota / network: demo rows fall back to seed hints; others surface error→Review
        if (demoRow) {
          const mock = mockPhotoResult(suspect);
          photo = {
            ...mock,
            imageUrl,
            source: `mock_fallback:${liveErr.message || "live_failed"}`,
          };
        } else {
          throw liveErr;
        }
      }
    } else {
      const mock = mockPhotoResult(suspect);
      photo = { ...mock, imageUrl };
    }
    storeMemory(imageUrl, photo);
    return { ran: true, skipped: false, reason: null, photo, cached: false };
  } catch (err) {
    return {
      ran: true,
      skipped: false,
      reason: `photo_error:${err.message || "failed"}`,
      photo: null,
      error: true,
    };
  }
}

async function applyPhotoToCompeteResult(product, suspect, baseResult) {
  if (baseResult.decision !== DECISIONS.COMPETE) {
    return { ...baseResult, photo: null };
  }

  const verified = await verifySuspectPhoto(product, suspect);
  if (verified.skipped) {
    if (verified.reason === "photo_skipped_no_image" && isPhotoEnabled()) {
      const reasons = [...(baseResult.reasons || []), verified.reason];
      return {
        ...baseResult,
        reasons,
        explanations: [
          ...(baseResult.explanations || []),
          explainPhotoReason(verified.reason),
        ],
        photo: { skipped: true, reason: verified.reason },
      };
    }
    return {
      ...baseResult,
      photo: { skipped: true, reason: verified.reason },
    };
  }

  if (verified.error || !verified.photo) {
    const reason = verified.reason || "photo_error:unknown";
    const reasons = [...(baseResult.reasons || []), reason];
    return {
      decision: DECISIONS.REVIEW,
      confidence: 0.4,
      reasons,
      explanations: [...(baseResult.explanations || []), explainPhotoReason(reason)],
      stage: "photo",
      matches: baseResult.matches || [],
      photo: { error: true, reason },
    };
  }

  const mapped = mapPhotoToDecision(product, verified.photo);
  const reasons = [...(baseResult.reasons || []), mapped.reason];
  return {
    decision: mapped.decision,
    confidence:
      mapped.decision === DECISIONS.COMPETE
        ? Math.min(baseResult.confidence || 0.8, Number(verified.photo.c) || 0.8)
        : mapped.decision === DECISIONS.REVIEW
          ? 0.45
          : 0.88,
    reasons,
    explanations: [...(baseResult.explanations || []), explainPhotoReason(mapped.reason)],
    stage: "photo",
    matches: baseResult.matches || [],
    photo: {
      v: verified.photo.v,
      c: verified.photo.c,
      source: verified.photo.source,
      imageUrl: verified.photo.imageUrl,
      cached: Boolean(verified.cached),
    },
  };
}

function clearPhotoMemoryCache() {
  memoryCache.clear();
}

module.exports = {
  isPhotoEnabled,
  photoMode,
  photoProvider,
  verifySuspectPhoto,
  applyPhotoToCompeteResult,
  mapPhotoToDecision,
  explainPhotoReason,
  clearPhotoMemoryCache,
  PHOTO_CONF_MIN,
};
