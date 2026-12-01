# Origin Loop (`@OriginLoop`) — Studio Production Bible (9+ Documentary Standard)

**Single Source of Truth** for every **Origin Loop** Long-Form (`16:9`) and Short (`9:16`) episode.
Machine-readable specs live in [`pipeline_defs/origin-loop.yaml`](pipeline_defs/origin-loop.yaml) and [`styles/origin-loop.yaml`](styles/origin-loop.yaml).
All dynamic episode state (angle lock, scripts, verified facts, Flow/Nano prompts, SEO packaging, global SHA-256 asset hashes, QC runs) lives in SQLite **`studio.db`**, managed via **`python studio.py`** — **zero loose `.md` files per episode**.

---

## 1. Mission, Voice & Documentary Sound Design Lock

- **Mission:** Turn science, engineering, technology, sci-fi concepts, and hidden history into thrilling, curiosity-driven visual stories that explain *how* and *why* things actually work.
- **100% Custom Visual Identity:** **ZERO stock or archival footage** (no NASA, Pexels, Unsplash, Wikimedia, Archive.org). Every frame is custom-generated or procedurally rendered.
- **Primary Voice Artist & Pacing Lock:**
  - Lock **`gemini_tts` (`Charon` voice, `gemini-3.8-flash-tts`, `145–160 WPM`)** with documentary-thriller cadence: crisp emphasis on numbers and paradoxes, deliberate micro-pauses before reveals, zero dry textbook tone (`piper_tts` offline fallback only).
- **Mandatory Music & Real SFX Mix (Zero Dry Audio):**
  - Every episode MUST include scene-matched background music + subtle real SFX (`freesound_music` / `music_library/` — mechanical clicks, whooshes, blueprint pen strokes, deep risers, ambient tension).
  - Each individual SFX cue MUST be **`<= 6.0s`** with zero muddy bleed across unrelated scenes.
  - **Strip/mute 100% of original audio** from every `AI_CINEMATIC_CLIP` input (`-an`).
  - **Master Loudness & Ducking Lock:** Normalize final stereo mix to **`-14` to `-15 LUFS`** (`TP=-1.5`), with background music smoothly sidechain-ducked **`~20–23 dB` below narration** (`duck_floor ~0.60`), followed by a post-`loudnorm` `apad/atrim` pass so **`av_drift_s <= 0.08s`** (`0.000s` target).

---

## 2. Unified Cinema Color Grade & Bold Semantic Caption Lock

- **Unified Cinema Color Grade (`color_grade` / `ORIGIN_LOOP_CINEMA_GRADE_VF`):**
  - Apply the consistent **Origin Loop Documentary Grade** across ALL `AI_CINEMATIC_CLIP` and `NANO_STILL` assets during ingest/compose: deep navy/teal shadows (`#070B14` / `#0B3B45`), crisp warm gold/amber highlights (`#FFD400` / `#FF7A00`), balanced contrast, and subtle edge vignette so Flow clips, Nano stills, 3D stages, maps, and whiteboards feel like one cohesive cinema film.
- **Bold Semantic Caption Palette (`Montserrat ExtraBold` / `Inter Black` ALL CAPS + high-contrast dark shadow/scrim):**
  - `#FFFFFF` (**Crisp White**) — standard narration & caption text
  - `#FFD400` (**Electric Yellow**) — active spoken word & key concepts
  - `#FF7A00` (**Signal Orange**) — numbers, dimensions, and engineering metrics
  - `#38BDF8` (**Blueprint Cyan**) — technical labels, vectors, and diagrams
  - `#E63946` (**Alert Crimson**) — rare danger, structural failure, or critical warning highlights only
  - Always align Whisper word timestamps against the verified ground-truth `studio.db` script via `align_captions_to_script()` (plus per-episode proper-noun glossary) and normalize via `normalize_origin_loop_captions()` (generous inter-word spacing `columnGap >= 20px`, unbreakable merged number+unit tokens like `99%`, `12–15%`, `200,000-TON`, `12 KNOTS`). **NEVER burn raw Whisper spelling guesses.**
- **Continuous Kinetic Typography & HUD Cleanliness Lock:**
  - At least **`70%` of scenes** MUST carry synchronized kinetic typography, captions, whiteboard annotations, 3D callouts, or map pins — **NEVER more than 2 consecutive dry scenes** without on-screen text/callouts.
  - Keep timed HUD elements tight: **`chapter_pill <= 3.8s`**, **`spec_stamp <= 4.8s`**, max **2–3 active overlays** at once.
  - **ZERO internal debug badges (`showDebugBadge = false`)**, **ZERO empty pre-rendered boxes** (every card/callout mounts strictly on its narration beat), and **ZERO random diagonal lines or strokes crossing behind/through text**.
- **Exact Word-Timestamp Keyframe Sync (`word_triggers`):**
  - Every visual cut AND every internal animation beat (each step reveal, vector arrow growth, water level rise, crack propagation, gauge sweep, and callout highlight) MUST be anchored strictly to the **exact spoken word timestamp** from ground-truth aligned `captions_normalized.json` / `word_timestamps.json` via `resolve_word_triggers()`. **BAN arbitrary fixed frame delays** (`frame 15, 45, 75`) for narration-driven beats.

---

## 3. 9+ Documentary Retention & Storytelling Locks (`#script`)

Every script MUST satisfy all Origin Loop retention locks:
1. **1-Line Angle Lock (`angle_statement`):** Lock ONE razor-sharp single-line `angle_statement` in `studio.db` BEFORE writing Line 1. Title, Thumbnail, and Line 1 MUST prove that exact angle through a curiosity gap with **zero verbatim phrase repetition**.
2. **First 30s & Minute-1 Density Lock:**
   - Open Line 1 with the sharpest paradox, problem, or number (zero greetings, zero channel intros, zero textbook definitions).
   - Ask the **Central Question (`?`) before `0:30`**.
   - Trim opening hero clips inside `0–10s` to **`3.0–4.0s`** for immediate momentum.
   - Enforce **Minute-1 Visual Density:** **`10–12` fresh visuals in Minute 1** for `long_form` (`11–14+` total scenes for `short`).
3. **Everyday Analogy Over Jargon:** Translate complex physics/engineering into one tactile everyday mental picture *before* introducing technical terminology.
4. **2-Source Verified Human & Historical Stakes (`#research`):** Cap research at **6–8 targeted searches**. Every scientific fact, date, dimension, and engineering number MUST be verified across **`>= 2` independent authoritative sources** and stored in `studio.db` (`facts` table). Zero invented numbers.
5. **3-Level Open Loops & Re-Hooks:**
   - **`long_form` (`16:9`, `1920×1080`, `30 FPS`, `10–12 min`, min `8+ min`, `5–7s` avg beat, max `10.0s`):**
     - Every chapter ends on an open question (**FORBID** *"In conclusion"*, *"Moving on to..."*, or *"Next let's look at..."*).
     - Plant micro-questions every **`60–90s`**.
     - Mandatory **40% Mark Re-Hook (`10–20s`)** escalating the stakes, plus a **75% Counter-Intuitive Twist Re-Hook**.
     - One natural **3-second mid-video Subscribe nudge at `4:00–6:00`**.
     - **30s Next-Video Bridge Outro:** Never summarize what they already watched — pitch the next Origin Loop video's unresolved question.
   - **`short` (`9:16`, `1080×1920`, `30 FPS`, `35–55s`, rapid `2–3s` cuts, max `4.0s`):**
     - Built 100% independently (NEVER sliced from Long-Form).
     - Strict **9:16 Mobile Safe-Zone Lock** (top `14%`, bottom `24%`, lower-right `15%` clear → `x: 0.08–0.84`, `y: 0.15–0.74`).
     - Close with a **seamless spoken & visual loop** feeding directly into Line 1 with zero trailing dead air.
6. **Zero Quality Drift:** Final act MUST match Act 1 in visual density, fresh pacing, sound design, and visual sharpness.

---

## 4. Origin Loop 9/10 Unified Visual System (`OriginLoopShort.tsx`) & Auto Prompt Guards (`#scene-plan`)

**HARD VISUAL LAW — BAN MS-PAINT RAW-SVG DIAGRAMS & EMPTY BLACK-VOID SLIDES:**
- **NEVER hand-code raw SVG stick-figure drawings** (`<rect>`, `<circle>`, `<polygon>` cranes, dams, ships, or flat circles-for-sand) in React/Remotion.
- **NEVER render empty dark-blue/black void stat cards or 2-line maps without real visual texture.**
- **Use Remotion (`remotion-composer/src/origin-loop/OriginLoopShort.tsx`) strictly for what it excels at: motion, 2.5D camera parallax, glowing word-synced callouts, animated force vectors, cinema transitions, and broadcast safe-zone captions OVER rich cinema footage and Nano Banana artwork.**

Tag every scene with **one** unified visual mode:

1. **`AI_CINEMATIC_CLIP` (`FLOW_CLIP`)** — *Google Flow / Veo / Omni Photorealistic Motion (`flow_dropin` default at `\$0` API cost)*
   - **Auto Prompt Guard & Absolute Integer Duration Lock:** Always use **whole integer seconds** (`3s`, `4s`, `5s`, `6s`, `8s` — **hard minimum `3s`**, max `8s` for Veo; **NEVER decimals** like `2.8s` or `3.4s`) with every prompt and automatically append *"Clean frame without text or watermarks."*
   - Drop `.mp4` files into `projects/<slug>/assets/hero_clips/<scene_id>.mp4` (audio auto-stripped, cinema-graded, normalized to `30 FPS`).
2. **`NANO_STILL` (`NANO_CUTAWAY`)** — *High-Detail Nano Banana 3D Isometric Cutaways, Cross-Sections & Photorealistic Stills*
   - **Replaces ALL raw-SVG diagrams and generic wireframe 3D:** Whenever narrating an internal mechanism, pressure force, cross-section, or comparison, generate a **high-detail stylized 3D isometric cutaway / studio engineering illustration** via Nano Banana (clean artwork, ZERO baked-in text) — then overlay **word-synced glowing spotlight rings, metric callout badges, and animated vector force arrows** via `OriginLoopShort.tsx` (`callouts[]` & `arrows[]`)!
   - **Auto Prompt Guard & Absolute Integer Duration Lock:** Always use **whole integer seconds** (`3s`, `4s`, `5s` — minimum `3s`, NEVER decimals) with every prompt and automatically append *"Strictly no text, no letters, no words, no numbers, no watermarks, no UI overlays."*
   - Drop images into `projects/<slug>/assets/images/<scene_id>.png`. **NEVER flat static holds** — always apply smooth 2.5D camera motion (`zoom_in`, `zoom_out`, `pan_left`, `pan_right`, `focus_push`).
3. **`EXPLAINER_MAP` (`SATELLITE_MAP`)** — *3D-Tilted Real Dark Satellite / Topographic Terrain + Glowing Route*
   - Always render over a real dark satellite/topographic terrain artwork inside a 3D perspective camera (`OriginLoopShort.tsx` `SATELLITE_MAP`), with animated glowing trajectory curves and pulsing radar pins — **NEVER 2 lines on an empty dark screen**.
4. **`CINEMA_STAT` (`CINEMA_STAT`)** — *Atmospheric Cinema-Backdrop Kinetic Metric (Max 1 per Short, Max 3 per Long-Form)*
   - Always backed by a deeply blurred, cinema-graded scene image + subtle blueprint grid + animated kinetic number counter — **NEVER a small text card floating in 80% empty black space**.
5. **`LIVE_WHITEBOARD` (Optional Physics-Only via Manim/PyCairo `math_animate.py`):**
   - Reserved ONLY for genuine animated fluid/physics equations where `NANO_CUTAWAY` + animated `ForceArrow` vectors aren't sufficient. Keep Gate #11 (zero >2 consecutive diagram repeats) and Gate #12 (anti-template-spam cap) enforced.

---

## 5. 2-Checkpoint Studio Workflow & Local Render Rules

- **Checkpoint 1 (Pre-Production Lock):** Lock `angle_statement` + Research (`<= 8` searches, 2-source verified) + Script + Scene Plan + Test & Compare SEO (`2–3` Titles `<= 65` chars + `2–3` mobile A/B/C Thumbnail prompts + description + `00:00` chapters + `350–480` char tags + `#originloop`). Sync to `studio.db`; user copies prompts via `python studio.py prompts <slug> --html`, drops media, and approves.
- **Autonomous Production (`#assets` → `#edit` → `#compose`):**
  - Generate live `Charon` TTS (`145–160 WPM`), extract Whisper word timestamps (`input_path`), normalize & audit captions, auto-ingest & cinema-grade Flow clips + Nano stills with **global cross-episode SHA-256 Zero-Reuse Lock**, render Remotion procedural/animated-still blocks with `--browser-executable=/opt/google/chrome/google-chrome --concurrency=3` (never heavy `OffthreadVideo` blur chains), composite lossless RGBA kinetic captions, master `-14` to `-15 LUFS` audio with post-`loudnorm` `apad/atrim` (`0.000s` drift).
- **Act-by-Act Long-Form Production Workflow (`3–4 min` per Act):**
  - For all 10–15 min Long-Form documentaries, author, render, and visually QA **Act-by-Act (`Act 1 → Act 2 → Act 3 → Act 4`, ~3–4 min per Act)** rather than generating 100+ scenes in a single rushed pass. Verify every Act maintains bespoke colored engineering visuals, exact `word_triggers` sync, and zero template spam before stitching the full master.
- **Checkpoint 2 (Expanded 12-Gate Hard QC & Delivery):**
  - Run **`python studio.py qc <slug>`** (`verify_origin_loop_qc` + **12-gate** editorial/technical audit including Gate #11 Zero Diagram Repetition & No Generic Wireframe Prisms + **Gate #12 Anti-Template-Spam Cap** + Script-Aligned Caption Audit) AND visually inspect **Act 1–4 sampled QA frames** via `read_file`. Log QC to `studio.db`, write `final_review.json` (`status: "pass"`), `render_report.json`, and `checkpoint_compose.json` (`status: "awaiting_human"`), then deliver `final.mp4`, `subtitles.srt`, and `studio.py seo <slug>`.

---

## 6. Daily Studio CLI (`studio.py`)

```bash
.venv/bin/python studio.py list                      # Episode dashboard: status, drops, duration, QC
.venv/bin/python studio.py prompts <slug> [--html]   # Auto-guarded prompts + 1-click Copy HTML board
.venv/bin/python studio.py check <slug>              # Verify dropped media + global SHA-256 lock
.venv/bin/python studio.py script <slug>             # View / --export / --import editable script
.venv/bin/python studio.py seo <slug>                # Copy-ready YouTube Title, Description, Tags
.venv/bin/python studio.py qc <slug>                 # Run expanded 12-gate 9+ Documentary Hard QC
.venv/bin/python studio.py search "<query>"          # Instant search across episodes, facts, prompts
.venv/bin/python studio.py backup                    # Timestamped SQL + JSON backup into backups/
```
