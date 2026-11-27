# Origin Loop — Edit Director

Assemble the frame-exact edit blueprint (`edit_decisions.json`) linking `asset_manifest.json`, `scene_plan.json`, and word-level Whisper timestamps from `assets/audio/transcript_words.json`.

## Core Responsibilities
1. **Airtight Timing Sync:**
   - Align every scene cut boundary cleanly to spoken sentence/clause boundaries from `transcript_words.json` (`0.00s` start, zero gaps, exact match to narration end + clean 0.8–1.5s closing tail).
   - Verify pacing rules:
     - `long_form` (16:9): average **5–7s per visual beat**, hard max `10.0s`.
     - `short` (9:16): rapid cuts every **2–3s**, hard max `4.0s`, zero static holds.
2. **Visual Module Routing Metadata:**
   - Carry each scene's `visual_module` (`AI_CINEMATIC_CLIP`, `LIVE_WHITEBOARD`, `CONCEPT_3D`, `EXPLAINER_MAP`, `NANO_STILL`), its content-addressed `cache_key` (`lib.origin_loop_utils.scene_cache_key`), and its Origin Loop overlay/caption timing into `edit_decisions.json`.
   - Enforce **Mobile Safe-Zone Lock** on `short` (`9:16`): keep captions, callouts, whiteboard strokes, and map pins strictly inside `x: 0.08–0.84` and `y: 0.15–0.74`.
3. **Origin Loop Kinetic Caption Styling & Normalization (MANDATORY):**
   - Always pass raw Whisper word timestamps through `lib.origin_loop_utils.normalize_origin_loop_captions()` before writing caption props:
     - Guarantees crisp inter-word spacing (zero glued tokens like `EVERYKILOMETRE` or `SUBSEAROUTES`).
     - Merges numbers with attached symbols/units (`99%`, `$500M`, `800 ATM`, `1,000`, `40°C`) into **single unbreakable tokens** so `%` or units never orphan onto a second line.
   - Lock brand typography and colors (`styles/origin-loop.yaml`):
     - Font: `Montserrat ExtraBold` / `Inter Black`, ALL CAPS for hooks & key callouts with crisp dark drop shadow.
     - Body text: `#FFFFFF` (White)
     - Highlighted keywords: `#FFD400` (Yellow)
     - Key metrics / numbers: `#FF7A00` (Orange)
     - Panel / pill accents: `#0B3B45` (Dark Teal) on `#070B14` translucent scrim
   - Break caption pages cleanly at sentence punctuation so phrases never straddle unrelated thoughts.
4. **Production Cleanliness Locks (ZERO Debug Badges & ZERO Empty Boxes):**
   - **Zero Internal Module/Debug Badges:** Keep `showDebugBadge = false` on all production renders. Internal developer/module pills (`LIVE_WHITEBOARD`, `CONCEPT_3D`, `EXPLAINER_MAP`) must NEVER appear in production exports unless explicitly enabled for a debug pass.
   - **Progressive Card Reveal:** Every whiteboard formula box, callout card, or stat badge MUST mount/animate in only at the exact beat when its content arrives — never leave empty pre-rendered dark/teal boxes sitting blank on screen.
5. **Automated Pre-Compose Gates:**
   - Run `composition_validator` (`slideshow_risk` check + `cut_check`) to confirm zero slideshow patterns and strong visual variety.
   - Run `lib.origin_loop_utils.audit_origin_loop_captions()` to confirm zero orphaned `%`/currency tokens or glued words.
   - Verify Zero-Reuse Visual Lock (zero duplicate `source` paths or SHA-256 hashes across `cuts[]`).

Write `projects/<id>/artifacts/edit_decisions.json` (schema-valid) and flow straight to `compose`.
