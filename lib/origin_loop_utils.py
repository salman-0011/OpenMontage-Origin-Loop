"""Deterministic helper utilities for the Origin Loop (@OriginLoop) pipeline.

Python = tools + persistence only (zero orchestration or creative decisions).
Provides:
  1. Google Flow / Veo prompt sheet export (`hero_clip_prompts.md`) mapped by scene ID.
  2. Semi-manual hero clip ingestion from `projects/<id>/assets/hero_clips/` with
     audio stripping, 30 FPS & resolution normalization, and SHA-256 zero-reuse checks.
  3. Content-addressed per-scene render caching + `--fast-preview` (720p) resolution helper.
  4. Hard Origin Loop QC verifier (SHA-256 zero-reuse, <= 0.08s A/V sync drift, loudness).
"""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
from pathlib import Path
from typing import Any

MANDATORY_NO_TEXT_GUARD = (
    "Strictly no text, no letters, no words, no numbers, no subtitles, no UI overlays, "
    "no watermarks, no stock-footage look, no blurry upscales."
)

_UNIT_MERGE_TOKENS = {
    "%", "percent", "percent.", "percent,", "°", "°c", "°f",
    "km", "km.", "km,", "m", "cm", "mm", "ft", "mi",
    "atm", "atm.", "atm,", "psi", "mpa", "gpa", "bar",
    "k", "m", "b", "t", "million", "billion", "trillion",
    "hz", "khz", "mhz", "ghz", "kw", "mw", "gw", "w", "v", "kv",
}
_CURRENCY_PREFIXES = {"$", "€", "£", "¥"}
_ORPHAN_UNIT_RE = re.compile(r"^(%|°|°[cCfF]|\$|€|£|¥|,[0-9]{3})$")


def normalize_origin_loop_captions(raw_words: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Normalize Whisper word tokens for Origin Loop kinetic captions.

    - Preserves explicit spaces between separate words and trims whitespace.
    - Merges numbers with attached units/symbols (e.g. '99' + '%'/'percent' -> '99%',
      '$' + '500' -> '$500', '800' + 'ATM' -> '800 ATM', '1' + ',000' -> '1,000')
      into a single unbreakable token so symbols never split across caption lines.
    - Marks sentence-ending punctuation with `pageBreakAfter: True`.
    """
    cleaned: list[dict[str, Any]] = []
    for item in raw_words:
        txt = re.sub(r"\s+", " ", str(item.get("word", "")).strip())
        if not txt:
            continue
        cleaned.append({
            "word": txt,
            "startMs": int(item["startMs"]),
            "endMs": int(item["endMs"]),
            "pageBreakAfter": bool(item.get("pageBreakAfter", False)),
        })

    merged: list[dict[str, Any]] = []
    i = 0
    while i < len(cleaned):
        cur = dict(cleaned[i])
        cur_w = cur["word"]

        # Case 1: Currency prefix token ('$' + '500' -> '$500')
        if cur_w in _CURRENCY_PREFIXES and i + 1 < len(cleaned):
            nxt = cleaned[i + 1]
            cur["word"] = f"{cur_w}{nxt['word']}"
            cur["endMs"] = nxt["endMs"]
            cur["pageBreakAfter"] = cur["pageBreakAfter"] or nxt["pageBreakAfter"]
            i += 2
            merged.append(cur)
            continue

        # Case 2: Numeric token followed by symbol/unit/comma chunk
        # e.g. '99' + 'percent' -> '99%', '99' + '%' -> '99%', '800' + 'atmospheres' stays separate,
        # '800' + 'ATM' -> '800\u00A0ATM', '1' + ',000' -> '1,000'
        if re.fullmatch(r"[\$€£¥]?\d[\d,\.]*", cur_w) and i + 1 < len(cleaned):
            nxt = cleaned[i + 1]
            nxt_w = nxt["word"]
            nxt_low = nxt_w.lower()
            if nxt_low in ("%", "percent", "percent.", "percent,"):
                punct = nxt_w[-1] if nxt_w[-1] in ".,!?" else ""
                cur["word"] = f"{cur_w}%{punct}"
                cur["endMs"] = nxt["endMs"]
                cur["pageBreakAfter"] = nxt["pageBreakAfter"] or punct in ".!?"
                i += 2
                merged.append(cur)
                continue
            if re.fullmatch(r",[0-9]{3}[.,!?]?", nxt_w):
                cur["word"] = f"{cur_w}{nxt_w}"
                cur["endMs"] = nxt["endMs"]
                cur["pageBreakAfter"] = nxt["pageBreakAfter"] or nxt_w.endswith((".", "!", "?"))
                i += 2
                merged.append(cur)
                continue
            if nxt_low in _UNIT_MERGE_TOKENS:
                sep = "" if nxt_w.startswith(("°", "%")) or nxt_low in ("k", "m", "b", "t") else "\u00A0"
                cur["word"] = f"{cur_w}{sep}{nxt_w}"
                cur["endMs"] = nxt["endMs"]
                cur["pageBreakAfter"] = nxt["pageBreakAfter"] or nxt_w.endswith((".", "!", "?"))
                i += 2
                merged.append(cur)
                continue

        if cur["word"].endswith((".", "!", "?")):
            cur["pageBreakAfter"] = True
        merged.append(cur)
        i += 1

    return merged


def audit_origin_loop_captions(words: list[dict[str, Any]]) -> dict[str, Any]:
    """Automated caption QC: flags orphaned %/currency symbols or glued words."""
    issues: list[str] = []
    for idx, item in enumerate(words):
        w = str(item.get("word", "")).strip()
        if not w:
            continue
        bare = w.strip(".,!?;:\"'()")
        if _ORPHAN_UNIT_RE.match(bare):
            issues.append(f"Caption token #{idx} is an orphaned symbol/unit ('{w}') — must be merged with its number.")
        # Detect accidentally glued multi-word tokens (e.g. 'EVERYKILOMETRE' or 'SUBSEAROUTES' or camelCase without space)
        if re.search(r"[a-z][A-Z]", bare) and bare not in ("YouTube", "iPhone", "JavaScript", "OpenMontage", "OriginLoop", "HyperFrames", "ThreeJS"):
            issues.append(f"Caption token #{idx} looks like glued words ('{w}').")
        if bare.isalpha() and len(bare) >= 18:
            issues.append(f"Caption token #{idx} is suspiciously long/glued ({len(bare)} chars: '{w}').")
    return {
        "passed": len(issues) == 0,
        "total_words": len(words),
        "issues": issues,
    }


def sha256_file(path: Path) -> str:
    """Compute SHA-256 digest of a file in chunks."""
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def resolve_format_profile(fmt: str = "long_form", fast_preview: bool = False) -> dict[str, Any]:
    """Return canonical resolution, aspect ratio, FPS, and encode preset for Origin Loop."""
    is_short = fmt in ("short", "shorts", "9:16")
    if fast_preview:
        width, height = (720, 1280) if is_short else (1280, 720)
        crf, preset = 24, "ultrafast"
    else:
        width, height = (1080, 1920) if is_short else (1920, 1080)
        crf, preset = 18, "medium"
    return {
        "format": "short" if is_short else "long_form",
        "aspect_ratio": "9:16" if is_short else "16:9",
        "width": width,
        "height": height,
        "resolution": f"{width}x{height}",
        "fps": 30,
        "crf": crf,
        "preset": preset,
        "fast_preview": fast_preview,
    }


def scene_cache_key(scene: dict[str, Any], profile: dict[str, Any], extra_salt: str = "") -> str:
    """Deterministic SHA-256 cache key for a single rendered scene clip."""
    payload = json.dumps(
        {
            "scene": scene,
            "resolution": profile["resolution"],
            "fps": profile["fps"],
            "fast_preview": profile["fast_preview"],
            "salt": extra_salt,
        },
        sort_keys=True,
        ensure_ascii=True,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def get_cached_scene_path(project_dir: Path, scene_id: str, cache_key: str) -> Path:
    """Return the path where a cached scene clip lives."""
    cache_dir = Path(project_dir) / "renders" / "cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    return cache_dir / f"{scene_id}_{cache_key}.mp4"


def _resolve_origin_loop_scenes(scene_plan: dict[str, Any]) -> list[dict[str, Any]]:
    """Read Origin Loop module-tagged scenes from metadata.origin_loop_scenes (schema-strict) or top-level scenes."""
    meta_scenes = (scene_plan.get("metadata") or {}).get("origin_loop_scenes")
    if isinstance(meta_scenes, list) and meta_scenes:
        return meta_scenes
    return scene_plan.get("scenes", [])


def export_hero_clip_prompts(
    project_dir: Path,
    scene_plan: dict[str, Any],
    fmt: str = "long_form",
) -> Path:
    """Export copy-pasteable Google Flow / Veo prompts mapped by scene ID.

    Writes `projects/<id>/hero_clip_prompts.md` and creates `assets/hero_clips/`.
    """
    pdir = Path(project_dir)
    drop_dir = pdir / "assets" / "hero_clips"
    drop_dir.mkdir(parents=True, exist_ok=True)
    aspect = "9:16" if fmt in ("short", "shorts", "9:16") else "16:9"

    scenes = _resolve_origin_loop_scenes(scene_plan)
    hero_scenes = [
        s for s in scenes
        if str(s.get("visual_module") or s.get("module") or "").upper() == "AI_CINEMATIC_CLIP"
    ]

    lines = [
        "# Origin Loop — Google Flow / Veo Hero Clip Prompt Sheet ($0 Video API Drop-In)",
        "",
        f"- **Format:** `{fmt}` (`{aspect}`, `30 FPS`)",
        f"- **Drop-In Folder:** `{drop_dir}`",
        f"- **Total `AI_CINEMATIC_CLIP` Beats:** `{len(hero_scenes)}`",
        "",
        "## How to Use (Semi-Manual Google Flow Mode)",
        "1. Paste each prompt below into **Google Flow (Veo)** using your Google AI Pro credits.",
        "2. Download the `.mp4` clip and save it with the **exact filename** listed under `Drop-In File`.",
        "3. When you reply to proceed, OpenMontage automatically detects every clip in `assets/hero_clips/`, "
        "strips its audio, normalizes resolution & 30 FPS, verifies SHA-256 uniqueness, and composites it into the timeline.",
        "",
        "---",
        "",
    ]

    if not hero_scenes:
        lines.append("_No `AI_CINEMATIC_CLIP` scenes were tagged in this scene plan._")
    else:
        for idx, sc in enumerate(hero_scenes, start=1):
            sid = sc.get("id") or f"scene_{idx:02d}"
            dur = sc.get("duration_seconds")
            if dur is None and "start_seconds" in sc and "end_seconds" in sc:
                dur = round(float(sc["end_seconds"]) - float(sc["start_seconds"]), 2)
            dur = dur or 6.0
            raw_prompt = (
                sc.get("veo_prompt")
                or sc.get("visual_prompt")
                or sc.get("description")
                or "Cinematic photorealistic engineering visualization."
            ).strip()
            if "no text" not in raw_prompt.lower():
                full_prompt = f"[{aspect} cinematic 35mm realism] {raw_prompt} {MANDATORY_NO_TEXT_GUARD}"
            else:
                full_prompt = raw_prompt
            lines.extend([
                f"## {idx}. `{sid}` ({dur}s — {aspect})",
                f"- **Drop-In File:** `assets/hero_clips/{sid}.mp4`",
                f"- **Beat Purpose:** {sc.get('beat_purpose') or sc.get('narration_excerpt') or sc.get('title') or 'Hero cinematic moment'}",
                "",
                "```text",
                full_prompt,
                "```",
                "",
            ])

    out_path = pdir / "hero_clip_prompts.md"
    out_path.write_text("\n".join(lines), encoding="utf-8")
    return out_path


def ingest_hero_clips(
    project_dir: Path,
    scene_plan: dict[str, Any],
    fmt: str = "long_form",
    fast_preview: bool = False,
) -> dict[str, Any]:
    """Auto-ingest `.mp4` clips dropped into `projects/<id>/assets/hero_clips/`.

    - Strips audio (`-an`), normalizes FPS (30) and exact resolution.
    - Caches normalized clips by source SHA-256 + profile so re-runs are instant.
    - Enforces SHA-256 Zero-Reuse Visual Lock across all ingested clips.
    """
    pdir = Path(project_dir)
    drop_dir = pdir / "assets" / "hero_clips"
    norm_dir = pdir / "assets" / "video" / "normalized"
    norm_dir.mkdir(parents=True, exist_ok=True)
    profile = resolve_format_profile(fmt=fmt, fast_preview=fast_preview)
    w, h, fps = profile["width"], profile["height"], profile["fps"]

    ingested: list[dict[str, Any]] = []
    missing: list[str] = []
    seen_hashes: dict[str, str] = {}
    duplicates: list[str] = []

    hero_scenes = [
        s for s in _resolve_origin_loop_scenes(scene_plan)
        if str(s.get("visual_module") or s.get("module") or "").upper() == "AI_CINEMATIC_CLIP"
    ]

    for idx, sc in enumerate(hero_scenes, start=1):
        sid = sc.get("id") or f"scene_{idx:02d}"
        src = drop_dir / f"{sid}.mp4"
        if not src.exists():
            # Allow .mov / .webm fallback matching exact scene ID
            alt = next((drop_dir / f"{sid}{ext}" for ext in (".mov", ".webm") if (drop_dir / f"{sid}{ext}").exists()), None)
            src = alt if alt is not None else src
        if not src.exists():
            missing.append(sid)
            continue

        src_sha = sha256_file(src)
        if src_sha in seen_hashes:
            duplicates.append(f"{sid} duplicates {seen_hashes[src_sha]} (SHA-256 {src_sha[:12]})")
            continue
        try:
            from lib.studio_db import find_global_sha256_conflict
            conflict = find_global_sha256_conflict(src_sha, exclude_slug=pdir.name, exclude_scene_id=sid)
            if conflict:
                duplicates.append(
                    f"{sid} duplicates {conflict['slug']}/{conflict['scene_id']} across episodes (SHA-256 {src_sha[:12]})"
                )
                continue
        except Exception:
            pass
        seen_hashes[src_sha] = sid

        out_path = norm_dir / f"{sid}_{w}x{h}_{src_sha[:10]}.mp4"
        cache_hit = out_path.exists() and out_path.stat().st_size > 10_000
        if not cache_hit:
            vf = (
                f"scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,"
                f"crop={w}:{h},fps={fps},setsar=1"
            )
            subprocess.run(
                [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-i", str(src),
                    "-vf", vf,
                    "-an",
                    "-c:v", "libx264", "-preset", profile["preset"], "-crf", str(profile["crf"]),
                    "-pix_fmt", "yuv420p",
                    str(out_path),
                ],
                check=True,
            )

        ingested.append({
            "scene_id": sid,
            "source_path": str(src),
            "normalized_path": str(out_path),
            "sha256": src_sha,
            "cache_hit": cache_hit,
            "resolution": profile["resolution"],
            "fps": fps,
            "audio_stripped": True,
        })

    if duplicates:
        raise ValueError(
            "[ORIGIN LOOP ZERO-REUSE LOCK BLOCKED] Duplicate hero clips detected:\n - "
            + "\n - ".join(duplicates)
        )

    return {
        "ingested": ingested,
        "missing": missing,
        "total_hero_scenes": len(hero_scenes),
        "profile": profile,
    }


def export_nano_still_prompts(
    project_dir: Path,
    scene_plan: dict[str, Any],
    seo_packaging: dict[str, Any] | None = None,
    fmt: str = "long_form",
) -> Path:
    """Export copy-pasteable Nano Banana image & A/B thumbnail prompts mapped by scene ID.

    Writes `projects/<id>/nano_still_prompts.md` and creates `assets/images/` + `assets/thumbnails/`.
    """
    pdir = Path(project_dir)
    img_dir = pdir / "assets" / "images"
    thumb_dir = pdir / "assets" / "thumbnails"
    img_dir.mkdir(parents=True, exist_ok=True)
    thumb_dir.mkdir(parents=True, exist_ok=True)
    aspect = "9:16" if fmt in ("short", "shorts", "9:16") else "16:9"

    scenes = _resolve_origin_loop_scenes(scene_plan)
    still_scenes = [
        s for s in scenes
        if str(s.get("visual_module") or s.get("module") or "").upper() == "NANO_STILL"
    ]
    thumbs = (seo_packaging or {}).get("thumbnails") or (seo_packaging or {}).get("ab_thumbnails") or []

    lines = [
        "# Origin Loop — Nano Banana Still & Thumbnail Prompt Sheet ($0 Image API Drop-In)",
        "",
        f"- **Format:** `{fmt}` (`{aspect}`)",
        f"- **Still Drop-In Folder:** `{img_dir}`",
        f"- **Thumbnail Drop-In Folder:** `{thumb_dir}`",
        f"- **Total `NANO_STILL` Beats:** `{len(still_scenes)}` | **A/B Thumbnails:** `{len(thumbs)}`",
        "",
        "## How to Use (Semi-Manual Nano Banana Drop-In Mode)",
        "1. Paste each prompt below into **Nano Banana / Google AI Pro / Flow**.",
        "2. Save each generated image (`.png`, `.jpg`, or `.webp`) using the **exact filename** under `Drop-In File`.",
        "3. When you reply to proceed, OpenMontage automatically detects every image in `assets/images/`, "
        "checks HD resolution and SHA-256 uniqueness (Zero-Reuse Lock), normalizes aspect ratio, and animates it with Remotion spring camera motion.",
        "",
        "---",
        "",
    ]

    if not still_scenes:
        lines.append("_No `NANO_STILL` scenes were tagged in this scene plan._\n")
    else:
        for idx, sc in enumerate(still_scenes, start=1):
            sid = sc.get("id") or f"scene_{idx:02d}"
            raw_prompt = (
                sc.get("image_prompt")
                or sc.get("visual_prompt")
                or sc.get("description")
                or "Photorealistic high-detail engineering cutaway visualization."
            ).strip()
            if "no text" not in raw_prompt.lower():
                full_prompt = f"[{aspect} cinematic photorealistic still] {raw_prompt} {MANDATORY_NO_TEXT_GUARD}"
            else:
                full_prompt = raw_prompt
            lines.extend([
                f"## {idx}. `{sid}` ({aspect})",
                f"- **Drop-In File:** `assets/images/{sid}.png` *(also accepts `.jpg` / `.webp`)*",
                f"- **Beat Purpose:** {sc.get('beat_purpose') or sc.get('narration_excerpt') or sc.get('title') or 'High-detail cutaway still'}",
                f"- **Planned Camera Motion:** `{sc.get('camera_motion') or 'zoom_in_parallax'}`",
                "",
                "```text",
                full_prompt,
                "```",
                "",
            ])

    if thumbs:
        lines.extend(["---", "", "## A/B Mobile-Readable Thumbnail Backgrounds (16:9)", ""])
        for idx, th in enumerate(thumbs, start=1):
            label = "thumb_a_bg" if idx == 1 else f"thumb_{chr(96 + idx)}_bg"
            raw_p = str(th.get("nano_banana_prompt") or th.get("prompt") or "").strip()
            if raw_p and "no text" not in raw_p.lower():
                raw_p = f"[16:9 high-CTR uncluttered focal subject] {raw_p} {MANDATORY_NO_TEXT_GUARD}"
            lines.extend([
                f"### Thumbnail {chr(64 + idx)} — `{th.get('headline') or th.get('concept') or label}`",
                f"- **Drop-In File:** `assets/thumbnails/{label}.png`",
                "",
                "```text",
                raw_p or f"[16:9 dramatic Origin Loop focal subject] {MANDATORY_NO_TEXT_GUARD}",
                "```",
                "",
            ])

    out_path = pdir / "nano_still_prompts.md"
    out_path.write_text("\n".join(lines), encoding="utf-8")
    return out_path


def ingest_nano_stills(
    project_dir: Path,
    scene_plan: dict[str, Any],
    fmt: str = "long_form",
    fast_preview: bool = False,
) -> dict[str, Any]:
    """Auto-ingest Nano Banana stills dropped into `projects/<id>/assets/images/`.

    - Detects `<scene_id>.png|.jpg|.jpeg|.webp` mapped to each `NANO_STILL` scene.
    - Enforces minimum HD resolution (`>= 1024px` wide for 16:9, `>= 720px` wide for 9:16).
    - Enforces SHA-256 Zero-Reuse Visual Lock across all ingested stills.
    - Caches aspect-fitted normalized PNGs in `assets/images/normalized/`.
    """
    from PIL import Image, ImageOps

    pdir = Path(project_dir)
    img_dir = pdir / "assets" / "images"
    norm_dir = img_dir / "normalized"
    norm_dir.mkdir(parents=True, exist_ok=True)
    profile = resolve_format_profile(fmt=fmt, fast_preview=fast_preview)
    w, h = profile["width"], profile["height"]
    min_w = 720 if profile["format"] == "short" else 1024

    still_scenes = [
        s for s in _resolve_origin_loop_scenes(scene_plan)
        if str(s.get("visual_module") or s.get("module") or "").upper() == "NANO_STILL"
    ]

    ingested: list[dict[str, Any]] = []
    missing: list[str] = []
    seen_hashes: dict[str, str] = {}
    duplicates: list[str] = []
    low_res: list[str] = []

    for idx, sc in enumerate(still_scenes, start=1):
        sid = sc.get("id") or f"scene_{idx:02d}"
        src = next(
            (img_dir / f"{sid}{ext}" for ext in (".png", ".jpg", ".jpeg", ".webp") if (img_dir / f"{sid}{ext}").exists()),
            None,
        )
        if src is None:
            missing.append(sid)
            continue

        src_sha = sha256_file(src)
        if src_sha in seen_hashes:
            duplicates.append(f"{sid} duplicates {seen_hashes[src_sha]} (SHA-256 {src_sha[:12]})")
            continue
        try:
            from lib.studio_db import find_global_sha256_conflict
            conflict = find_global_sha256_conflict(src_sha, exclude_slug=pdir.name, exclude_scene_id=sid)
            if conflict:
                duplicates.append(
                    f"{sid} duplicates {conflict['slug']}/{conflict['scene_id']} across episodes (SHA-256 {src_sha[:12]})"
                )
                continue
        except Exception:
            pass
        seen_hashes[src_sha] = sid

        with Image.open(src) as im:
            iw, ih = im.size
            if iw < min_w:
                low_res.append(f"{sid} ({src.name}) width {iw}px < {min_w}px minimum")
            out_path = norm_dir / f"{sid}_{w}x{h}_{src_sha[:10]}.png"
            cache_hit = out_path.exists() and out_path.stat().st_size > 1_000
            if not cache_hit:
                fitted = ImageOps.fit(im.convert("RGB"), (w, h), method=Image.Resampling.LANCZOS)
                fitted.save(out_path, format="PNG")

        ingested.append({
            "scene_id": sid,
            "source_path": str(src),
            "normalized_path": str(out_path),
            "sha256": src_sha,
            "source_resolution": f"{iw}x{ih}",
            "normalized_resolution": profile["resolution"],
            "cache_hit": cache_hit,
        })

    if duplicates:
        raise ValueError(
            "[ORIGIN LOOP ZERO-REUSE LOCK BLOCKED] Duplicate Nano stills detected:\n - "
            + "\n - ".join(duplicates)
        )
    if low_res:
        raise ValueError(
            "[ORIGIN LOOP RESOLUTION LOCK BLOCKED] Low-resolution stills detected:\n - "
            + "\n - ".join(low_res)
        )

    thumb_dir = pdir / "assets" / "thumbnails"
    thumbs_found = sorted(
        str(p) for p in thumb_dir.glob("thumb_*.*")
        if p.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp")
    ) if thumb_dir.exists() else []

    return {
        "ingested": ingested,
        "missing": missing,
        "thumbnails_found": thumbs_found,
        "total_still_scenes": len(still_scenes),
        "profile": profile,
    }


def _probe_stream_duration(mp4_path: Path, stream_spec: str) -> float:
    out = subprocess.check_output(
        [
            "ffprobe", "-v", "error", "-select_streams", stream_spec,
            "-show_entries", "stream=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(mp4_path),
        ],
        text=True,
    ).strip()
    if not out or out == "N/A":
        out = subprocess.check_output(
            [
                "ffprobe", "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                str(mp4_path),
            ],
            text=True,
        ).strip()
    return float(out.splitlines()[0])


def verify_origin_loop_qc(
    mp4_path: Path,
    asset_paths: list[Path] | None = None,
    caption_words: list[dict[str, Any]] | None = None,
    max_av_drift_sec: float = 0.08,
) -> dict[str, Any]:
    """Run hard Origin Loop post-render QC gates:
    1. Container, resolution, FPS, codec probe.
    2. Audio/Video stream duration lock (<= 0.08s drift).
    3. Loudness & clipping check (`volumedetect`).
    4. SHA-256 Zero-Reuse Visual Lock across all referenced visual asset paths.
    5. Caption token audit (no orphaned %/currency tokens, no glued words).
    """
    mp4 = Path(mp4_path)
    errors: list[str] = []

    if not mp4.exists() or mp4.stat().st_size < 10_000:
        return {"passed": False, "errors": [f"Output MP4 missing or too small: {mp4}"]}

    probe = json.loads(
        subprocess.check_output(
            [
                "ffprobe", "-v", "error",
                "-show_entries", "format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt",
                "-of", "json",
                str(mp4),
            ],
            text=True,
        )
    )
    v_stream = next((s for s in probe.get("streams", []) if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in probe.get("streams", []) if s.get("codec_type") == "audio"), None)
    if not v_stream:
        errors.append("Missing video stream.")
    if not a_stream:
        errors.append("Missing audio stream.")

    v_dur = _probe_stream_duration(mp4, "v:0") if v_stream else 0.0
    a_dur = _probe_stream_duration(mp4, "a:0") if a_stream else 0.0
    av_drift = abs(v_dur - a_dur)
    if v_stream and a_stream and av_drift > max_av_drift_sec:
        errors.append(f"A/V stream drift {av_drift:.3f}s exceeds {max_av_drift_sec:.2f}s lock (V={v_dur:.3f}s, A={a_dur:.3f}s).")

    # Loudness & clipping check
    vd_proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", str(mp4), "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True,
        text=True,
    )
    mean_db, max_db = None, None
    for line in vd_proc.stderr.splitlines():
        if "mean_volume:" in line:
            mean_db = float(line.split("mean_volume:")[1].split("dB")[0].strip())
        if "max_volume:" in line:
            max_db = float(line.split("max_volume:")[1].split("dB")[0].strip())
    if mean_db is not None and mean_db < -45.0:
        errors.append(f"Audio track appears near-silent (mean_volume={mean_db} dB).")
    if max_db is not None and max_db > -0.1:
        errors.append(f"Audio clipping detected (max_volume={max_db} dB).")

    # SHA-256 Zero-Reuse Visual Lock
    seen: dict[str, str] = {}
    for ap in asset_paths or []:
        p = Path(ap)
        if not p.exists():
            continue
        digest = sha256_file(p)
        if digest in seen:
            errors.append(f"Zero-Reuse Visual Lock failed: {p.name} duplicates {seen[digest]} ({digest[:12]}).")
        else:
            seen[digest] = p.name

    # Caption token integrity audit (orphaned %/$ symbols or glued words)
    caption_audit = audit_origin_loop_captions(caption_words) if caption_words is not None else None
    if caption_audit and not caption_audit["passed"]:
        errors.extend(caption_audit["issues"])

    return {
        "passed": len(errors) == 0,
        "errors": errors,
        "video_duration_s": round(v_dur, 3),
        "audio_duration_s": round(a_dur, 3),
        "av_drift_s": round(av_drift, 4),
        "resolution": f"{v_stream.get('width')}x{v_stream.get('height')}" if v_stream else None,
        "fps": v_stream.get("r_frame_rate") if v_stream else None,
        "mean_volume_db": mean_db,
        "max_volume_db": max_db,
        "unique_assets_verified": len(seen),
        "caption_audit": caption_audit,
        "file_size_bytes": mp4.stat().st_size,
    }
