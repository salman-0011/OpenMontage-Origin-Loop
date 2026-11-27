# Origin Loop — Asset Director (Autonomous Production)

Once Checkpoint 1 is approved, acquire and prepare **all** custom assets autonomously with **parallel execution where safe**, **content-hash caching**, **ZERO stock/archival footage**, and **100% SHA-256 Zero-Reuse enforcement**.

## 1. Voiceover & Word-Level Timestamps (Run First — Locks Real Timing)
- **Primary (when `GOOGLE_API_KEY` is configured):** `gemini_tts` with voice **`Charon`** (`model_id: "gemini-3.8-flash-tts"`).
- **Backup / Free Local (`$0.00`):** `piper_tts` (local offline neural voice) or optional `elevenlabs_tts` if user explicitly chooses it.
- Write narration to `projects/<id>/assets/audio/narration.wav` and immediately extract word-level timestamps with `transcriber` (`faster-whisper`) → `assets/audio/transcript_words.json` + `assets/subtitles.srt`.
- Verify every word timestamp against the source script and fix any ASR typos while preserving exact timings.

## 2. `AI_CINEMATIC_CLIP` Acquisition (Two Switchable Modes)
- **Mode A — `flow_dropin` (DEFAULT, `$0` Video API):**
  - Run `lib.origin_loop_utils.ingest_hero_clips(project_dir, scene_plan, fmt=format, fast_preview=fast_preview)`.
  - Automatically detects `.mp4`/`.mov`/`.webm` files in `projects/<id>/assets/hero_clips/<scene_id>.mp4`, strips clip audio (`-an`), normalizes to exact `30 FPS` and target resolution (`1920×1080` or `1080×1920`, or `720p` in `--fast-preview`), caches normalized outputs by SHA-256, and blocks any duplicate SHA-256 clips.
  - If any planned `AI_CINEMATIC_CLIP` file is missing in `assets/hero_clips/`, report the missing scene IDs clearly (never silently substitute stock footage!).
- **Mode B — `cloud_api` (OPTIONAL, Budget-Capped):**
  - Route via `video_selector` or call the approved provider directly (`veo_video` preferred -> `gemini_omni_video` / `gemini_omni_fal` -> `kling_o3_fal_video` -> `wan_fal_video` -> `ltx_api_video` / `ltx_video_local`).
  - Always check `cost_tracker` reserve before submitting paid video jobs and normalize outputs (strip audio, match 30 FPS + resolution).

## 3. `NANO_STILL` & A/B Thumbnails (Flow Drop-In Default or Cloud Nano Banana API)
- **Mode A — `flow_dropin` (DEFAULT, `$0` Image API):**
  - Run `lib.origin_loop_utils.ingest_nano_stills(project_dir, scene_plan, fmt=format, fast_preview=fast_preview)`.
  - Automatically detects `<scene_id>.{png,jpg,jpeg,webp}` files dropped into `projects/<id>/assets/images/` (and `assets/thumbnails/thumb_*.*`), validates HD minimum width (`>= 1024px` for 16:9, `>= 720px` for 9:16), enforces SHA-256 Zero-Reuse Lock, and caches aspect-fitted PNGs in `assets/images/normalized/`.
  - If any planned `NANO_STILL` file is missing and `cloud_api` is not enabled, report the exact missing scene IDs clearly (never silently substitute stock photos!).
- **Mode B — `cloud_api` (OPTIONAL, when billing / `FAL_KEY` is active):**
  - Generate unique 100% text-free stills via `google_imagen` (`gemini-nano-banana-2.1` / `gemini-3-pro-image`) or `gemini_fal_image` (`fal-ai/nano-banana-pro`) — in parallel batches where rate limits allow.
  - Save to `projects/<id>/assets/images/<scene_id>.png` and A/B thumbnail bases to `projects/<id>/assets/thumbnails/thumb_a_bg.png` and `thumb_b_bg.png`, cached by prompt + aspect ratio SHA-256.

## 4. `CONCEPT_3D` & `LIVE_WHITEBOARD` Assets
- For `CONCEPT_3D` scenes needing external `.glb`/`.gltf` models, place models in `projects/<id>/assets/models/` using `threejs_asset_catalog` (CC0 local/catalog) or optional `fal_3d` (text/image-to-GLB), or author deterministic procedural Three.js/Blender geometry directly via `threejs_world` / `blender_world`.
- For `LIVE_WHITEBOARD` scenes needing mathematical equations/curves, optionally pre-render transparent clips via `math_animate` (Manim) or prepare HyperFrames/GSAP SVG stroke specs for `compose`.
- For complex engineering flowcharts, optionally generate crisp SVG foundations via `diagram_gen`.

## 5. Music & Sound Effects (Zero Dry Cuts)
- Check `music_library/` first (`music_library` tool); otherwise source royalty-free ambient/electronic score via `pixabay_music`, `freesound_music` (engineering clicks, whooshes, sub-hits), or generate via `google_music` / `fal_elevenlabs_music`.
- Save music bed to `projects/<id>/assets/music/` and SFX to `projects/<id>/assets/sfx/`.

## 6. Hard Zero-Reuse & Manifest Verification
- Compute SHA-256 for every image and video clip in `asset_manifest.json`. If ANY two scenes share an identical file hash, **STOP** and regenerate a fresh unique visual.
- Write `projects/<id>/artifacts/asset_manifest.json` (schema-valid). No human stop here — flow straight to `edit`.
