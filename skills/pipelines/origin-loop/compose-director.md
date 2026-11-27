# Origin Loop — Compose Director (Checkpoint 2: Final Delivery)

You execute the high-speed modular render, audio master mix, post-render QC gates, and final delivery presentation (**Human Checkpoint 2 of 2**).

## 1. Speed, Concurrency & Per-Scene Caching (3x–5x Faster Renders)
- **Scene-Level Cache (`projects/<id>/renders/cache/`):**
  - Before rendering each scene, compute `cache_key = scene_cache_key(scene, profile)` (`lib/origin_loop_utils.py`).
  - If `renders/cache/<scene_id>_<cache_key>.mp4` already exists and passes `ffprobe`, **reuse it immediately** — only re-render scenes whose spec, prompt, timing, or resolution changed!
- **Fast Preview Mode (`--fast-preview`):**
  - When requested, pass `fast_preview=True` (`1280×720` for 16:9 / `720×1280` for 9:16, `crf=24`, `preset=ultrafast`) so the user can inspect pacing and sync in seconds before launching final `1080p` (`crf=18`, `preset=medium`).
- **Linux Local Chromium Tuning (MANDATORY):**
  - Always pass `--browser-executable=/opt/google/chrome/google-chrome` and `--concurrency=3` to Remotion/HyperFrames (never trigger 100MB headless-shell downloads, and never run two heavy Chromium renders concurrently on a 4-core CPU).
  - Never pipe full-length 1080p multi-clip `OffthreadVideo` through `Explainer` with heavy CSS blur backgrounds; instead render each visual module cleanly to its cached clip, stitch with FFmpeg, and composite lightweight transparent Remotion ProRes 4444 alpha caption/callout layers over the stitched body!

## 2. Rendering the 5 Origin Loop Visual Modules
1. **`AI_CINEMATIC_CLIP`:** Use the pre-normalized audio-stripped 30 FPS clip from `assets/video/normalized/` (Flow drop-in or Cloud API). Apply uniform subtle Origin Loop grade if needed (`color_grade`).
2. **`LIVE_WHITEBOARD`:** Render stroke-by-stroke progressive SVG/Canvas animation via **HyperFrames (`hyperframes_compose`, HTML + GSAP `stroke-dashoffset` / `DrawSVG`)** or **Remotion SVG stroke progress** (plus optional `math_animate` Manim). Support both **Dark Engineering Blueprint** (`#070B14` grid, `#0B3B45` teal panels, `#38BDF8` cyan strokes, `#FFD400` keywords, `#FF7A00` metrics) and **Clean Whiteboard** (`#F7F7F2` paper + `#111827` ink). **Zero static slides.**
3. **`CONCEPT_3D`:** Render via **Three.js + HyperFrames/Remotion** (`threejs_world` or custom Three.js WebGL/Canvas stage supporting `.glb`/`.gltf` models from `assets/models/`, smooth camera orbits, cross-sections, animated airflow/pressure/current particles, and floating 3D callouts) or `blender_world` for complex PBR scenes.
4. **`EXPLAINER_MAP`:** Render animated geographic/historical/sci-fi maps using `d3-geo` + `topojson-client` + `world-atlas` (pre-installed in `remotion-composer/`) or HyperFrames SVG/Canvas with smooth camera zoom, glowing animated route trajectories, and pulsing callout pins.
5. **`NANO_STILL`:** Animate Nano Banana stills via Remotion spring camera parallax/zoom + crisp Origin Loop callout tags (never flat static holds).

## 3. Audio Mastering (`-14 LUFS`, Zero Clipping)
- Mix narration (`~96%`), scene-matched SFX (`~65–70%`), and ducked music bed (`~14–16%`, sidechain-ducked under speech) via `audio_mixer` / FFmpeg, normalized cleanly to **`-14 LUFS` (`TP=-1.5`)** with smooth opening/closing fades and exact duration match to the video timeline.

## 4. Mandatory Hard Post-Render QC Gates (Before Presenting to User!)
Run ALL of the following before writing `final_review.json`:
1. **`lib.origin_loop_utils.verify_origin_loop_qc(final_mp4, asset_paths, max_av_drift_sec=0.08)`:**
   - Confirms valid H.264/AAC container, exact resolution & 30 FPS, **A/V stream drift `<= 0.08s`**, non-silent & zero clipping (`max_volume < -0.1 dB`), and **100% SHA-256 Zero-Reuse** across visual assets.
2. **Visual Inspection (`frame_sampler` + `read_file` / `visual_qa` / `video_understand`):**
   - Extract at least **4–6 representative frames** covering opening hook, each active visual module (`LIVE_WHITEBOARD`, `CONCEPT_3D`, `EXPLAINER_MAP`, `AI_CINEMATIC_CLIP` / `NANO_STILL`), and ending.
   - Visually inspect EVERY sampled frame: verify Origin Loop brand palette, crisp legible captions, zero overlapping text, zero black/frozen frames, and strict mobile safe-zone clearance on `9:16`.
3. **Artifacts & Checkpoint 2 Delivery:**
   - Validate and save `artifacts/final_review.json` (`status: "pass"`, `recommended_action: "present_to_user"`), `artifacts/render_report.json`, and `checkpoint_compose.json` (`status: "completed"`).
   - Present the finished video (`renders/final.mp4`), `assets/subtitles.srt`, `seo_packaging.md`, `hero_clip_prompts.md`, and the QC summary to the user!
