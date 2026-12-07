# Repricer classify POC (proposal-aligned)

Standalone Express + Mongo proof of concept for **AES Repricer Automation** matching + pricing rules.

## Hard restrictions

- Code lives **only** under `Testing/` — do not import from `AES-Backend`.
- Mongo **must** be Atlas `cluster0.rjapafk.mongodb.net` database **`repricer-poc`**.
- Connection is refused if the URI points at DigitalOcean / AES.

## Setup

```bash
cd Testing
npm run install:all
npm run seed
npm run dev
```

- UI: http://localhost:5173  
- API: http://localhost:5050  

## Proposal coverage in this POC

| Phase | Status |
|---|---|
| 1 Eligibility + NEW/USED path | Done |
| 2 eBay multi-ID search / shared 600 | Not in POC (needs live eBay) |
| 3 Cheap title filter (complete) | Done — own seller, US location, fixed price, kit, side, junk, condition path, USED for-parts, 80% floor→ceiling |
| 4 Typed matching | Done — whole-token families: part# (MPN/OEM/interchange/Hollander), GTIN (UPC/EAN), ePID |
| 5 AES competitors dashboard | Not in POC (standalone UI) |
| 6 Price calculation | Done — ≥2 Compete, 15% outlier, 0.1% undercut, floor/ceiling + global floor |
| 7 Photo verify (GPT-4o-mini) | Done — Compete-only, `detail:low`, max 24 tokens, URL cache; `PHOTO_MODE=mock|live` |
| 8 Own image model | Later |

## Demo products

| SKU | Role |
|---|---|
| `POC-NEW-001` | NEW path — full cheap + ID + pricing pool |
| `POC-USED-001` | USED path — same + for-parts condition reject |
| `POC-SKIP-001` | No identifiers → Phase 1 skip |

## UI flow

1. **Reset data** — clean coverage set  
2. **Preview** — proposed Compete/Don't/Review + Phase 6 price  
3. **Apply** — writes labels + updates product price (`APPLY_ENABLED=true`)

## Env (`Testing/.env`)

```
APPLY_ENABLED=true
OUR_SELLERS=aes_official,our_store,aes_parts
GLOBAL_REPRICER_FLOOR=0
PHOTO_ENABLED=false
PHOTO_MODE=mock
PHOTO_PROVIDER=gemini
GEMINI_API_KEY=
GEMINI_PHOTO_MODEL=gemini-flash-lite-latest
```

### Photo demo
1. **Free mock:** `PHOTO_ENABLED=true`, `PHOTO_MODE=mock` → uses `metadata.demoPhoto`  
2. **Live Gemini (Google Pro):** `PHOTO_MODE=live`, `PHOTO_PROVIDER=gemini`, set `GEMINI_API_KEY`  
3. Restart API → Reset → Preview on `[PHOTO · …]` rows  
4. Optional OpenAI: `PHOTO_PROVIDER=openai` + `OPENAI_API_KEY`  

Live calls still use short JSON + low token cap. Gemini fetches 1 image and sends inline (cached by URL).  
Note: demo `example.com` image URLs won’t work in live mode — use a real image URL on a suspect.
