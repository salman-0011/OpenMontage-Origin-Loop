# Origin Loop — Proposal Director (Checkpoint 1: Pre-Production Lock)

This is **Human Checkpoint 1 of 2** — the ONLY stop before full autonomous asset generation and rendering. Make it crisp, complete, and decision-ready.

## What You MUST Do Before Presenting Checkpoint 1
1. **Export Google Flow / Veo Prompt Sheet (Default `flow_dropin` Mode):**
   - Call `lib.origin_loop_utils.export_hero_clip_prompts(project_dir, scene_plan, fmt=format)` to generate **`projects/<project-id>/hero_clip_prompts.md`** and create **`projects/<project-id>/assets/hero_clips/`**.
   - Every `AI_CINEMATIC_CLIP` beat in `scene_plan.json` is listed with its exact scene ID, duration, aspect ratio (`16:9` or `9:16`), 100% text-free prompt, and drop-in filename (`assets/hero_clips/<scene_id>.mp4`).
2. **Itemize Real API Cost Estimate (Budget Governance):**
   - Default `flow_dropin` mode: **\$0.00 video API cost** (user generates Flow clips with Google AI Pro credits and drops them into `assets/hero_clips/`).
   - Itemize optional costs clearly: Nano Banana stills (`google_imagen` / `gemini_fal_image`), Gemini TTS `Charon` vs free local `piper_tts`, optional `cloud_api` video mode (`veo_video` / `gemini_omni_video` / `kling_o3_fal_video` / `wan_fal_video`) strictly capped by `config.yaml` (`budget.mode: cap`).
3. **Log Composition Runtime & Mode Decisions (`decision_log.json`):**
   - Respect OpenMontage's runtime governance contract: present both **Remotion** and **HyperFrames** (plus Manim/Three.js/Blender where used), recommend the Origin Loop hybrid split (**HyperFrames/GSAP** for `LIVE_WHITEBOARD` + `CONCEPT_3D` Three.js, **Remotion** for `NANO_STILL` spring motion + `EXPLAINER_MAP` + word-level kinetic captions, **FFmpeg** for clip normalization, audio mixing, and assembly), and record all `options_considered` in `decision_log.json`.

## Single Consolidated Review Presentation (Checkpoint 1)
Present ALL 5 items cleanly in one message and pause for approval:
1. **Research Summary:** Core mystery hook + count of 2-source verified claims (`research_brief.md` link).
2. **Audited Script Overview:** Format (`long_form` 10–12m vs `short` 35–55s), word count, hook lines, micro-cliffhangers, and 4:00–6:00 subscribe nudge (`script.json` link).
3. **Scene Plan & Visual Module Mix:** Breakdown count across `AI_CINEMATIC_CLIP`, `LIVE_WHITEBOARD`, `CONCEPT_3D`, `EXPLAINER_MAP`, `NANO_STILL`, average beat length, zero stock footage confirmed.
4. **Hero Clip Mode & Estimated Cost:**
   - Default: **Semi-Manual Google Flow Drop-In (`$0` video API)** — link `projects/<id>/hero_clip_prompts.md` and tell the user where to drop `.mp4` clips (`projects/<id>/assets/hero_clips/`), OR confirm if they want to switch to **Cloud Video API** (`veo_video` / `gemini_omni_video` / `kling_o3_fal_video` / `wan_fal_video`) with exact itemized USD estimate.
   - Ask if they want `--fast-preview` (720p quick pacing check) first or straight to `1080p`.
5. **SEO Titles & A/B Thumbnails:** 3 ranked titles + 2 mobile-readable A/B thumbnail concepts (`seo_packaging.md` link).

Wait for explicit human approval before writing `checkpoint_proposal.json` (`human_approved: true`) and launching autonomous production (`assets -> edit -> compose`).
