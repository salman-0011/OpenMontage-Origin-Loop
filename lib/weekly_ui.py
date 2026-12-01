"""Origin Loop (@OriginLoop) — All-in-One Local Studio Control Center UI.

Serves a self-contained single-page dashboard at http://127.0.0.1:<port>
backed directly by SQLite `studio.db`.

Features:
  1. Weekly Locked Topic Planner (7 topics at a time):
     - Strict 7-of-7 lock: next 7 CANNOT be generated until all 7 are Marked Done.
     - Permanent irreversible Mark Done -> saves to History with exact date.
     - Single-slot Swap + Custom Topic with fuzzy Duplicate Blocker.
  2. 1-Click "Start in Antigravity" (Zero Copy-Paste):
     - Sets the chosen topic as active in `studio.db` (`studio.py today`).
     - When started inside Antigravity (`ANTIGRAVITY_LS_ADDRESS` present), calls
       Antigravity's local `ConversationService/CreateConversation` directly to
       launch a clean, zero-context-bloat chat already working on that topic!
  3. OpenMontage Production Control Tab:
     - Live Episode Dashboard, 1-Click Flow/Nano Prompt Board, Check Dropped
       Media + SHA-256 Lock, Run 12-Gate Hard QC, and 1-Click Copy SEO.
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import threading
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

import requests
from PIL import Image

from lib import studio_db
from lib.origin_loop_utils import (
    apply_prompt_guard,
    audit_origin_loop_episode,
    normalize_prompt_duration_s,
)
from lib.topic_scout import (
    generate_locked_week,
    set_custom_weekly_slot,
    swap_weekly_slot,
)

REPO_ROOT = Path(__file__).resolve().parent.parent
MAX_UPLOAD_BYTES = 300 * 1024 * 1024  # 300 MB safety cap


def _save_uploaded_scene_asset(
    slug: str,
    scene_id: str,
    module: str,
    raw_bytes: bytes,
    original_filename: str = "",
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Save an uploaded Flow clip or Nano still with exact Origin Loop naming + SHA-256 lock."""
    if not raw_bytes:
        raise ValueError("Uploaded file is empty.")

    detail = studio_db.get_episode_detail(slug, db_path=db_path)
    scene = next((s for s in detail["scenes"] if s["scene_id"] == scene_id), None)
    if not scene:
        raise KeyError(f"Scene '{scene_id}' not found in episode '{slug}'.")

    mod = scene["module"] if scene["module"] in ("AI_CINEMATIC_CLIP", "NANO_STILL") else module
    if mod not in ("AI_CINEMATIC_CLIP", "NANO_STILL"):
        raise ValueError(f"Scene '{scene_id}' is module '{mod}' and does not accept clip/still uploads.")

    payload = raw_bytes
    if mod == "AI_CINEMATIC_CLIP":
        target = REPO_ROOT / "projects" / slug / "assets" / "hero_clips" / f"{scene_id}.mp4"
    else:
        target = REPO_ROOT / "projects" / slug / "assets" / "images" / f"{scene_id}.png"
        # Auto-convert JPG/WEBP/etc. to clean PNG so studio.py check & Remotion always get .png
        if not payload.startswith(b"\x89PNG\r\n\x1a\n"):
            try:
                with Image.open(io.BytesIO(payload)) as im:
                    buf = io.BytesIO()
                    im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB").save(buf, format="PNG")
                    payload = buf.getvalue()
            except Exception as e:
                raise ValueError(f"Invalid image file '{original_filename}': {e}") from e

    sha = hashlib.sha256(payload).hexdigest()
    conflict = studio_db.find_global_sha256_conflict(
        sha, exclude_slug=slug, exclude_scene_id=scene_id, db_path=db_path
    )
    if conflict:
        raise PermissionError(
            f"ZERO-REUSE LOCK BLOCKED: Identical file already used in "
            f"'{conflict['slug']}/{conflict['scene_id']}' ({sha[:12]})."
        )

    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target.with_suffix(target.suffix + ".tmp")
    tmp_path.write_bytes(payload)
    tmp_path.replace(target)

    check_res = studio_db.check_episode_drops(slug, db_path=db_path)
    return {
        "saved_to": str(target.relative_to(REPO_ROOT)),
        "scene_id": scene_id,
        "module": mod,
        "bytes": len(payload),
        "sha256": sha[:12],
        "check": check_res,
        "detail": _episode_detail_payload(slug, db_path=db_path),
    }


def _antigravity_connected() -> bool:
    return bool(os.getenv("ANTIGRAVITY_LS_ADDRESS") and os.getenv("ANTIGRAVITY_CSRF_TOKEN"))


def _create_antigravity_conversation(title: str, prompt_text: str, tags: list[str] | None = None) -> dict[str, Any]:
    """Create a fresh Antigravity conversation via local ConversationService HTTP+JSON."""
    addr = (os.getenv("ANTIGRAVITY_LS_ADDRESS") or "").strip()
    csrf = (os.getenv("ANTIGRAVITY_CSRF_TOKEN") or "").strip()
    proj = (os.getenv("ANTIGRAVITY_PROJECT_ID") or "").strip()
    if not addr or not csrf:
        return {"launched": False, "mode": "synced_db"}

    payload: dict[str, Any] = {
        "title": title[:80],
        "tags": tags or ["origin-loop"],
        "prompt": [{"text": prompt_text}],
    }
    if proj:
        payload["projectId"] = proj

    r = requests.post(
        f"http://{addr}/product.v1.ConversationService/CreateConversation",
        headers={
            "Content-Type": "application/json",
            "Connect-Protocol-Version": "1",
            "x-antigravity-csrf-token": csrf,
        },
        json=payload,
        timeout=10.0,
    )
    if r.status_code != 200:
        raise RuntimeError(f"Antigravity ConversationService error ({r.status_code}): {r.text[:180]}")
    data = r.json()
    conv = data.get("conversation") or {}
    return {
        "launched": True,
        "mode": "antigravity_direct",
        "conversation_id": conv.get("id"),
        "title": title,
    }


def _get_antigravity_conv_state(conv_id: str | None) -> str | None:
    """Return 'RUNNING' or 'IDLE' for a launched Antigravity conversation, or None."""
    if not conv_id:
        return None
    addr = (os.getenv("ANTIGRAVITY_LS_ADDRESS") or "").strip()
    csrf = (os.getenv("ANTIGRAVITY_CSRF_TOKEN") or "").strip()
    if not addr or not csrf:
        return None
    try:
        r = requests.post(
            f"http://{addr}/product.v1.ConversationService/GetConversation",
            headers={
                "Content-Type": "application/json",
                "Connect-Protocol-Version": "1",
                "x-antigravity-csrf-token": csrf,
            },
            json={"conversationId": conv_id},
            timeout=1.5,
        )
        if r.status_code != 200:
            return None
        rs = (r.json().get("state") or {}).get("runState") or ""
        if "RUNNING" in rs:
            return "RUNNING"
        if "IDLE" in rs:
            return "IDLE"
        return rs or None
    except Exception:
        return None


def _enrich_weekly_state(st: dict[str, Any]) -> dict[str, Any]:
    st["antigravity_connected"] = _antigravity_connected()
    for s in st.get("slots") or []:
        cid = s.get("launched_conv_id")
        if cid and s.get("status") == "pending":
            s["ag_run_state"] = _get_antigravity_conv_state(cid) or "LAUNCHED"
        else:
            s["ag_run_state"] = None
    return st


def _episode_detail_payload(slug: str, db_path: Path | None = None) -> dict[str, Any]:
    detail = studio_db.get_episode_detail(slug, db_path=db_path)
    ep = detail["episode"]
    aspect = "9:16" if ep["format"] == "short" else "16:9"
    prompts: list[dict[str, Any]] = []
    for sc in detail["scenes"]:
        mod = sc["module"]
        if mod not in ("AI_CINEMATIC_CLIP", "NANO_STILL"):
            continue
        t0, t1 = sc.get("start_s"), sc.get("end_s")
        dur_int = (
            normalize_prompt_duration_s(float(t1) - float(t0), mod)
            if (t0 is not None and t1 is not None)
            else None
        )
        dur_lbl = f"{dur_int}s" if dur_int is not None else ""
        raw_p = (sc.get("prompt") or sc.get("description") or "").strip()
        if mod == "AI_CINEMATIC_CLIP":
            prefix = f"[{aspect}, {dur_lbl} clip, cinematic 35mm realism]" if dur_lbl else f"[{aspect} cinematic 35mm realism]"
            drop_file = f"projects/{slug}/assets/hero_clips/{sc['scene_id']}.mp4"
        else:
            prefix = f"[{aspect}, {dur_lbl} animated still, cinematic photorealistic still]" if dur_lbl else f"[{aspect} cinematic photorealistic still]"
            drop_file = f"projects/{slug}/assets/images/{sc['scene_id']}.png"
        full_p = apply_prompt_guard(f"{prefix} {raw_p}" if raw_p else "", mod)
        prompts.append({
            "scene_id": sc["scene_id"],
            "module": mod,
            "duration": dur_lbl or "n/a",
            "drop_status": sc["drop_status"],
            "drop_file": drop_file,
            "purpose": sc.get("beat_purpose") or sc.get("description") or "",
            "prompt": full_p,
        })

    seo_raw = detail.get("seo")
    seo_obj = None
    if seo_raw:
        seo_obj = {
            "titles": json.loads(seo_raw.get("titles_json") or "[]"),
            "description": seo_raw.get("description") or "",
            "tags": json.loads(seo_raw.get("tags_json") or "[]"),
            "pinned_comment": seo_raw.get("pinned_comment") or "",
        }

    prefs = studio_db.get_prefs(db_path=db_path)
    ep_conv_id = prefs.get(f"episode_conv:{slug}")
    ep_ag_state = _get_antigravity_conv_state(ep_conv_id) if ep_conv_id else None

    return {
        "episode": {
            "slug": ep["slug"],
            "title": ep["title"],
            "format": ep["format"],
            "status": ep["status"],
            "angle_statement": ep.get("angle_statement"),
            "duration_s": ep.get("duration_s"),
            "api_cost_usd": ep.get("api_cost_usd", 0.0),
            "ag_run_state": ep_ag_state,
        },
        "prompts": prompts,
        "seo": seo_obj,
        "latest_qc": detail["qc_runs"][0] if detail.get("qc_runs") else None,
        "facts_count": len(detail.get("facts") or []),
    }


HTML_PAGE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Origin Loop — Studio Control Center</title>
<style>
  :root {
    --bg: #070B14;
    --panel: #0D1526;
    --panel-2: #121D33;
    --border: #1E2E4A;
    --border-bright: #2B4570;
    --text: #F8FAFC;
    --muted: #94A3B8;
    --gold: #FFD400;
    --orange: #FF7A00;
    --cyan: #38BDF8;
    --green: #22C55E;
    --red: #EF4444;
    --purple: #A78BFA;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: radial-gradient(circle at 20% 0%, #0E1B33 0%, var(--bg) 52%);
    color: var(--text);
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    min-height: 100vh;
  }
  .wrap { max-width: 1160px; margin: 0 auto; padding: 26px 20px 64px; }

  .header {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
    gap: 16px; margin-bottom: 20px; padding-bottom: 18px;
    border-bottom: 1px solid var(--border);
  }
  .brand h1 {
    margin: 0; font-size: 24px; font-weight: 900; letter-spacing: -0.02em;
    display: flex; align-items: center; gap: 10px;
  }
  .brand h1 span.dot {
    width: 11px; height: 11px; border-radius: 99px; background: var(--gold);
    box-shadow: 0 0 14px var(--gold);
  }
  .brand p { margin: 5px 0 0; color: var(--muted); font-size: 13px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .ag-pill {
    font-size: 11px; font-weight: 800; padding: 3px 9px; border-radius: 99px;
  }
  .ag-on { background: rgba(34,197,94,0.16); color: #4ADE80; border: 1px solid rgba(34,197,94,0.4); }
  .ag-sync { background: rgba(255,212,0,0.12); color: var(--gold); border: 1px solid rgba(255,212,0,0.35); }

  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
  .progress-pill {
    background: var(--panel); border: 1px solid var(--border);
    border-radius: 12px; padding: 10px 14px; min-width: 210px;
  }
  .progress-top {
    display: flex; justify-content: space-between; font-size: 12px;
    font-weight: 700; margin-bottom: 6px; color: var(--muted);
  }
  .progress-top strong { color: var(--text); }
  .bar { height: 7px; border-radius: 99px; background: #162238; overflow: hidden; }
  .bar-fill {
    height: 100%; border-radius: 99px;
    background: linear-gradient(90deg, var(--cyan), var(--green));
    transition: width 0.35s ease;
  }

  .btn {
    border: none; border-radius: 10px; padding: 10px 16px;
    font-size: 13px; font-weight: 800; cursor: pointer;
    display: inline-flex; align-items: center; gap: 7px;
    transition: transform 0.12s ease, opacity 0.15s ease, background 0.15s ease;
  }
  .btn:active:not(:disabled) { transform: scale(0.98); }
  .btn:disabled { opacity: 0.42; cursor: not-allowed; }
  .btn-gold { background: var(--gold); color: #070B14; box-shadow: 0 0 24px rgba(255, 212, 0, 0.22); }
  .btn-gold:hover:not(:disabled) { background: #FFE042; }
  .btn-launch {
    background: linear-gradient(135deg, #FFD400, #FF7A00); color: #070B14;
    box-shadow: 0 0 18px rgba(255, 122, 0, 0.25);
  }
  .btn-launch:hover:not(:disabled) { filter: brightness(1.08); }
  .btn-locked { background: var(--panel-2); color: var(--muted); border: 1px solid var(--border); }
  .btn-done { background: rgba(34, 197, 94, 0.16); color: #4ADE80; border: 1px solid rgba(34, 197, 94, 0.45); }
  .btn-done:hover:not(:disabled) { background: var(--green); color: #07130C; }
  .btn-ghost { background: var(--panel-2); color: var(--text); border: 1px solid var(--border); }
  .btn-ghost:hover:not(:disabled) { border-color: var(--cyan); color: var(--cyan); }
  .btn-cyan { background: rgba(56, 189, 248, 0.16); color: var(--cyan); border: 1px solid rgba(56, 189, 248, 0.45); }
  .btn-cyan:hover:not(:disabled) { background: var(--cyan); color: #070B14; }
  .btn-sm { padding: 7px 11px; font-size: 12px; border-radius: 8px; }

  .tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; }
  .tab {
    background: var(--panel); color: var(--muted); border: 1px solid var(--border);
    border-radius: 10px; padding: 9px 16px; font-size: 13px; font-weight: 800;
    cursor: pointer; display: inline-flex; align-items: center; gap: 8px;
  }
  .tab.active { background: var(--panel-2); color: var(--gold); border-color: rgba(255, 212, 0, 0.5); }
  .tab .cnt { background: #17253F; color: var(--text); border-radius: 99px; padding: 2px 8px; font-size: 11px; }

  #toast {
    position: fixed; bottom: 22px; right: 22px; z-index: 999;
    max-width: 460px; padding: 13px 16px; border-radius: 12px;
    font-size: 13px; font-weight: 700; display: none;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
  }
  #toast.ok { display: block; background: #0D2E1D; border: 1px solid var(--green); color: #86EFAC; }
  #toast.err { display: block; background: #331015; border: 1px solid var(--red); color: #FCA5A5; }

  .empty-hero {
    background: var(--panel); border: 1.5px dashed var(--border-bright);
    border-radius: 18px; padding: 54px 28px; text-align: center;
  }
  .empty-hero h2 { margin: 0 0 10px; font-size: 22px; color: var(--gold); }
  .empty-hero p { margin: 0 auto 22px; max-width: 560px; color: var(--muted); font-size: 14px; line-height: 1.6; }

  .grid { display: grid; grid-template-columns: 1fr; gap: 14px; }
  .card {
    background: var(--panel); border: 1.5px solid var(--border);
    border-radius: 15px; padding: 18px 20px; position: relative;
  }
  .card.up-next {
    border-color: rgba(255, 212, 0, 0.72);
    background: linear-gradient(135deg, rgba(255, 212, 0, 0.06) 0%, var(--panel) 42%);
    box-shadow: 0 0 28px rgba(255, 212, 0, 0.08);
  }
  .card.done { border-color: rgba(34, 197, 94, 0.32); background: rgba(13, 21, 38, 0.65); opacity: 0.86; }
  .card-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 14px; }
  .card-left { flex: 1; min-width: 260px; }
  .badges { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 10px; }
  .badge {
    font-size: 11px; font-weight: 800; letter-spacing: 0.04em;
    padding: 4px 9px; border-radius: 7px; text-transform: uppercase;
  }
  .b-day { background: #182744; color: var(--text); }
  .b-next { background: var(--gold); color: #070B14; }
  .b-done { background: rgba(34, 197, 94, 0.18); color: #4ADE80; border: 1px solid rgba(34, 197, 94, 0.4); }
  .b-running { background: rgba(34, 197, 94, 0.22); color: #86EFAC; border: 1px solid #22C55E; animation: olPulse 1.6s infinite; }
  .b-ready { background: rgba(56, 189, 248, 0.2); color: #7DD3FC; border: 1px solid #38BDF8; }
  @keyframes olPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.58; } }
  .b-fail { background: rgba(239, 68, 68, 0.18); color: #FCA5A5; border: 1px solid rgba(239, 68, 68, 0.4); }
  .b-warn { background: rgba(255, 212, 0, 0.16); color: var(--gold); border: 1px solid rgba(255, 212, 0, 0.4); }
  .b-everyday_design { background: rgba(56, 189, 248, 0.15); color: var(--cyan); }
  .b-mega_machines { background: rgba(255, 122, 0, 0.16); color: var(--orange); }
  .b-hidden_origins { background: rgba(167, 139, 250, 0.16); color: var(--purple); }
  .b-engineering_fails { background: rgba(239, 68, 68, 0.16); color: #F87171; }
  .b-proof { background: #0A1324; color: #CBD5E1; border: 1px solid var(--border); text-transform: none; font-weight: 700; }

  .card-title { margin: 0 0 7px; font-size: 18px; font-weight: 800; line-height: 1.3; color: var(--text); }
  .card.done .card-title { color: #CBD5E1; }
  .card-hook { margin: 0; font-size: 13px; color: var(--muted); line-height: 1.45; }
  .card-meta { margin-top: 9px; font-size: 12px; color: #64748B; display: flex; flex-wrap: wrap; gap: 14px; align-items: center; }
  .card-meta a { color: var(--cyan); text-decoration: none; font-weight: 600; }
  .card-meta a:hover { text-decoration: underline; }
  .card-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }

  .custom-box {
    margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--border);
    display: none; gap: 8px; flex-wrap: wrap; align-items: center;
  }
  .custom-box.open { display: flex; }
  .input {
    background: #070D1A; color: var(--text); border: 1px solid var(--border-bright);
    border-radius: 9px; padding: 9px 12px; font-size: 13px; outline: none;
  }
  .input:focus { border-color: var(--cyan); }
  .custom-box .input { flex: 1; min-width: 240px; }
  select.input { flex: 0 0 auto; min-width: 160px; }

  /* Production Layout */
  .prod-layout { display: grid; grid-template-columns: 310px 1fr; gap: 16px; align-items: start; }
  @media (max-width: 860px) { .prod-layout { grid-template-columns: 1fr; } }
  .ep-list { display: flex; flex-direction: column; gap: 9px; }
  .ep-item {
    background: var(--panel); border: 1.5px solid var(--border); border-radius: 12px;
    padding: 13px 14px; cursor: pointer; text-align: left; width: 100%; color: var(--text);
  }
  .ep-item:hover { border-color: var(--cyan); }
  .ep-item.active { border-color: var(--gold); background: var(--panel-2); }
  .ep-item h4 { margin: 0 0 6px; font-size: 14px; line-height: 1.3; }
  .ep-sub { font-size: 11.5px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 8px; }

  .deck {
    background: var(--panel); border: 1.5px solid var(--border); border-radius: 16px; padding: 20px;
  }
  .deck-head {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start;
    gap: 12px; padding-bottom: 14px; border-bottom: 1px solid var(--border); margin-bottom: 16px;
  }
  .deck-head h2 { margin: 0 0 5px; font-size: 19px; color: var(--gold); }
  .deck-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .prompt-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 12px; margin-top: 14px; }
  .pcard {
    background: #091020; border: 1.5px solid var(--border); border-radius: 12px;
    padding: 13px; display: flex; flex-direction: column; gap: 8px;
    transition: border-color 0.15s ease, background 0.15s ease;
  }
  .pcard.dragover {
    border-color: var(--gold);
    background: rgba(255, 212, 0, 0.08);
  }
  .pcard-actions {
    display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
  }
  .drop-hint { font-size: 11px; color: #64748B; margin-left: auto; }
  .pcard pre {
    margin: 0; white-space: pre-wrap; font-size: 12px; line-height: 1.45;
    background: #050912; border: 1px solid #16233B; border-radius: 8px; padding: 10px;
    color: #E2E8F0; max-height: 160px; overflow: auto;
  }
  .pcard code { color: var(--gold); font-family: "JetBrains Mono", monospace; font-size: 11px; }
  .panel-box {
    background: #091020; border: 1px solid var(--border); border-radius: 12px;
    padding: 14px; margin-top: 14px; font-size: 13px;
  }
  .gate-row { display: flex; gap: 10px; align-items: baseline; padding: 6px 0; border-bottom: 1px solid #132038; }
  .gate-row:last-child { border-bottom: none; }

  /* History Panel */
  .hist-tools {
    display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 16px;
    background: var(--panel); border: 1px solid var(--border);
    border-radius: 14px; padding: 14px;
  }
  .hist-tools .input { flex: 1; min-width: 220px; }
  #dup-result { width: 100%; font-size: 13px; font-weight: 700; display: none; padding: 8px 12px; border-radius: 8px; }
  #dup-result.safe { display: block; background: rgba(34,197,94,0.14); color: #86EFAC; border: 1px solid rgba(34,197,94,0.35); }
  #dup-result.blocked { display: block; background: rgba(239,68,68,0.14); color: #FCA5A5; border: 1px solid rgba(239,68,68,0.4); }

  table {
    width: 100%; border-collapse: collapse; background: var(--panel);
    border-radius: 14px; overflow: hidden; border: 1px solid var(--border);
  }
  th, td { padding: 12px 14px; text-align: left; border-bottom: 1px solid var(--border); font-size: 13px; }
  th { background: #0A1120; color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; }
  tr:last-child td { border-bottom: none; }
  .date-cell { font-family: "JetBrains Mono", monospace; color: var(--gold); white-space: nowrap; font-weight: 700; }

  .modal-bg {
    position: fixed; inset: 0; background: rgba(4, 7, 14, 0.78);
    display: none; align-items: center; justify-content: center; z-index: 1000; padding: 20px;
  }
  .modal-bg.open { display: flex; }
  .modal {
    background: var(--panel); border: 1.5px solid var(--border-bright);
    border-radius: 16px; max-width: 440px; width: 100%; padding: 22px;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.65);
  }
  .modal h3 { margin: 0 0 10px; font-size: 18px; color: var(--gold); }
  .modal p { margin: 0 0 18px; color: var(--muted); font-size: 13.5px; line-height: 1.55; }
  .modal-actions { display: flex; justify-content: flex-end; gap: 10px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="header">
    <div class="brand">
      <h1><span class="dot"></span> Origin Loop — Studio Control Center</h1>
      <p>
        <span>Weekly 7-Topic Lock · Permanent History · OpenMontage Deck</span>
        <span id="ag-status" class="ag-pill ag-sync">Checking Antigravity bridge...</span>
      </p>
    </div>
    <div class="controls">
      <div class="progress-pill">
        <div class="progress-top">
          <span id="week-label">Week #0</span>
          <strong id="progress-txt">0 / 7 Done</strong>
        </div>
        <div class="bar"><div id="bar-fill" class="bar-fill" style="width:0%"></div></div>
      </div>
      <button id="btn-generate" class="btn btn-gold" onclick="generateWeek()">✨ Generate 7 Topics</button>
    </div>
  </div>

  <div class="tabs">
    <button id="tab-week" class="tab active" onclick="switchTab('week')">
      This Week <span id="cnt-week" class="cnt">0/7</span>
    </button>
    <button id="tab-prod" class="tab" onclick="switchTab('prod')">
      🎬 OpenMontage Production <span id="cnt-eps" class="cnt">0</span>
    </button>
    <button id="tab-history" class="tab" onclick="switchTab('history')">
      Permanent History <span id="cnt-hist" class="cnt">0</span>
    </button>
  </div>

  <div id="view-week"></div>

  <div id="view-prod" style="display:none">
    <div class="prod-layout">
      <div class="ep-list" id="ep-list"></div>
      <div class="deck" id="ep-deck">
        <p style="color:var(--muted);margin:0">Select an episode on the left to inspect prompts, check dropped media, run 12-Gate QC, or continue in Antigravity.</p>
      </div>
    </div>
  </div>

  <div id="view-history" style="display:none">
    <div class="hist-tools">
      <input id="dup-input" class="input" placeholder="Test any custom idea before using it (e.g. Why airplane windows have a tiny hole)..." />
      <button class="btn btn-cyan btn-sm" onclick="checkDuplicateIdea()">Check Duplicate</button>
      <input id="hist-search" class="input" placeholder="Filter history by title or date..." oninput="renderHistory()" />
      <div id="dup-result"></div>
    </div>
    <div id="history-table"></div>
  </div>
</div>

<div id="done-modal" class="modal-bg">
  <div class="modal">
    <h3>Mark Topic Permanently Done?</h3>
    <p id="modal-msg"></p>
    <div class="modal-actions">
      <button class="btn btn-ghost btn-sm" onclick="closeModal()">Cancel</button>
      <button id="btn-confirm-done" class="btn btn-done btn-sm" onclick="confirmMarkDone()">✓ Yes, Lock as Done</button>
    </div>
  </div>
</div>

<div id="toast"></div>

<script>
let STATE = null;
let EPISODES = [];
let ACTIVE_SLUG = null;
let ACTIVE_DETAIL = null;
let PENDING_DONE_ID = null;

const PILLAR_LABELS = {
  everyday_design: "Everyday Design",
  mega_machines: "Mega Machines",
  hidden_origins: "Hidden Origins",
  engineering_fails: "Engineering Fails",
};

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

function showToast(msg, ok = true) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.className = ok ? "ok" : "err";
  clearTimeout(window._tt);
  window._tt = setTimeout(() => { el.className = ""; }, 4800);
}

function switchTab(tab) {
  ["week", "prod", "history"].forEach(t => {
    document.getElementById(`tab-${t}`).classList.toggle("active", t === tab);
    document.getElementById(`view-${t}`).style.display = t === tab ? "block" : "none";
  });
  if (tab === "prod") loadEpisodes();
}

async function api(path, method = "GET", body = null) {
  const opts = { method, headers: { "Content-Type": "application/json" } };
  if (body !== null) opts.body = JSON.stringify(body);
  const res = await fetch(path, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

async function loadState() {
  try {
    STATE = await api("/api/state");
    renderAll();
    loadEpisodes(false);
  } catch (e) {
    showToast(e.message, false);
  }
}

function renderAll() {
  if (!STATE) return;
  const done = STATE.done_count || 0;
  const total = STATE.total_slots || 0;
  const pct = total ? Math.round((done / total) * 100) : 0;

  document.getElementById("week-label").textContent = STATE.batch_num > 0 ? `Week #${STATE.batch_num}` : "No Active Week";
  document.getElementById("progress-txt").textContent = `${done} / ${total || 7} Done`;
  document.getElementById("bar-fill").style.width = `${pct}%`;
  document.getElementById("cnt-week").textContent = `${done}/${total || 7}`;
  document.getElementById("cnt-hist").textContent = String(STATE.history_done_count || 0);

  const agEl = document.getElementById("ag-status");
  if (STATE.antigravity_connected) {
    agEl.className = "ag-pill ag-on";
    agEl.textContent = "🟢 Antigravity Direct Launch: Ready";
  } else {
    agEl.className = "ag-pill ag-sync";
    agEl.textContent = "🟡 DB Sync Mode (type 'start today' in Antigravity)";
  }

  const btnGen = document.getElementById("btn-generate");
  if (STATE.can_generate_next) {
    btnGen.disabled = false;
    btnGen.className = "btn btn-gold";
    btnGen.textContent = STATE.batch_num > 0 ? "✨ Generate Next 7 Topics" : "✨ Generate 7 Topics";
  } else {
    const left = (total || 7) - done;
    btnGen.disabled = true;
    btnGen.className = "btn btn-locked";
    btnGen.textContent = `🔒 Locked (${left} left to unlock next 7)`;
  }

  renderWeek();
  renderHistory();
}

function renderWeek() {
  const container = document.getElementById("view-week");
  if (!STATE.slots || STATE.slots.length === 0) {
    container.innerHTML = `
      <div class="empty-hero">
        <h2>Ready for Week #1</h2>
        <p>Click <strong>Generate 7 Topics</strong> to lock 7 balanced, data-backed English Tier-1 topics for Origin Loop. Then click <strong>🚀 Start in Antigravity</strong> on any topic — zero copy-paste!</p>
        <button class="btn btn-gold" onclick="generateWeek()">✨ Generate First 7 Topics</button>
      </div>`;
    return;
  }

  const upNextId = STATE.up_next ? STATE.up_next.id : null;
  let html = '<div class="grid">';
  for (const s of STATE.slots) {
    const isDone = s.status === "done";
    const isNext = s.id === upNextId;
    const agState = s.ag_run_state;
    const cls = isDone ? "card done" : (isNext ? "card up-next" : "card");
    const pillarLbl = PILLAR_LABELS[s.pillar] || s.pillar;
    const doneDate = s.completed_at ? s.completed_at.slice(0, 10) : "";

    let agBadge = "";
    if (!isDone && agState === "RUNNING") {
      agBadge = '<span class="badge b-running">⚡ Running in Antigravity...</span>';
    } else if (!isDone && agState === "IDLE") {
      agBadge = '<span class="badge b-ready">✅ Ready in Antigravity (Check Sidebar)</span>';
    } else if (!isDone && agState) {
      agBadge = '<span class="badge b-ready">🚀 Sent to Antigravity</span>';
    }

    html += `
      <div class="${cls}" id="card-${s.id}">
        <div class="card-row">
          <div class="card-left">
            <div class="badges">
              <span class="badge b-day">Day ${s.slot_day}</span>
              ${isNext ? '<span class="badge b-next">👉 Active / Up Next</span>' : ''}
              ${agBadge}
              ${isDone ? `<span class="badge b-done">✓ Done · ${esc(doneDate)} (Locked)</span>` : ''}
              <span class="badge b-${esc(s.pillar)}">${esc(pillarLbl)}</span>
              <span class="badge b-proof">${esc(s.proof_metric || s.source)} · Score ${Number(s.demand_score || 0).toFixed(0)}</span>
            </div>
            <h3 class="card-title">${esc(s.title)}</h3>
            <p class="card-hook">${esc(s.hook_seed || "")}</p>
            <div class="card-meta">
              <span>Source: <strong>${esc(s.source_channel || s.source)}</strong></span>
              ${s.source_url ? `<a href="${esc(s.source_url)}" target="_blank" rel="noopener">Open Reference ↗</a>` : ''}
            </div>
          </div>
          <div class="card-actions">
            ${isDone ? '' : `
              ${agState ? `<button class="btn btn-cyan btn-sm" onclick="switchTab('prod')">🎬 Open Production</button>` : `<button class="btn btn-launch btn-sm" id="launch-${s.id}" onclick="launchInAntigravity(${s.id})">🚀 Start in Antigravity</button>`}
              <button class="btn btn-ghost btn-sm" onclick="toggleCustom(${s.id})">✎ My Topic</button>
              <button class="btn btn-ghost btn-sm" id="swap-${s.id}" onclick="swapSlot(${s.id})">↻ Swap</button>
              <button class="btn btn-done btn-sm" onclick="askMarkDone(${s.id})">✓ Mark Done</button>
            `}
          </div>
        </div>
        ${isDone ? '' : `
          <div class="custom-box" id="custom-${s.id}">
            <input class="input" id="custom-title-${s.id}" placeholder="Type your own English Short topic (auto-checked against History)..." />
            <select class="input" id="custom-pillar-${s.id}">
              <option value="">Auto-detect Pillar</option>
              <option value="everyday_design">Everyday Design</option>
              <option value="mega_machines">Mega Machines</option>
              <option value="hidden_origins">Hidden Origins</option>
              <option value="engineering_fails">Engineering Fails</option>
            </select>
            <button class="btn btn-cyan btn-sm" onclick="saveCustom(${s.id})">Save Topic</button>
            <button class="btn btn-ghost btn-sm" onclick="toggleCustom(${s.id})">Cancel</button>
          </div>
        `}
      </div>`;
  }
  html += '</div>';
  container.innerHTML = html;
}

async function launchInAntigravity(slotId) {
  const btn = document.getElementById(`launch-${slotId}`);
  if (btn) { btn.disabled = true; btn.textContent = "⏳ Launching..."; }
  try {
    const res = await api("/api/launch-antigravity", "POST", { slot_id: slotId });
    STATE = res.state;
    renderAll();
    if (res.launched) {
      showToast("🚀 Launched directly in Antigravity! Check your Antigravity chat sidebar — zero copy-paste!");
    } else {
      showToast("🎯 Active topic synced to studio.db! Just type 'start today' in Antigravity.");
    }
  } catch (e) {
    showToast(e.message, false);
    renderAll();
  }
}

/* ---------------- OpenMontage Production Tab ---------------- */

async function loadEpisodes(autoOpen = true) {
  try {
    const res = await api("/api/episodes");
    EPISODES = res.episodes || [];
    document.getElementById("cnt-eps").textContent = String(EPISODES.length);
    renderEpisodeList();
    if (autoOpen && EPISODES.length && !ACTIVE_SLUG) {
      openEpisode(EPISODES[0].slug);
    }
  } catch (e) {
    showToast(e.message, false);
  }
}

function renderEpisodeList() {
  const el = document.getElementById("ep-list");
  if (!EPISODES.length) {
    el.innerHTML = '<div class="empty-hero" style="padding:24px"><p>No episodes in studio.db yet. Start a topic from This Week!</p></div>';
    return;
  }
  el.innerHTML = EPISODES.map(e => {
    const qc = e.latest_qc_passed === 1 ? "QC PASS" : (e.latest_qc_passed === 0 ? "QC FAIL" : "NO QC");
    const cls = e.slug === ACTIVE_SLUG ? "ep-item active" : "ep-item";
    return `<button class="${cls}" onclick="openEpisode('${esc(e.slug)}')">
      <h4>${esc(e.title)}</h4>
      <div class="ep-sub">
        <span>${esc(e.format)}</span>
        <span>Clips ${e.clips_dropped}/${e.clips_total}</span>
        <span>Stills ${e.stills_dropped}/${e.stills_total}</span>
        <span>${qc}</span>
      </div>
    </button>`;
  }).join("");
}

async function openEpisode(slug) {
  ACTIVE_SLUG = slug;
  renderEpisodeList();
  const deck = document.getElementById("ep-deck");
  deck.innerHTML = '<p style="color:var(--muted)">Loading episode control deck...</p>';
  try {
    ACTIVE_DETAIL = await api(`/api/episode/${encodeURIComponent(slug)}`);
    renderEpisodeDeck();
  } catch (e) {
    deck.innerHTML = `<p style="color:var(--red)">${esc(e.message)}</p>`;
  }
}

function renderEpisodeDeck() {
  const d = ACTIVE_DETAIL;
  if (!d) return;
  const ep = d.episode;
  const deck = document.getElementById("ep-deck");

  let promptsHtml = "";
  if (d.prompts.length) {
    promptsHtml = '<div class="prompt-grid">' + d.prompts.map((p, idx) => {
      const done = p.drop_status === "dropped";
      const isClip = p.module === "AI_CINEMATIC_CLIP";
      const tag = isClip ? "FLOW VEO" : "NANO STILL";
      const accept = isClip ? "video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" : "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp";
      const upLabel = done ? "↻ Replace File" : (isClip ? "📁 Upload Clip" : "📁 Upload Still");
      return `<div class="pcard" id="pcard-${idx}"
          ondragover="onCardDragOver(event, ${idx})"
          ondragleave="onCardDragLeave(${idx})"
          ondrop="onCardDrop(event, ${idx}, '${esc(ep.slug)}', '${esc(p.scene_id)}', '${esc(p.module)}')">
        <div class="badges" style="margin-bottom:2px">
          <span class="badge ${isClip ? 'b-everyday_design' : 'b-mega_machines'}">${tag} · ${esc(p.scene_id)} · ${esc(p.duration)}</span>
          <span class="badge ${done ? 'b-done' : 'b-warn'}">${done ? 'DROPPED ✓' : 'PENDING'}</span>
        </div>
        <div>Auto-saves as: <code>${esc(p.drop_file)}</code></div>
        <pre id="ep-p-${idx}">${esc(p.prompt)}</pre>
        <div class="pcard-actions">
          <button class="btn btn-cyan btn-sm" onclick="copyText('ep-p-${idx}', this)">📋 Copy Prompt</button>
          <input type="file" id="file-${idx}" accept="${accept}" style="display:none"
            onchange="uploadSceneFile(this.files[0], '${esc(ep.slug)}', '${esc(p.scene_id)}', '${esc(p.module)}', ${idx})" />
          <button class="btn ${done ? 'btn-ghost' : 'btn-done'} btn-sm" id="upbtn-${idx}"
            onclick="document.getElementById('file-${idx}').click()">${upLabel}</button>
          <span class="drop-hint">or drag &amp; drop here</span>
        </div>
      </div>`;
    }).join("") + '</div>';
  } else {
    promptsHtml = '<p style="color:var(--muted)">No Flow/Nano prompts registered for this episode yet.</p>';
  }

  const epAgBadge = ep.ag_run_state === "RUNNING"
    ? '<span class="badge b-running" style="margin-left:8px">⚡ Rendering in Antigravity...</span>'
    : (ep.ag_run_state === "IDLE"
      ? '<span class="badge b-ready" style="margin-left:8px">✅ Ready in Antigravity</span>'
      : '');

  deck.innerHTML = `
    <div class="deck-head">
      <div>
        <h2>${esc(ep.title)}${epAgBadge}</h2>
        <div style="font-size:12px;color:var(--muted)">
          Slug: <code>${esc(ep.slug)}</code> · Format: <strong>${esc(ep.format)}</strong> · Facts: <strong>${d.facts_count}</strong>
        </div>
      </div>
      <div class="deck-actions">
        <button class="btn btn-launch btn-sm" onclick="continueEpisodeInAntigravity('${esc(ep.slug)}')">🚀 Continue in Antigravity</button>
        <button class="btn btn-cyan btn-sm" onclick="checkDrops('${esc(ep.slug)}')">🔍 Check Drops</button>
        <button class="btn btn-ghost btn-sm" onclick="runEpisodeQC('${esc(ep.slug)}')">🛡️ Run 12-Gate QC</button>
        ${d.seo ? `<button class="btn btn-ghost btn-sm" onclick="copySEO()">📋 Copy SEO</button>` : ''}
      </div>
    </div>
    <div id="ep-live-output"></div>
    <h3 style="margin:12px 0 4px;font-size:14px;color:var(--cyan)">Flow & Nano Banana Prompt Board (${d.prompts.length})</h3>
    ${promptsHtml}
  `;
}

async function checkDrops(slug) {
  const out = document.getElementById("ep-live-output");
  out.innerHTML = '<div class="panel-box">Checking dropped clips, stills & global SHA-256 lock...</div>';
  try {
    const res = await api("/api/episode/check", "POST", { slug });
    const rows = (res.items || []).map(it =>
      `<div class="gate-row"><span class="badge ${it.status === 'dropped' ? 'b-done' : 'b-warn'}">${esc(it.status)}</span><strong>${esc(it.scene_id)}</strong><span style="color:var(--muted)">${esc(it.resolution || it.expected || '')}</span></div>`
    ).join("");
    const conflicts = (res.conflicts || []).map(c => `<div style="color:#FCA5A5;margin-top:6px">! ${esc(c)}</div>`).join("");
    out.innerHTML = `<div class="panel-box"><strong>Drop-in Status: ${res.dropped}/${res.total_required} dropped · Ready: ${res.ready ? 'YES ✓' : 'NO'}</strong>${rows}${conflicts}</div>`;
    openEpisode(slug);
  } catch (e) {
    showToast(e.message, false);
  }
}

async function runEpisodeQC(slug) {
  const out = document.getElementById("ep-live-output");
  out.innerHTML = '<div class="panel-box">⏳ Running 12-Gate Documentary Hard QC (takes a few seconds)...</div>';
  try {
    const res = await api("/api/episode/qc", "POST", { slug });
    const gates = Object.entries(res.gates || {}).map(([name, g]) => {
      const cls = g.passed ? "b-done" : (g.severity === "warn" ? "b-warn" : "b-fail");
      const lbl = g.passed ? "PASS" : (g.severity === "warn" ? "WARN" : "FAIL");
      return `<div class="gate-row"><span class="badge ${cls}">${lbl}</span><strong>${esc(name)}</strong><span style="color:var(--muted)">${esc(g.detail)}</span></div>`;
    }).join("");
    out.innerHTML = `<div class="panel-box"><strong>12-Gate QC Verdict: ${res.passed ? 'PASS ✓' : 'FAIL'} (${res.passed_count}/${res.total_gates} gates)</strong>${gates}</div>`;
  } catch (e) {
    showToast(e.message, false);
  }
}

async function continueEpisodeInAntigravity(slug) {
  try {
    const res = await api("/api/episode/launch", "POST", { slug });
    if (res.launched) {
      showToast(`🚀 Opened Antigravity chat to render '${slug}'! Check sidebar.`);
      openEpisode(slug);
    } else {
      showToast(`Tell Antigravity: "continue production for ${slug}"`);
    }
  } catch (e) {
    showToast(e.message, false);
  }
}

function copySEO() {
  const seo = ACTIVE_DETAIL && ACTIVE_DETAIL.seo;
  if (!seo) return;
  const titles = (seo.titles || []).map((t, i) => `${i+1}. ${typeof t === 'string' ? t : (t.title || JSON.stringify(t))}`).join("\n");
  const tags = Array.isArray(seo.tags) ? seo.tags.join(", ") : String(seo.tags || "");
  const txt = `TITLES:\n${titles}\n\nDESCRIPTION:\n${seo.description}\n\nTAGS:\n${tags}\n\nPINNED COMMENT:\n${seo.pinned_comment}`;
  navigator.clipboard.writeText(txt).then(() => showToast("Copied full YouTube SEO package ✓"));
}

function copyText(preId, btn) {
  const txt = document.getElementById(preId).innerText;
  navigator.clipboard.writeText(txt).then(() => {
    const old = btn.innerText;
    btn.innerText = "Copied ✓";
    setTimeout(() => { btn.innerText = old; }, 1400);
  });
}

function onCardDragOver(ev, idx) {
  ev.preventDefault();
  const el = document.getElementById(`pcard-${idx}`);
  if (el) el.classList.add("dragover");
}

function onCardDragLeave(idx) {
  const el = document.getElementById(`pcard-${idx}`);
  if (el) el.classList.remove("dragover");
}

function onCardDrop(ev, idx, slug, sceneId, module) {
  ev.preventDefault();
  onCardDragLeave(idx);
  const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
  if (file) uploadSceneFile(file, slug, sceneId, module, idx);
}

async function uploadSceneFile(file, slug, sceneId, module, idx) {
  if (!file) return;
  const btn = document.getElementById(`upbtn-${idx}`);
  const oldTxt = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = "⏳ Uploading..."; }
  try {
    const qs = new URLSearchParams({ slug, scene_id: sceneId, module, filename: file.name });
    const res = await fetch(`/api/episode/upload?${qs.toString()}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Upload failed");
    ACTIVE_DETAIL = data.detail;
    renderEpisodeDeck();
    loadEpisodes(false);
    showToast(`✓ Auto-renamed & saved to ${data.saved_to} (SHA ${data.sha256})`);
  } catch (e) {
    showToast(e.message, false);
    if (btn) { btn.disabled = false; btn.textContent = oldTxt; }
  }
}

/* ---------------- Permanent History Tab ---------------- */

function renderHistory() {
  const q = (document.getElementById("hist-search").value || "").toLowerCase().trim();
  const rows = (STATE.history || []).filter(r =>
    !q || (r.title || "").toLowerCase().includes(q) || (r.completed_date || "").includes(q) || (r.pillar || "").includes(q)
  );
  const el = document.getElementById("history-table");
  if (!rows.length) {
    el.innerHTML = '<div class="empty-hero"><p>No completed topics in history yet.</p></div>';
    return;
  }
  let html = `<table><thead><tr><th>Date</th><th>Topic</th><th>Pillar</th><th>Record</th></tr></thead><tbody>`;
  for (const r of rows) {
    html += `<tr>
      <td class="date-cell">${esc(r.completed_date)}</td>
      <td><strong>${esc(r.title)}</strong>${r.source_url ? ` <a href="${esc(r.source_url)}" target="_blank" style="color:var(--cyan);text-decoration:none">↗</a>` : ''}</td>
      <td><span class="badge b-${esc(r.pillar)}">${esc(PILLAR_LABELS[r.pillar] || r.pillar)}</span></td>
      <td style="color:var(--muted)">${esc(r.notes || r.outcome)}</td>
    </tr>`;
  }
  html += '</tbody></table>';
  el.innerHTML = html;
}

async function generateWeek() {
  const btn = document.getElementById("btn-generate");
  btn.disabled = true;
  btn.textContent = "⏳ Scouting live English topics...";
  try {
    const res = await api("/api/generate", "POST", {});
    STATE = res.state;
    renderAll();
    showToast(`Week #${STATE.batch_num} locked with 7 fresh English topics!`);
  } catch (e) {
    showToast(e.message, false);
    renderAll();
  }
}

function askMarkDone(slotId) {
  const slot = STATE.slots.find(s => s.id === slotId);
  if (!slot) return;
  PENDING_DONE_ID = slotId;
  document.getElementById("modal-msg").innerHTML =
    `<strong>Day ${slot.slot_day}:</strong> "${esc(slot.title)}"<br><br>` +
    `This action is <strong>permanent</strong> — it cannot be unmarked. It will move into Permanent History with today's date so it is never repeated.`;
  document.getElementById("done-modal").classList.add("open");
}

function closeModal() {
  PENDING_DONE_ID = null;
  document.getElementById("done-modal").classList.remove("open");
}

async function confirmMarkDone() {
  if (!PENDING_DONE_ID) return;
  const id = PENDING_DONE_ID;
  const btn = document.getElementById("btn-confirm-done");
  btn.disabled = true;
  try {
    const res = await api("/api/done", "POST", { slot_id: id });
    STATE = res.state;
    closeModal();
    renderAll();
    if (STATE.can_generate_next) {
      showToast("7/7 Done! Next 7 topics button is now UNLOCKED ✨");
    } else {
      showToast(`Locked as Done & saved to History (${STATE.done_count}/7 complete).`);
    }
  } catch (e) {
    showToast(e.message, false);
  } finally {
    btn.disabled = false;
  }
}

async function swapSlot(slotId) {
  const btn = document.getElementById(`swap-${slotId}`);
  if (btn) { btn.disabled = true; btn.textContent = "⏳..."; }
  try {
    const res = await api("/api/swap", "POST", { slot_id: slotId });
    STATE = res.state;
    renderAll();
    showToast("Swapped! Old topic blacklisted so it won't return.");
  } catch (e) {
    showToast(e.message, false);
    renderAll();
  }
}

function toggleCustom(slotId) {
  const box = document.getElementById(`custom-${slotId}`);
  if (box) box.classList.toggle("open");
}

async function saveCustom(slotId) {
  const title = document.getElementById(`custom-title-${slotId}`).value.trim();
  const pillar = document.getElementById(`custom-pillar-${slotId}`).value;
  try {
    const res = await api("/api/custom", "POST", { slot_id: slotId, title, pillar });
    STATE = res.state;
    renderAll();
    showToast("Custom topic saved to this slot!");
  } catch (e) {
    showToast(e.message, false);
  }
}

async function checkDuplicateIdea() {
  const title = document.getElementById("dup-input").value.trim();
  const out = document.getElementById("dup-result");
  if (!title) return;
  try {
    const res = await api("/api/check-dup", "POST", { title });
    if (res.duplicate) {
      out.className = "blocked";
      out.textContent = `BLOCKED — Already used (${res.duplicate.reason} on ${res.duplicate.date}): "${res.duplicate.title}"`;
    } else {
      out.className = "safe";
      out.textContent = `CLEAR ✓ — "${title}" has never been used in Origin Loop.`;
    }
  } catch (e) {
    showToast(e.message, false);
  }
}

loadState();
setInterval(() => {
  if (STATE && (STATE.slots || []).some(s => s.ag_run_state === "RUNNING")) {
    loadState();
  }
  if (ACTIVE_SLUG && ACTIVE_DETAIL && ACTIVE_DETAIL.episode && ACTIVE_DETAIL.episode.ag_run_state === "RUNNING") {
    openEpisode(ACTIVE_SLUG);
  }
}, 8000);
</script>
</body>
</html>
"""


def _make_handler(db_path: Path | None = None):
    class WeeklyUIHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def _send_json(self, payload: dict[str, Any], status: int = HTTPStatus.OK) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(raw)

        def _read_json(self) -> dict[str, Any]:
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length <= 0:
                return {}
            raw = self.rfile.read(min(length, 65536))
            return json.loads(raw.decode("utf-8"))

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path in ("/", "/index.html"):
                body = HTML_PAGE.encode("utf-8")
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if parsed.path == "/api/state":
                st = _enrich_weekly_state(studio_db.get_weekly_state(db_path=db_path))
                self._send_json(st)
                return
            if parsed.path == "/api/episodes":
                self._send_json({"episodes": studio_db.list_episodes(db_path=db_path)})
                return
            if parsed.path.startswith("/api/episode/"):
                slug = unquote(parsed.path[len("/api/episode/"):]).strip("/")
                try:
                    self._send_json(_episode_detail_payload(slug, db_path=db_path))
                except KeyError as e:
                    self._send_json({"error": str(e)}, status=HTTPStatus.NOT_FOUND)
                return
            self._send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            try:
                if parsed.path == "/api/episode/upload":
                    qs = parse_qs(parsed.query)
                    slug = (qs.get("slug") or [""])[0].strip()
                    scene_id = (qs.get("scene_id") or [""])[0].strip()
                    module = (qs.get("module") or [""])[0].strip()
                    filename = (qs.get("filename") or [""])[0].strip()
                    length = int(self.headers.get("Content-Length", "0") or 0)
                    if length <= 0:
                        raise ValueError("Empty file upload.")
                    if length > MAX_UPLOAD_BYTES:
                        raise ValueError(f"File too large (max {MAX_UPLOAD_BYTES // (1024 * 1024)} MB).")
                    chunks: list[bytes] = []
                    remaining = length
                    while remaining > 0:
                        chunk = self.rfile.read(min(remaining, 1024 * 1024))
                        if not chunk:
                            break
                        chunks.append(chunk)
                        remaining -= len(chunk)
                    res = _save_uploaded_scene_asset(
                        slug, scene_id, module, b"".join(chunks), filename, db_path=db_path
                    )
                    self._send_json(res)
                    return

                body = self._read_json()
                if parsed.path == "/api/generate":
                    res = generate_locked_week(db_path=db_path)
                    res["state"]["antigravity_connected"] = _antigravity_connected()
                    self._send_json(res)
                    return
                if parsed.path == "/api/done":
                    slot_id = int(body["slot_id"])
                    res = studio_db.mark_weekly_slot_done(slot_id, db_path=db_path)
                    res["state"]["antigravity_connected"] = _antigravity_connected()
                    self._send_json(res)
                    return
                if parsed.path == "/api/swap":
                    slot_id = int(body["slot_id"])
                    res = swap_weekly_slot(slot_id, db_path=db_path)
                    res["state"]["antigravity_connected"] = _antigravity_connected()
                    self._send_json(res)
                    return
                if parsed.path == "/api/custom":
                    slot_id = int(body["slot_id"])
                    title = str(body.get("title") or "")
                    pillar = str(body.get("pillar") or "") or None
                    res = set_custom_weekly_slot(slot_id, title, pillar=pillar, db_path=db_path)
                    res["state"]["antigravity_connected"] = _antigravity_connected()
                    self._send_json(res)
                    return
                if parsed.path == "/api/check-dup":
                    title = str(body.get("title") or "").strip()
                    dup = studio_db.check_topic_duplicate(title, db_path=db_path)
                    self._send_json({"title": title, "duplicate": dup})
                    return
                if parsed.path == "/api/launch-antigravity":
                    slot_id = int(body["slot_id"])
                    act = studio_db.set_active_weekly_slot(slot_id, db_path=db_path)
                    slot = act["slot"]
                    title = f"Origin Loop W{slot['batch_num']} D{slot['slot_day']}: {slot['title'][:46]}"
                    prompt = (
                        "Read ORIGIN_LOOP_BIBLE.md and run `.venv/bin/python studio.py today` to load today's "
                        "locked Origin Loop Short topic from studio.db. Then run Checkpoint 1 "
                        "(2-source verified research, 85-92 word English Tier-1 Short script, scene plan, "
                        "and Flow/Nano prompts synced to studio.db) and pause for my approval."
                    )
                    launch = _create_antigravity_conversation(title, prompt, tags=["origin-loop", slot["pillar"]])
                    if launch.get("conversation_id"):
                        act = studio_db.set_active_weekly_slot(
                            slot_id, launched_conv_id=launch["conversation_id"], db_path=db_path
                        )
                    st = _enrich_weekly_state(act["state"])
                    self._send_json({**launch, "state": st})
                    return
                if parsed.path == "/api/episode/check":
                    slug = str(body.get("slug") or "").strip()
                    self._send_json(studio_db.check_episode_drops(slug, db_path=db_path))
                    return
                if parsed.path == "/api/episode/qc":
                    slug = str(body.get("slug") or "").strip()
                    self._send_json(audit_origin_loop_episode(slug))
                    return
                if parsed.path == "/api/episode/launch":
                    slug = str(body.get("slug") or "").strip()
                    title = f"Origin Loop Production: {slug}"
                    prompt = (
                        f"Read ORIGIN_LOOP_BIBLE.md and run `.venv/bin/python studio.py check {slug}` "
                        f"to inspect dropped assets for episode `{slug}`. If media is ready, proceed with "
                        f"production/render and 12-Gate QC (`studio.py qc {slug}`)."
                    )
                    launch = _create_antigravity_conversation(title, prompt, tags=["origin-loop", "production"])
                    if launch.get("conversation_id"):
                        studio_db.set_pref(f"episode_conv:{slug}", launch["conversation_id"], db_path=db_path)
                    self._send_json(launch)
                    return
                self._send_json({"error": "Unknown endpoint"}, status=HTTPStatus.NOT_FOUND)
            except PermissionError as e:
                self._send_json({"error": str(e)}, status=HTTPStatus.CONFLICT)
            except (ValueError, KeyError) as e:
                self._send_json({"error": str(e)}, status=HTTPStatus.BAD_REQUEST)
            except Exception as e:
                self._send_json({"error": str(e)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)

    return WeeklyUIHandler


def serve_weekly_ui(
    *,
    host: str = "127.0.0.1",
    port: int = 8765,
    open_browser: bool = True,
    db_path: Path | None = None,
) -> None:
    """Start the Origin Loop Studio Control Center local web server."""
    studio_db.sync_episodes_into_history(db_path=db_path)
    server = ThreadingHTTPServer((host, int(port)), _make_handler(db_path=db_path))
    url = f"http://{host}:{port}"
    mode = "Direct Antigravity Launch READY" if _antigravity_connected() else "DB Sync Mode"
    print(f"Origin Loop Studio Control Center running at: {url} ({mode})")
    print("Press Ctrl+C to stop.")
    if open_browser:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped Origin Loop Studio Control Center.")
    finally:
        server.server_close()
