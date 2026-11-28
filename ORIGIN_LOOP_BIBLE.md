# Origin Loop (`@OriginLoop`) — Studio Production Bible

**Single Source of Truth** for every **Origin Loop** Short (`9:16`) and Long-Form (`16:9`) episode.
Machine-readable specs live in [`pipeline_defs/origin-loop.yaml`](pipeline_defs/origin-loop.yaml) and [`styles/origin-loop.yaml`](styles/origin-loop.yaml).
All dynamic episode state (scripts, verified facts, Flow/Nano prompts, SEO packaging, asset hashes, QC runs) lives in SQLite **`studio.db`**, managed via **`python studio.py`** — **zero loose `.md` files per episode**.

---

## 1. Mission, Brand & Format Locks

- **Mission:** Turn science, engineering, technology, sci-fi concepts, and hidden history into thrilling, curiosity-driven visual stories that show *how* and *why* things actually work.
- **100% Custom Visual Identity:** **ZERO stock or archival footage** (no NASA, Pexels, Unsplash, Wikimedia, Archive.org). Every frame is custom-generated or procedurally rendered.
- **Palette & Typography (`styles/origin-loop.yaml`):**
  - Dark Engineering Blueprint `#070B14`, Dark Teal `#0B3B45`, Cyan `#38BDF8`, White `#FFFFFF` body, Yellow `#FFD400` active/keywords, Orange `#FF7A00` metrics.
  - Bold geometric sans (`Montserrat ExtraBold` / `Ubuntu Bold` / `Inter Black`), ALL CAPS kinetic captions with crisp drop shadow and generous inter-word spacing (`columnGap >= 20px`).
- **Two Independent Formats (NEVER auto-slice Shorts from Long-Form):**
  - **`long_form` (`16:9`, `1920×1080`, `30 FPS`):** **10–12 min** (min 8+ min), **5–7s avg beat** (hard max `10.0s`), micro-cliffhangers every `60–90s`, one natural 3s mid-video subscribe nudge at `4:00–6:00`.
  - **`short` (`9:16`, `1080×1920`, `30 FPS`):** **35–55s**, rapid **2–3s cuts** (hard max `4.0s`, zero static holds), **9:16 Mobile Safe-Zone Lock** (top `14%`, bottom `24%`, lower-right `15%` clear → all critical visuals & captions inside `x: 0.08–0.84`, `y: 0.15–0.74`).

---

## 2. Origin Loop Legacy Storytelling Method (`#script`)

Every script MUST embody all 6 pillars:
1. **Paradox / Visual-Mystery Hook (`0–3s`):** Never open with a greeting or textbook definition. Open inside an impossible engineering paradox or high-stakes moment (*"Making a 200,000-ton ship BLUNTER actually makes it FASTER."*).
2. **Everyday Analogy Over Jargon:** Translate complex physics into one instant mental picture (*"the ocean's version of noise-cancelling headphones"*) *before* naming technical terms.
3. **2-Source Verified Human & Historical Stakes (`#research`):** Cap research at **6–8 targeted searches**. Every scientific fact, date, and metric MUST be verified across **>= 2 independent authoritative sources** and stored in `studio.db` (`facts` table). Zero invented numbers.
4. **The Counter-Intuitive Twist ("The Catch"):** Always deliver one surprising limit or trade-off that rewards watching to the end.
5. **Visual-First Pacing & Seamless Loop:** Every sentence triggers a fresh visual cut. Shorts MUST close with a **seamless spoken & visual loop** flowing straight back into `0.00s` with zero trailing dead air.
6. **Dramatic Cadence for Gemini TTS (`Charon`):** Thrilling, crisp, zero filler words, alternating short 4–7 word punchlines with tight 10–14 word explanations. Spell out awkward units cleanly for TTS while keeping on-screen caption tokens compact (`12–15%`, `30 KNOTS`, `200,000-TON`).

---

## 3. The 5 Custom Visual Modules (`#scene-plan`)

Every scene is tagged with **one** module (`Purposeful Restraint` — max 1 primary visual mechanism per beat):

1. **`AI_CINEMATIC_CLIP`** — *Google Flow / Veo Photorealistic Motion*
   - Default mode: **`flow_dropin` (`\$0` API cost)**. Prompts are stored in `studio.db` and copied via `python studio.py prompts <slug>` (1-click Copy HTML card board). Drop `.mp4` files into `projects/<slug>/assets/hero_clips/<scene_id>.mp4`. Cloud video APIs (`veo_video`, `kling_o3_fal_video`, etc.) remain optional.
   - Always append the strict no-text guard (*no text, letters, numbers, subtitles, UI overlays, watermarks*).
2. **`NANO_STILL`** — *Nano Banana Cutaways + Mandatory 2.5D Camera Motion*
   - Prompts stored in `studio.db`; drop images into `projects/<slug>/assets/images/<scene_id>.png`.
   - **MANDATORY ANIMATION RULE:** **NEVER render flat static holds.** Every still MUST be dynamically animated in Remotion with smooth 2.5D spring/cubic camera motion (`zoom_out_parallax`, `pan_right_push`, `zoom_in_parallax`) plus subtle atmospheric sheen or progressive engineering callouts.
3. **`LIVE_WHITEBOARD`** — *Progressive Stroke Blueprint / Whiteboard (Remotion SVG, HyperFrames GSAP, or Manim)*
   - Animate stroke-by-stroke (`stroke-dashoffset`). **ZERO static PowerPoint slides.**
   - **PROGRESSIVE CARD REVEAL LOCK:** Never pre-render empty dark/teal boxes sitting blank before content arrives. Every formula/callout card MUST mount *only* at the exact narration beat when introduced.
4. **`CONCEPT_3D`** — *3D Engineering Orbit & Flow Stage (Three.js + Remotion or Blender)*
   - Smooth camera orbits, cross-sections, `.glb` models or procedural 3D ribs, animated airflow/pressure/friction particles, max 2–3 progressive callouts.
5. **`EXPLAINER_MAP`** — *`d3-geo` + `world-atlas` Animated Geographic Trajectories*
   - **PHYSICAL ROUTE ACCURACY LOCK:** Maritime, subsea, and shipping routes MUST use dense ocean waypoints along real straits and canals (e.g., Malacca → South of Sri Lanka → Red Sea → Suez → Gibraltar) — **NEVER straight lines cutting across dry land**.

---

## 4. Production Workflow — 2 Human Checkpoints

### Pre-Production (`#research` → `#script` → `#scene-plan` → `#seo` → **Checkpoint 1**)
1. Run focused research (`<= 8` searches), write the Legacy-style script, build the module-tagged scene plan, and craft SEO packaging (3 titles `<= 65` chars, above-the-fold description, `00:00` chapters for Long-Form, `350–480` char tag cluster, `#originloop`, 2 mobile-readable A/B thumbnail concepts).
2. Save everything into **`studio.db`** via `lib/studio_db.py` (and OpenMontage's JSON checkpoint contract in `projects/<slug>/artifacts/`).
3. **Checkpoint 1 (Pre-Production Lock):** Present Research Summary + Script + Scene Plan + SEO + Cost (`\$0.00` in `flow_dropin`). User runs `python studio.py prompts <slug>` to copy Flow/Nano prompts, drops clips/stills into `assets/hero_clips/` & `assets/images/` (thumbnails optional), and approves.

### Autonomous Production (`#assets` → `#edit` → `#compose` → **Checkpoint 2**)
1. **Narration & Captions (`#assets`):** Generate live **Gemini TTS (`Charon`, `gemini-3.8-flash-tts`)** first (local `piper_tts` offline fallback). Tighten pauses / tempo naturally if needed for Shorts duration (`35–55s`), extract real word timestamps via `transcriber` (`faster-whisper`, key `input_path`), fix any ASR spelling glitches against the script, and run `normalize_origin_loop_captions()` + `audit_origin_loop_captions()` (unbreakable merged tokens like `99%`, `12–15%`, `200,000-TON`, `12 KNOTS`).
2. **Auto-Ingest & Global Zero-Reuse Lock:** Run `ingest_hero_clips()` (strips audio, normalizes to `30 FPS` + exact target resolution) and `ingest_nano_stills()` (HD check + PNG normalize). **SHA-256 Zero-Reuse Lock** is enforced both within the episode AND across all previous episodes recorded in `studio.db`.
3. **Frame-Exact Edit (`#edit`):** Snap every scene boundary to exact spoken word timestamps (`0.00s` to `D`), lock `showDebugBadge = false` (**ZERO internal developer/module badges ever in production renders**), and verify `slideshow_risk` + `cut_check`.
4. **High-Speed Hybrid Render (`#compose`):**
   - Always pass `--browser-executable=/opt/google/chrome/google-chrome --concurrency=3` to Remotion.
   - **Never** pipe heavy `OffthreadVideo` clips through Remotion blur layers. Render procedural scenes + animated Nano stills cleanly in Remotion blocks (`remotion-composer/src/origin-loop/`), render 1080p lossless RGBA kinetic captions cleanly (Python Pillow or Remotion alpha), and stitch with FFmpeg normalizing every segment to `fps=30,settb=1/30,setpts=PTS-STARTPTS`.
   - **Audio Master (`-14 LUFS`):** Mix narration + sidechain-ducked ambient score (`~14%`) + subtle timed SFX, run `loudnorm=I=-14:TP=-1.5:LRA=11`, then run a clean post-`loudnorm` `apad=whole_dur=<D>,atrim=0:<D>` pass so **`av_drift_s == 0.000s`**.

---

## 5. Mandatory Hard QC Gates (Before Checkpoint 2 Delivery)

1. **`verify_origin_loop_qc(final_mp4, asset_paths, caption_words, max_av_drift_sec=0.08)`:** Must return `passed: true` (`av_drift_s <= 0.08s`, exact resolution & `30 FPS`, non-silent & `max_volume < -0.1 dB`, 100% unique SHA-256 assets, `caption_audit.passed == true`).
2. **Visual Frame Audit (`read_file`):** Extract and visually inspect **6–9 representative frames** across every active visual module (`AI_CINEMATIC_CLIP`, animated `NANO_STILL`, `LIVE_WHITEBOARD`, `CONCEPT_3D`, `EXPLAINER_MAP`). Confirm zero debug badges, zero empty boxes, zero land-crossing map lines, crisp captions inside safe zones, and zero text overlap.
3. **Record & Deliver:** Log the QC run into `studio.db`, write `final_review.json` (`status: "pass"`) + `render_report.json` + `checkpoint_compose.json` (`status: "awaiting_human"`), clean temporary render segments, and present `final.mp4`, `subtitles.srt`, and `python studio.py seo <slug>`.

---

## 6. Daily Studio CLI (`studio.py`)

```bash
.venv/bin/python studio.py list                      # Dashboard of all episodes, status, drops, QC
.venv/bin/python studio.py prompts <slug> [--open]   # 1-click Copy HTML prompt board (or CLI view)
.venv/bin/python studio.py check <slug>              # Verify dropped clips/stills + global SHA-256 lock
.venv/bin/python studio.py script <slug>             # Print script (--export file.txt / --import file.txt)
.venv/bin/python studio.py seo <slug>                # Copy-ready YouTube Title, Description, Tags, Comment
.venv/bin/python studio.py search "<query>"          # Instant search across episodes, facts, scripts, prompts
.venv/bin/python studio.py backup                    # Dump timestamped JSON + SQL backup to backups/
```
