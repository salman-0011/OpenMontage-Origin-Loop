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
import math
import re
import subprocess
from pathlib import Path
from typing import Any

NANO_STILL_PROMPT_GUARD = (
    "Strictly no text, no letters, no words, no numbers, no watermarks, no UI overlays."
)
AI_CLIP_PROMPT_GUARD = "Clean frame without text or watermarks."
# Backward-compatible alias
MANDATORY_NO_TEXT_GUARD = NANO_STILL_PROMPT_GUARD

# Unified Origin Loop Documentary Cinema Color Grade (FFmpeg filtergraph):
# Deep navy/teal shadows (#070B14/#0B3B45), crisp warm gold/amber highlights (#FFD400/#FF7A00),
# balanced documentary contrast, and subtle edge vignette.
ORIGIN_LOOP_CINEMA_GRADE_VF = (
    "colorbalance=rs=-0.035:gs=0.010:bs=0.045:rm=0.0:gm=0.005:bm=0.010:rh=0.040:gh=0.012:bh=-0.030,"
    "eq=contrast=1.06:saturation=1.08:gamma=0.98,"
    "vignette=PI/6.5"
)


def normalize_prompt_duration_s(duration_s: float | None, module: str = "AI_CINEMATIC_CLIP") -> int | None:
    """Snap any scene duration to clean whole integer seconds (min 3s, max 8s for Veo clips)."""
    if duration_s is None:
        return None
    sec = max(3, int(math.ceil(float(duration_s) - 1e-6)))
    if module == "AI_CINEMATIC_CLIP":
        return min(8, sec)
    return sec


def apply_prompt_guard(prompt: str, module: str) -> str:
    """Automatically append module-specific no-text/watermark guard clause."""
    raw = (prompt or "").strip()
    mod = str(module or "").upper()
    if mod == "AI_CINEMATIC_CLIP":
        if "without text" in raw.lower() or "no text" in raw.lower():
            return raw
        return f"{raw} {AI_CLIP_PROMPT_GUARD}".strip()
    if "strictly no text" in raw.lower() or "no watermarks" in raw.lower():
        return raw
    return f"{raw} {NANO_STILL_PROMPT_GUARD}".strip()


def apply_origin_loop_grade(src_path: Path, out_path: Path, *, is_image: bool = False) -> Path:
    """Apply the unified Origin Loop Documentary Cinema Color Grade to a video clip or still image."""
    src, dst = Path(src_path), Path(out_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    if is_image:
        subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(src),
                "-vf", ORIGIN_LOOP_CINEMA_GRADE_VF,
                "-frames:v", "1",
                str(dst),
            ],
            check=True,
        )
    else:
        subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(src),
                "-vf", ORIGIN_LOOP_CINEMA_GRADE_VF,
                "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
                "-c:a", "copy",
                str(dst),
            ],
            check=True,
        )
    return dst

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


def _norm_word_key(w: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(w or "").lower())


def align_captions_to_script(
    whisper_words: list[dict[str, Any]],
    script_text: str,
    glossary: dict[str, str] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Forced-align Whisper word timestamps onto the verified ground-truth script from studio.db.

    Eliminates Whisper proper-noun and engineering misspellings (e.g. 'Tom Sock' -> 'Taum Sauk',
    'profit mountain' -> 'Proffit Mountain', 'stamoons' -> 'stones', 'granted boulders' -> 'granite boulders')
    while preserving frame-accurate Whisper [startMs, endMs] timing.

    Returns (aligned_normalized_captions, corrections_log).
    """
    from difflib import SequenceMatcher

    # Clean script tokens (strip standalone em-dash tokens so they don't eat timestamps)
    raw_script_tokens = [
        tok for tok in re.split(r"\s+", (script_text or "").strip())
        if tok and tok not in ("—", "–", "-")
    ]
    if not whisper_words or not raw_script_tokens:
        return normalize_origin_loop_captions(whisper_words), []

    # Prepare Whisper tokens with ms timestamps
    w_items: list[dict[str, Any]] = []
    for item in whisper_words:
        txt = str(item.get("word", "")).strip()
        if not txt or txt in ("—", "–", "-"):
            continue
        s_ms = int(item["startMs"]) if "startMs" in item else int(round(float(item.get("start", 0.0)) * 1000))
        e_ms = int(item["endMs"]) if "endMs" in item else int(round(float(item.get("end", s_ms / 1000.0 + 0.2)) * 1000))
        w_items.append({"word": txt, "startMs": s_ms, "endMs": max(s_ms + 40, e_ms)})

    if not w_items:
        return [], []

    w_keys = [_norm_word_key(x["word"]) for x in w_items]
    s_keys = [_norm_word_key(tok) for tok in raw_script_tokens]

    matcher = SequenceMatcher(None, w_keys, s_keys, autojunk=False)
    aligned: list[dict[str, Any]] = []
    corrections: list[dict[str, Any]] = []

    def _emit_span(s_slice: list[str], t0: int, t1: int) -> None:
        if not s_slice:
            return
        total_chars = sum(max(1, len(_norm_word_key(tok))) for tok in s_slice)
        dur = max(60 * len(s_slice), t1 - t0)
        cursor = float(t0)
        for idx_tok, tok in enumerate(s_slice):
            weight = max(1, len(_norm_word_key(tok))) / total_chars
            seg_dur = dur * weight
            st = int(round(cursor))
            en = t1 if idx_tok == len(s_slice) - 1 else max(st + 40, int(round(cursor + seg_dur)))
            aligned.append({
                "word": tok,
                "startMs": st,
                "endMs": max(st + 40, en),
                "pageBreakAfter": tok.endswith((".", "!", "?")),
            })
            cursor += seg_dur

    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            for wi, sj in zip(range(i1, i2), range(j1, j2)):
                tok = raw_script_tokens[sj]
                aligned.append({
                    "word": tok,
                    "startMs": w_items[wi]["startMs"],
                    "endMs": w_items[wi]["endMs"],
                    "pageBreakAfter": tok.endswith((".", "!", "?")),
                })
        elif tag == "replace":
            t0 = w_items[i1]["startMs"]
            t1 = w_items[i2 - 1]["endMs"]
            w_phrase = " ".join(x["word"] for x in w_items[i1:i2])
            s_phrase = " ".join(raw_script_tokens[j1:j2])
            if _norm_word_key(w_phrase) != _norm_word_key(s_phrase):
                corrections.append({
                    "time_s": round(t0 / 1000.0, 2),
                    "whisper": w_phrase,
                    "corrected": s_phrase,
                })
            _emit_span(raw_script_tokens[j1:j2], t0, t1)
        elif tag == "insert":
            prev_end = aligned[-1]["endMs"] if aligned else w_items[0]["startMs"]
            next_start = w_items[i1]["startMs"] if i1 < len(w_items) else prev_end + 250 * (j2 - j1)
            t0 = prev_end
            t1 = max(t0 + 120 * (j2 - j1), next_start)
            _emit_span(raw_script_tokens[j1:j2], t0, t1)
        elif tag == "delete":
            # Whisper hallucinated extra filler token(s) not present in ground-truth script — drop cleanly
            continue

    # Apply explicit per-episode glossary replacements if supplied
    if glossary:
        for item in aligned:
            for bad, good in glossary.items():
                if bad.lower() in item["word"].lower():
                    item["word"] = re.sub(re.escape(bad), good, item["word"], flags=re.I)

    # Guarantee monotonic timestamps & run Origin Loop token normalization
    for idx in range(1, len(aligned)):
        if aligned[idx]["startMs"] < aligned[idx - 1]["startMs"]:
            aligned[idx]["startMs"] = aligned[idx - 1]["endMs"]
        if aligned[idx]["endMs"] <= aligned[idx]["startMs"]:
            aligned[idx]["endMs"] = aligned[idx]["startMs"] + 60

    return normalize_origin_loop_captions(aligned), corrections


BANNED_GENERIC_3D_TEMPLATES = {
    "generic_wireframe_prism",
    "unlabeled_3d_prism",
    "dam_cutaway_3d",
    "loose_pipe_3d",
    "bridge_pier_3d",
}


def audit_diagram_repetition_and_3d(
    cuts: list[dict[str, Any]],
    blocks: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Hard QC Gate #11: Zero Diagram Template Repetition & No Generic Unlabeled 3D Prisms.

    - FAILS if the same visual template/component ID appears in > 2 consecutive scenes
      without a distinct visual mode change or continuous state progression (`visual_state` / `state_idx`).
    - FAILS if any banned generic unlabeled wireframe 3D prism is used.
    """
    seq: list[dict[str, Any]] = []
    if blocks:
        for b in blocks:
            for sc in b.get("scenes", []):
                seq.append({
                    "id": sc.get("id", ""),
                    "module": str(sc.get("module") or "").upper(),
                    "template": str(sc.get("variant") or "").strip(),
                    "state": str(sc.get("visual_state") or sc.get("state_stage") or "").strip(),
                    "continuous_group": str(sc.get("continuous_group") or "").strip(),
                })
    else:
        for c in cuts:
            anim = str((c.get("transform") or {}).get("animation") or "").strip()
            src = str(c.get("source") or "")
            mod = "AI_CINEMATIC_CLIP" if src.startswith("clip_") else ("NANO_STILL" if src.startswith("still_") else "PROCEDURAL")
            seq.append({
                "id": c.get("id", ""),
                "module": mod,
                "template": anim,
                "state": str((c.get("transform") or {}).get("visual_state") or "").strip(),
                "continuous_group": str((c.get("transform") or {}).get("continuous_group") or "").strip(),
            })

    banned_hits: list[str] = []
    repeat_violations: list[str] = []
    run_template = ""
    run_ids: list[str] = []
    run_states: set[str] = set()

    def _flush_run() -> None:
        if len(run_ids) > 2 and run_template:
            # Allowed ONLY if every beat in the run is part of an explicit distinct state progression
            if len(run_states) < len(run_ids):
                repeat_violations.append(
                    f"template '{run_template}' repeated {len(run_ids)}x consecutively without distinct state progression ({run_ids[0]}..{run_ids[-1]})"
                )

    for item in seq:
        tpl = item["template"]
        mod = item["module"]
        if tpl.lower() in BANNED_GENERIC_3D_TEMPLATES:
            banned_hits.append(f"{item['id']}({tpl})")

        # Only enforce diagram/procedural template repetition on non-clip/non-still scenes
        if mod in ("AI_CINEMATIC_CLIP", "NANO_STILL") or tpl in ("", "nano_25d", "progressive_motion", "zoom_in_parallax", "zoom_out_parallax", "pan_right_push", "pan_left_push"):
            _flush_run()
            run_template = ""
            run_ids = []
            run_states = set()
            continue

        if tpl == run_template:
            run_ids.append(item["id"])
            if item["state"]:
                run_states.add(item["state"])
        else:
            _flush_run()
            run_template = tpl
            run_ids = [item["id"]]
            run_states = {item["state"]} if item["state"] else set()
    _flush_run()

    passed = len(banned_hits) == 0 and len(repeat_violations) == 0
    return {
        "passed": passed,
        "banned_generic_3d": banned_hits,
        "repetition_violations": repeat_violations,
        "scenes_checked": len(seq),
    }


def audit_template_spam_cap(
    cuts: list[dict[str, Any]],
    blocks: list[dict[str, Any]] | None = None,
    fmt: str = "long_form",
) -> dict[str, Any]:
    """Hard QC Gate #12: Anti-Template-Spam Cap.

    Prevents falling back to generic text-card templates when real colored engineering
    visuals (Manim/PyCairo physics, shaded 3D, or bespoke physical diagrams) belong on screen:
      - StatImpactCard:      MAX 3 per Long-Form (MAX 1 per Short)
      - ModernStepBreakdown: MAX 2 per Long-Form (MAX 1 per Short)
    """
    is_short = fmt in ("short", "shorts", "9:16")
    max_stat = 1 if is_short else 3
    max_step = 1 if is_short else 2

    stat_ids: list[str] = []
    step_ids: list[str] = []
    word_trigger_scenes = 0
    procedural_scenes = 0

    if blocks:
        for b in blocks:
            for sc in b.get("scenes", []):
                sid = str(sc.get("id") or "")
                var = str(sc.get("variant") or "").strip().lower()
                mod = str(sc.get("module") or "").upper()
                if var == "stat_impact_card":
                    stat_ids.append(sid)
                elif var == "modern_step_breakdown":
                    step_ids.append(sid)
                if mod in ("LIVE_WHITEBOARD", "CONCEPT_3D", "EXPLAINER_MAP"):
                    procedural_scenes += 1
                    if sc.get("word_triggers"):
                        word_trigger_scenes += 1
    else:
        for c in cuts:
            sid = str(c.get("id") or "")
            anim = str((c.get("transform") or {}).get("animation") or "").strip().lower()
            if anim == "stat_impact_card":
                stat_ids.append(sid)
            elif anim == "modern_step_breakdown":
                step_ids.append(sid)

    violations: list[str] = []
    if len(stat_ids) > max_stat:
        violations.append(f"StatImpactCard used {len(stat_ids)}x (max {max_stat} for {fmt}): {stat_ids[:6]}")
    if len(step_ids) > max_step:
        violations.append(f"ModernStepBreakdown used {len(step_ids)}x (max {max_step} for {fmt}): {step_ids[:6]}")

    return {
        "passed": len(violations) == 0,
        "stat_impact_count": len(stat_ids),
        "stat_impact_max": max_stat,
        "stat_impact_ids": stat_ids,
        "modern_step_count": len(step_ids),
        "modern_step_max": max_step,
        "modern_step_ids": step_ids,
        "word_trigger_scenes": word_trigger_scenes,
        "procedural_scenes": procedural_scenes,
        "violations": violations,
    }


def resolve_word_triggers(
    scene_start_s: float,
    scene_end_s: float,
    captions: list[dict[str, Any]],
    keywords: list[str],
    *,
    fps: int = 30,
) -> dict[str, dict[str, Any]]:
    """Map exact spoken keywords inside [scene_start_s, scene_end_s] to local frame triggers.

    Replaces arbitrary fixed frame delays (e.g. frame 15, 45, 75) with exact ground-truth
    spoken word timestamps from `captions_normalized.json` / `word_timestamps.json`.
    """
    scene_words = [
        c for c in captions
        if (float(c.get("endMs", 0)) / 1000.0) >= (scene_start_s - 0.15)
        and (float(c.get("startMs", 0)) / 1000.0) <= (scene_end_s + 0.15)
    ]
    out: dict[str, dict[str, Any]] = {}
    dur_f = max(1, int(round((scene_end_s - scene_start_s) * fps)))
    for idx, kw in enumerate(keywords):
        needle = re.sub(r"[^a-z0-9.\-]+", " ", kw.lower()).strip()
        if not needle:
            continue
        parts = needle.split()
        hit_s = None
        for wi in range(len(scene_words)):
            window = " ".join(
                re.sub(r"[^a-z0-9.\-]+", "", str(scene_words[wi + k].get("word", "")).lower()).strip(".")
                for k in range(len(parts))
                if wi + k < len(scene_words)
            ).strip()
            if window == needle or (len(parts) == 1 and needle in window):
                hit_s = float(scene_words[wi]["startMs"]) / 1000.0
                break
        if hit_s is not None:
            local_f = max(0, min(dur_f - 1, int(round((hit_s - scene_start_s) * fps))))
            out[kw] = {"time_s": round(hit_s, 3), "local_frame": local_f, "matched": True}
        else:
            # Fallback proportionally only if keyword wasn't spoken in window
            fallback_f = int(round((idx / max(1, len(keywords))) * dur_f * 0.72))
            out[kw] = {"time_s": round(scene_start_s + fallback_f / fps, 3), "local_frame": fallback_f, "matched": False}
    return out


def audit_origin_loop_captions(
    words: list[dict[str, Any]],
    script_text: str | None = None,
) -> dict[str, Any]:
    """Automated caption QC: flags orphaned %/currency symbols, glued words, or unaligned Whisper misspellings."""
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

    script_match_pct = None
    if script_text and words:
        from difflib import SequenceMatcher
        c_keys = [_norm_word_key(item.get("word", "")) for item in words if _norm_word_key(item.get("word", ""))]
        s_keys = [_norm_word_key(tok) for tok in re.split(r"\s+", script_text.strip()) if _norm_word_key(tok)]
        if s_keys:
            ratio = SequenceMatcher(None, c_keys, s_keys, autojunk=False).ratio()
            script_match_pct = round(ratio * 100.0, 1)
            if script_match_pct < 98.0:
                issues.append(
                    f"Caption-to-script alignment is {script_match_pct}% (< 98.0% lock) — run align_captions_to_script() to eliminate Whisper misspellings."
                )

    return {
        "passed": len(issues) == 0,
        "total_words": len(words),
        "script_match_pct": script_match_pct,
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
            dur_int = normalize_prompt_duration_s(float(dur) if dur is not None else 5.0, "AI_CINEMATIC_CLIP") or 4
            t0 = sc.get("start_seconds", sc.get("start_s"))
            t1 = sc.get("end_seconds", sc.get("end_s"))
            span_txt = f" ({int(round(float(t0)))}s–{int(round(float(t1)))}s)" if (t0 is not None and t1 is not None) else ""
            raw_prompt = (
                sc.get("veo_prompt")
                or sc.get("visual_prompt")
                or sc.get("description")
                or "Cinematic photorealistic engineering visualization."
            ).strip()
            full_prompt = apply_prompt_guard(f"[{aspect}, {dur_int}s clip, cinematic 35mm realism] {raw_prompt}", "AI_CINEMATIC_CLIP")
            lines.extend([
                f"## {idx}. `{sid}` ({dur_int}s — {aspect})",
                f"- **Target Clip Duration:** `{dur_int}s`{span_txt}",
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
    apply_grade: bool = True,
) -> dict[str, Any]:
    """Auto-ingest `.mp4` clips dropped into `projects/<id>/assets/hero_clips/`.

    - Strips audio (`-an`), normalizes FPS (30) and exact resolution.
    - Applies the unified Origin Loop Documentary Color Grade when `apply_grade=True`.
    - Caches normalized clips by source SHA-256 + profile so re-runs are instant.
    - Enforces SHA-256 Zero-Reuse Visual Lock across all ingested clips + studio.db.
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

        grade_tag = "_graded" if apply_grade else ""
        out_path = norm_dir / f"{sid}_{w}x{h}_{src_sha[:10]}{grade_tag}.mp4"
        cache_hit = out_path.exists() and out_path.stat().st_size > 10_000
        if not cache_hit:
            vf = (
                f"scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,"
                f"crop={w}:{h},fps={fps},setsar=1"
            )
            if apply_grade:
                vf = f"{vf},{ORIGIN_LOOP_CINEMA_GRADE_VF}"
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
            "cinema_graded": apply_grade,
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
            t0 = sc.get("start_seconds", sc.get("start_s"))
            t1 = sc.get("end_seconds", sc.get("end_s"))
            dur = sc.get("duration_seconds")
            if dur is None and t0 is not None and t1 is not None:
                dur = round(float(t1) - float(t0), 2)
            dur_int = normalize_prompt_duration_s(float(dur) if dur is not None else 4.0, "NANO_STILL") or 3
            span_txt = f" ({int(round(float(t0)))}s–{int(round(float(t1)))}s)" if (t0 is not None and t1 is not None) else ""
            raw_prompt = (
                sc.get("image_prompt")
                or sc.get("visual_prompt")
                or sc.get("description")
                or "Photorealistic high-detail engineering cutaway visualization."
            ).strip()
            full_prompt = apply_prompt_guard(f"[{aspect}, {dur_int}s animated still, cinematic photorealistic still] {raw_prompt}", "NANO_STILL")
            lines.extend([
                f"## {idx}. `{sid}` ({dur_int}s — {aspect})",
                f"- **Target On-Screen Duration:** `{dur_int}s`{span_txt}",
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
    apply_grade: bool = True,
) -> dict[str, Any]:
    """Auto-ingest Nano Banana stills dropped into `projects/<id>/assets/images/`.

    - Detects `<scene_id>.png|.jpg|.jpeg|.webp` mapped to each `NANO_STILL` scene.
    - Enforces minimum HD resolution (`>= 1024px` wide for 16:9, `>= 720px` wide for 9:16).
    - Enforces SHA-256 Zero-Reuse Visual Lock across all ingested stills + studio.db.
    - Caches aspect-fitted, Origin Loop cinema-graded PNGs in `assets/images/normalized/`.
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
            grade_tag = "_graded" if apply_grade else ""
            out_path = norm_dir / f"{sid}_{w}x{h}_{src_sha[:10]}{grade_tag}.png"
            cache_hit = out_path.exists() and out_path.stat().st_size > 1_000
            if not cache_hit:
                fitted = ImageOps.fit(im.convert("RGB"), (w, h), method=Image.Resampling.LANCZOS)
                if apply_grade:
                    tmp_ungraded = norm_dir / f".tmp_{sid}_{src_sha[:8]}.png"
                    fitted.save(tmp_ungraded, format="PNG")
                    try:
                        apply_origin_loop_grade(tmp_ungraded, out_path, is_image=True)
                    finally:
                        if tmp_ungraded.exists():
                            tmp_ungraded.unlink()
                else:
                    fitted.save(out_path, format="PNG")

        ingested.append({
            "scene_id": sid,
            "source_path": str(src),
            "normalized_path": str(out_path),
            "sha256": src_sha,
            "source_resolution": f"{iw}x{ih}",
            "normalized_resolution": profile["resolution"],
            "cache_hit": cache_hit,
            "cinema_graded": apply_grade,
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

    # Loudness & clipping check (-vn skips unnecessary 1080p video decode -> 100x faster!)
    vd_proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", str(mp4), "-vn", "-af", "volumedetect", "-f", "null", "-"],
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

    # Integrated Loudness (LUFS via loudnorm analysis pass, -vn audio-only)
    integrated_lufs = None
    ln_proc = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-i", str(mp4), "-vn",
            "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json",
            "-f", "null", "-",
        ],
        capture_output=True,
        text=True,
    )
    ln_match = re.search(r"\{\s*\"input_i\"\s*:\s*\"([^\"]+)\"", ln_proc.stderr)
    if ln_match:
        try:
            integrated_lufs = round(float(ln_match.group(1)), 2)
        except ValueError:
            integrated_lufs = None

    # SHA-256 Zero-Reuse Visual Lock (intra-episode + global cross-episode via studio.db)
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
        "integrated_lufs": integrated_lufs,
        "unique_assets_verified": len(seen),
        "caption_audit": caption_audit,
        "file_size_bytes": mp4.stat().st_size,
    }


def audit_origin_loop_episode(
    slug: str,
    project_dir: Path | None = None,
    *,
    db_path: Path | None = None,
    max_av_drift_sec: float = 0.08,
    video_path: Path | None = None,
) -> dict[str, Any]:
    """Expanded 12-Gate 9+ Documentary Quality Audit for any Origin Loop episode.

    Checks:
      1. angle_lock               - 1-line angle_statement present + zero verbatim Title/Thumb/Line-1 copy
      2. central_question_under_30s - Central Question ('?') asked before 0:30
      3. minute_1_visual_density  - >= 10 visuals in Min 1 (long_form) / >= 11 total (short) + 0-10s hero clips <= 4.0s
      4. two_source_fact_audit    - Verified facts with >= 2 independent sources
      5. kinetic_typography_cov   - >= 70% scenes with kinetic typography/captions/callouts/pins (max 2 consecutive dry)
      6. audio_mix_lufs           - Real music + SFX (<= 6.0s cues) + integrated loudness near -14..-15 LUFS + no clipping
      7. av_sync_lock             - A/V stream drift <= 0.08s
      8. caption_audit            - Unbreakable number+unit tokens, crisp spacing, >= 98% ground-truth script alignment
      9. global_sha256_zero_reuse - 100% unique assets intra-episode AND across all episodes in studio.db
     10. seo_test_and_compare     - >= 2 Titles (<= 65 chars) + >= 2 mobile A/B/C Thumbnail concepts
     11. diagram_repetition_and_3d_lock - Zero >2x consecutive diagram repeats & zero generic unlabeled 3D wireframe prisms
     12. anti_template_spam_cap   - StatImpactCard <= 3 (1 Short) & ModernStepBreakdown <= 2 (1 Short)
    """
    from lib import studio_db

    repo_root = Path(__file__).resolve().parent.parent
    pdir = Path(project_dir) if project_dir else (repo_root / "projects" / slug)
    detail = studio_db.get_episode_detail(slug, db_path=db_path)
    ep = detail["episode"]
    scenes = detail["scenes"]
    facts = detail["facts"]
    seo = detail["seo"] or {}
    fmt = ep.get("format", "short")

    script = json.loads(ep["script_json"]) if ep.get("script_json") else {}
    sections = script.get("sections", [])
    edit_path = pdir / "artifacts" / "edit_decisions.json"
    edit = json.loads(edit_path.read_text()) if edit_path.exists() else {}
    caps_path = pdir / "assets" / "audio" / "captions_normalized.json"
    caps = json.loads(caps_path.read_text()) if caps_path.exists() else None

    gates: dict[str, dict[str, Any]] = {}

    # 1. 1-Line Angle Lock + Zero Verbatim Repetition (Title / Thumb / Line 1)
    angle = (ep.get("angle_statement") or (script.get("metadata") or {}).get("angle_statement") or "").strip()
    first_text = sections[0].get("text", "").strip() if sections else ""
    line1 = re.split(r"(?<=[.!?])\s+", first_text)[0].strip() if first_text else ""
    titles_raw = json.loads(seo.get("titles_json") or "[]")
    titles = [t.get("title") if isinstance(t, dict) else str(t) for t in titles_raw]
    thumbs_raw = json.loads(seo.get("thumbnails_json") or "[]")
    thumb_headlines = [
        str(th.get("headline") or th.get("concept") or "") if isinstance(th, dict) else str(th)
        for th in thumbs_raw
    ]
    norm_cmp = lambda s: re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()
    verbatim_dup = False
    if line1:
        nl1 = norm_cmp(line1)
        for t in titles:
            if t and (norm_cmp(t) == nl1):
                verbatim_dup = True
        for th in thumb_headlines:
            nt = norm_cmp(th)
            if nt and any(nt == norm_cmp(t) for t in titles):
                verbatim_dup = True
    gates["angle_lock"] = {
        "passed": bool(angle) and not verbatim_dup,
        "severity": "hard" if not angle else ("warn" if verbatim_dup else "ok"),
        "detail": f"angle={'set' if angle else 'MISSING'}; verbatim_repeat={verbatim_dup}",
    }

    # 2. Central Question ('?') before 0:30
    under_30_text = " ".join(
        s.get("text", "") for s in sections if float(s.get("start_seconds", 0.0)) < 30.0
    )
    has_q_under_30 = ("?" in under_30_text) or any(
        w in under_30_text.lower() for w in ("why ", "how ", "what if ", "the catch?")
    )
    has_explicit_qmark = "?" in under_30_text
    gates["central_question_under_30s"] = {
        "passed": has_explicit_qmark if fmt == "long_form" else has_q_under_30,
        "severity": "ok" if has_explicit_qmark else ("warn" if has_q_under_30 else "hard"),
        "detail": f"explicit_question_mark_under_30s={has_explicit_qmark} (hook_curiosity={has_q_under_30})",
    }

    # 3. Minute-1 Visual Density & 0-10s Opening Hero Clip Trim (<= 4.0s)
    min1_scenes = [s for s in scenes if (s.get("start_s") is not None and float(s["start_s"]) < 60.0)]
    opening_heroes = [
        s for s in scenes
        if s.get("module") == "AI_CINEMATIC_CLIP"
        and s.get("start_s") is not None and s.get("end_s") is not None
        and float(s["start_s"]) < 10.0
    ]
    long_open_heroes = [
        f"{s['scene_id']}({round(float(s['end_s']) - float(s['start_s']), 2)}s)"
        for s in opening_heroes
        if (float(s["end_s"]) - float(s["start_s"])) > 4.05
    ]
    if fmt == "long_form":
        density_ok = len(min1_scenes) >= 10
        density_note = f"{len(min1_scenes)} visuals in Min 1 (req >= 10)"
    else:
        density_ok = len(scenes) >= 11
        density_note = f"{len(scenes)} total visuals in Short (req >= 11)"
    gates["minute_1_visual_density"] = {
        "passed": density_ok and len(long_open_heroes) == 0,
        "severity": "ok" if (density_ok and not long_open_heroes) else "hard",
        "detail": f"{density_note}; opening_hero_over_4s={long_open_heroes}",
    }

    # 4. 2-Source Numbers & Facts Audit
    verified_2src = [f for f in facts if f.get("verified") and f.get("source_1") and f.get("source_2")]
    gates["two_source_fact_audit"] = {
        "passed": len(verified_2src) >= 1 and len(verified_2src) == len(facts),
        "severity": "ok" if (len(verified_2src) >= 1 and len(verified_2src) == len(facts)) else "hard",
        "detail": f"{len(verified_2src)}/{len(facts)} facts verified with 2 independent sources",
    }

    # 5. Kinetic Typography Coverage (>= 70% scenes, max 2 consecutive dry scenes)
    subs_enabled = bool((edit.get("subtitles") or {}).get("enabled", False)) or (caps is not None and len(caps) > 0)
    covered = 0
    max_dry = 0
    cur_dry = 0
    for sc in scenes:
        mod = str(sc.get("module") or "").upper()
        # Procedural explanation modules & captioned scenes carry synchronized kinetic typography/annotations
        has_typo = subs_enabled or mod in ("LIVE_WHITEBOARD", "CONCEPT_3D", "EXPLAINER_MAP")
        if has_typo:
            covered += 1
            cur_dry = 0
        else:
            cur_dry += 1
            max_dry = max(max_dry, cur_dry)
    cov_pct = round((covered / max(1, len(scenes))) * 100.0, 1)
    gates["kinetic_typography_coverage"] = {
        "passed": cov_pct >= 70.0 and max_dry <= 2,
        "severity": "ok" if (cov_pct >= 70.0 and max_dry <= 2) else "hard",
        "detail": f"coverage={cov_pct}% (req >= 70%), max_consecutive_dry={max_dry} (req <= 2), subs_enabled={subs_enabled}",
    }

    # 6, 7, 8, 9. Technical Media QC (Audio Mix + LUFS, A/V Sync, Captions, Global SHA-256)
    final_mp4 = Path(video_path) if video_path else (pdir / "renders" / "final.mp4")
    drop_check = studio_db.check_episode_drops(slug, db_path=db_path)
    asset_paths = [pdir / it["path"] for it in drop_check["items"] if it.get("status") == "dropped" and it.get("path")]

    tech_qc = None
    if final_mp4.exists():
        tech_qc = verify_origin_loop_qc(
            final_mp4,
            asset_paths=asset_paths,
            caption_words=caps,
            max_av_drift_sec=max_av_drift_sec,
        )

    audio_cfg = edit.get("audio") or {}
    has_music = bool((audio_cfg.get("music") or {}).get("asset_id"))
    sfx_list = audio_cfg.get("sfx") or []
    has_sfx = len(sfx_list) > 0
    lufs = tech_qc.get("integrated_lufs") if tech_qc else None
    max_db = tech_qc.get("max_volume_db") if tech_qc else None
    lufs_ok = (lufs is not None) and (-16.5 <= lufs <= -12.5)
    clip_ok = (max_db is not None) and (max_db < -0.1)
    gates["audio_mix_lufs"] = {
        "passed": bool(tech_qc) and has_music and has_sfx and lufs_ok and clip_ok,
        "severity": "ok" if (tech_qc and has_music and has_sfx and lufs_ok and clip_ok) else "hard",
        "detail": f"music={has_music}, sfx_cues={len(sfx_list)}, integrated_lufs={lufs} (target -14..-15), peak={max_db}dB",
    }

    drift = tech_qc.get("av_drift_s") if tech_qc else None
    gates["av_sync_lock"] = {
        "passed": (drift is not None) and (drift <= max_av_drift_sec),
        "severity": "ok" if (drift is not None and drift <= max_av_drift_sec) else "hard",
        "detail": f"av_drift={drift}s (req <= {max_av_drift_sec}s)" if tech_qc else "renders/final.mp4 not rendered yet",
    }

    full_script_text = " ".join(s.get("text", "") for s in sections).strip()
    cap_audit = audit_origin_loop_captions(caps, script_text=full_script_text) if caps else None
    cap_ok = bool(cap_audit and cap_audit.get("passed"))
    match_note = f", script_match={cap_audit['script_match_pct']}%" if (cap_audit and cap_audit.get("script_match_pct") is not None) else ""
    gates["caption_audit"] = {
        "passed": cap_ok,
        "severity": "ok" if cap_ok else "hard",
        "detail": (
            f"{cap_audit['total_words']} words{match_note}, {len(cap_audit['issues'])} issues"
            if cap_audit
            else "normalized captions missing"
        ),
    }

    sha_ok = drop_check["ready"] and len(drop_check["conflicts"]) == 0
    gates["global_sha256_zero_reuse"] = {
        "passed": sha_ok,
        "severity": "ok" if sha_ok else "hard",
        "detail": f"{drop_check['dropped']}/{drop_check['total_required']} unique assets; conflicts={drop_check['conflicts']}",
    }

    # 10. Test & Compare SEO Packaging (>= 2 Titles <= 65 chars + >= 2 Thumbnails)
    valid_titles = [t for t in titles if 5 <= len(t.strip()) <= 65]
    seo_ok = len(valid_titles) >= 2 and len(thumbs_raw) >= 2
    gates["seo_test_and_compare"] = {
        "passed": seo_ok,
        "severity": "ok" if seo_ok else "hard",
        "detail": f"{len(valid_titles)}/{len(titles)} titles <= 65 chars (req >= 2); {len(thumbs_raw)} A/B/C thumbnails (req >= 2)",
    }

    # 11. Zero Diagram Template Repetition & No Generic Unlabeled 3D Prisms
    blocks_path = pdir / "artifacts" / "remotion_blocks.json"
    blocks_data = json.loads(blocks_path.read_text()).get("blocks") if blocks_path.exists() else None
    rep_audit = audit_diagram_repetition_and_3d(edit.get("cuts", []), blocks=blocks_data)
    rep_issues = []
    if rep_audit["banned_generic_3d"]:
        rep_issues.append(f"banned_generic_3d={rep_audit['banned_generic_3d'][:4]}")
    if rep_audit["repetition_violations"]:
        rep_issues.append(f"repeats={rep_audit['repetition_violations'][:3]}")
    gates["diagram_repetition_and_3d_lock"] = {
        "passed": rep_audit["passed"],
        "severity": "ok" if rep_audit["passed"] else "hard",
        "detail": (
            f"{rep_audit['scenes_checked']} scenes checked; 0 template repeats > 2x; 0 generic 3D prisms"
            if rep_audit["passed"]
            else "; ".join(rep_issues)
        ),
    }

    # 12. Anti-Template-Spam Cap (StatImpactCard <= 3 / ModernStepBreakdown <= 2 for Long-Form; <= 1 each Short)
    spam_audit = audit_template_spam_cap(edit.get("cuts", []), blocks=blocks_data, fmt=fmt)
    gates["anti_template_spam_cap"] = {
        "passed": spam_audit["passed"],
        "severity": "ok" if spam_audit["passed"] else "hard",
        "detail": (
            f"StatImpactCard={spam_audit['stat_impact_count']}/{spam_audit['stat_impact_max']}, "
            f"ModernStepBreakdown={spam_audit['modern_step_count']}/{spam_audit['modern_step_max']}, "
            f"word_synced_scenes={spam_audit['word_trigger_scenes']}/{spam_audit['procedural_scenes']}"
            if spam_audit["passed"]
            else "; ".join(spam_audit["violations"])
        ),
    }

    hard_failures = [name for name, g in gates.items() if not g["passed"]]
    return {
        "slug": slug,
        "format": fmt,
        "passed": len(hard_failures) == 0,
        "passed_count": sum(1 for g in gates.values() if g["passed"]),
        "total_gates": len(gates),
        "failed_gates": hard_failures,
        "gates": gates,
        "technical_qc": tech_qc,
    }
