#!/usr/bin/env python3
"""Origin Loop (@OriginLoop) Studio CLI — Manage episodes, prompts, scripts, SEO & backups via studio.db.

Usage:
  .venv/bin/python studio.py ui [--port 8765] [--no-open]
  .venv/bin/python studio.py week [--generate]
  .venv/bin/python studio.py today [--done]
  .venv/bin/python studio.py list
  .venv/bin/python studio.py prompts <slug> [--html] [--open]
  .venv/bin/python studio.py check <slug>
  .venv/bin/python studio.py script <slug> [--export FILE] [--import FILE]
  .venv/bin/python studio.py seo <slug>
  .venv/bin/python studio.py search "<query>"
  .venv/bin/python studio.py sync <slug>
  .venv/bin/python studio.py backup
  .venv/bin/python studio.py prefs [key=value]
"""

from __future__ import annotations

import argparse
import html
import json
import sys
import webbrowser
from pathlib import Path

from lib import studio_db
from lib.origin_loop_utils import (
    apply_prompt_guard,
    audit_origin_loop_episode,
    normalize_prompt_duration_s,
)
from lib.topic_scout import generate_locked_week, run_topic_scout
from lib.weekly_ui import serve_weekly_ui

REPO_ROOT = Path(__file__).resolve().parent


def _cmd_list(_args: argparse.Namespace) -> int:
    rows = studio_db.list_episodes()
    if not rows:
        print("No episodes in studio.db yet. Run `python studio.py sync <slug>` or create a new episode.")
        return 0
    header = f"{'ID':<3} {'SLUG':<28} {'FMT':<9} {'STATUS':<10} {'CLIPS':<7} {'STILLS':<7} {'DUR':<7} {'QC':<8} {'COST':<6}"
    print(header)
    print("-" * len(header))
    for r in rows:
        dur = f"{r['duration_s']:.1f}s" if r["duration_s"] else "-"
        qc = "PASS" if r["latest_qc_passed"] == 1 else ("FAIL" if r["latest_qc_passed"] == 0 else "-")
        clips = f"{r['clips_dropped']}/{r['clips_total']}"
        stills = f"{r['stills_dropped']}/{r['stills_total']}"
        print(
            f"{r['id']:<3} {r['slug']:<28} {r['format']:<9} {r['status']:<10} "
            f"{clips:<7} {stills:<7} {dur:<7} {qc:<8} ${r['api_cost_usd']:.2f}"
        )
    return 0


def _scene_duration_info(sc: dict) -> tuple[int | None, str, str]:
    t0, t1 = sc.get("start_s"), sc.get("end_s")
    mod = sc.get("module") or "AI_CINEMATIC_CLIP"
    if t0 is not None and t1 is not None:
        raw_dur = float(t1) - float(t0)
        dur = normalize_prompt_duration_s(raw_dur, mod)
        m0, s0 = divmod(int(round(float(t0))), 60)
        m1, s1 = divmod(int(round(float(t1))), 60)
        span = f"{int(m0)}:{s0:02d}–{int(m1)}:{s1:02d}"
        return dur, f"{dur}s", span
    return None, "n/a", ""


def _build_prompt_html(detail: dict) -> Path:
    ep = detail["episode"]
    slug = ep["slug"]
    aspect = "9:16" if ep["format"] == "short" else "16:9"
    cards_html = []

    for sc in detail["scenes"]:
        mod = sc["module"]
        if mod not in ("AI_CINEMATIC_CLIP", "NANO_STILL"):
            continue
        dur, dur_lbl, span = _scene_duration_info(sc)
        raw_p = (sc.get("prompt") or sc.get("description") or "").strip()
        if mod == "AI_CINEMATIC_CLIP":
            prefix = f"[{aspect}, {dur_lbl} clip, cinematic 35mm realism]" if dur is not None else f"[{aspect} cinematic 35mm realism]"
        else:
            prefix = f"[{aspect}, {dur_lbl} animated still, cinematic photorealistic still]" if dur is not None else f"[{aspect} cinematic photorealistic still]"
        full_p = apply_prompt_guard(f"{prefix} {raw_p}" if raw_p else "", mod)
        drop_file = (
            f"projects/{slug}/assets/hero_clips/{sc['scene_id']}.mp4"
            if mod == "AI_CINEMATIC_CLIP"
            else f"projects/{slug}/assets/images/{sc['scene_id']}.png"
        )
        badge_cls = "done" if sc["drop_status"] == "dropped" else "pending"
        badge_txt = "DROPPED ✓" if sc["drop_status"] == "dropped" else "PENDING"
        tool_tag = "GOOGLE FLOW (VEO)" if mod == "AI_CINEMATIC_CLIP" else "NANO BANANA STILL"
        dur_meta = f"Duration: <code>{html.escape(dur_lbl)}</code> ({html.escape(span)}) · " if dur is not None else ""
        cards_html.append(
            f"""
            <div class="card">
              <div class="card-top">
                <span class="tag {mod.lower()}">{tool_tag} · {html.escape(sc['scene_id'])} · {html.escape(dur_lbl)}</span>
                <span class="status {badge_cls}">{badge_txt}</span>
              </div>
              <div class="meta">{dur_meta}Save as: <code>{html.escape(drop_file)}</code></div>
              <div class="purpose">{html.escape(sc.get('beat_purpose') or sc.get('description') or '')}</div>
              <pre id="p_{html.escape(sc['scene_id'])}">{html.escape(full_p)}</pre>
              <button onclick="copyPrompt('p_{html.escape(sc['scene_id'])}', this)">Copy Prompt</button>
            </div>
            """
        )

    out_html = Path("/tmp") / f"origin_loop_prompts_{slug}.html"
    doc = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Origin Loop Prompts — {html.escape(ep['title'])}</title>
<style>
  body {{ background:#070B14; color:#FFFFFF; font-family:Inter,system-ui,sans-serif; margin:0; padding:32px; }}
  h1 {{ color:#FFD400; margin:0 0 6px; font-size:26px; }}
  .sub {{ color:#38BDF8; font-size:14px; margin-bottom:24px; }}
  .grid {{ display:grid; grid-template-columns:repeat(auto-fill, minmax(460px, 1fr)); gap:18px; }}
  .card {{ background:#0D1829; border:1.5px solid #0B3B45; border-radius:14px; padding:18px; display:flex; flex-direction:column; gap:10px; }}
  .card-top {{ display:flex; justify-content:space-between; align-items:center; }}
  .tag {{ font-weight:800; font-size:12px; letter-spacing:0.06em; padding:4px 10px; border-radius:6px; }}
  .tag.ai_cinematic_clip {{ background:#0B3B45; color:#38BDF8; }}
  .tag.nano_still {{ background:#2B1D0B; color:#FF7A00; }}
  .status {{ font-weight:800; font-size:12px; padding:4px 10px; border-radius:6px; }}
  .status.done {{ background:#0E3A2A; color:#34D399; }}
  .status.pending {{ background:#3B2B08; color:#FFD400; }}
  .meta {{ font-size:12px; color:#94A3B8; }}
  code {{ color:#FFD400; font-family:JetBrains Mono,monospace; }}
  .purpose {{ font-size:13px; color:#CBD5E1; }}
  pre {{ white-space:pre-wrap; background:#070B14; border:1px solid #1E293B; border-radius:10px; padding:12px; margin:0; font-size:13px; line-height:1.45; color:#F8FAFC; }}
  button {{ align-self:flex-start; background:#38BDF8; color:#070B14; border:none; border-radius:8px; padding:9px 16px; font-weight:900; cursor:pointer; }}
  button:hover {{ background:#FFD400; }}
</style>
</head>
<body>
  <h1>Origin Loop Prompt Board — {html.escape(ep['title'])}</h1>
  <div class="sub">Slug: <code>{html.escape(slug)}</code> · Format: <code>{html.escape(ep['format'])} ({aspect})</code> · Generated live from <code>studio.db</code> (zero .md clutter)</div>
  <div class="grid">{''.join(cards_html)}</div>
  <script>
    function copyPrompt(id, btn) {{
      const txt = document.getElementById(id).innerText;
      navigator.clipboard.writeText(txt).then(() => {{
        const prev = btn.innerText;
        btn.innerText = 'Copied ✓';
        setTimeout(() => btn.innerText = prev, 1400);
      }});
    }}
  </script>
</body>
</html>"""
    out_html.write_text(doc, encoding="utf-8")
    return out_html


def _cmd_prompts(args: argparse.Namespace) -> int:
    detail = studio_db.get_episode_detail(args.slug)
    ep = detail["episode"]
    aspect = "9:16" if ep["format"] == "short" else "16:9"

    if args.html or args.open:
        out_html = _build_prompt_html(detail)
        print(f"1-Click Copy Prompt Board written to: {out_html}")
        if args.open:
            webbrowser.open(f"file://{out_html}")
        return 0

    print(f"=== PROMPTS: {ep['title']} ({ep['slug']} · {aspect}) ===")
    for sc in detail["scenes"]:
        mod = sc["module"]
        if mod not in ("AI_CINEMATIC_CLIP", "NANO_STILL"):
            continue
        dur, dur_lbl, span = _scene_duration_info(sc)
        drop_file = (
            f"assets/hero_clips/{sc['scene_id']}.mp4"
            if mod == "AI_CINEMATIC_CLIP"
            else f"assets/images/{sc['scene_id']}.png"
        )
        raw_p = (sc.get("prompt") or sc.get("description") or "").strip()
        prefix = f"[{aspect}, {dur_lbl}]" if dur is not None else f"[{aspect}]"
        full_p = apply_prompt_guard(f"{prefix} {raw_p}" if raw_p else "", mod)
        span_note = f" | {dur_lbl} ({span})" if dur is not None else ""
        print(f"\n[{mod}] {sc['scene_id']}{span_note} ({sc['drop_status'].upper()}) -> {drop_file}")
        print(full_p)
    print(f"\nTip: run `.venv/bin/python studio.py prompts {ep['slug']} --html` for a 1-click Copy HTML board.")
    return 0


def _cmd_check(args: argparse.Namespace) -> int:
    res = studio_db.check_episode_drops(args.slug)
    print(f"=== DROP-IN CHECK: {res['slug']} ({res['format']}) ===")
    print(f"Status: {res['dropped']}/{res['total_required']} dropped | Ready: {'YES' if res['ready'] else 'NO'}")
    for it in res["items"]:
        extra = f" ({it.get('sha256')}, {it.get('resolution')})" if it.get("resolution") else (f" ({it.get('sha256')})" if it.get("sha256") else f" -> {it.get('expected')}")
        print(f"  - {it['scene_id']} [{it['module']}] : {it['status'].upper()}{extra}")
    if res["conflicts"]:
        print("\nCONFLICTS / BLOCKERS:")
        for c in res["conflicts"]:
            print(f"  ! {c}")
        return 1
    return 0


def _cmd_script(args: argparse.Namespace) -> int:
    if args.import_file:
        src = Path(args.import_file)
        res = studio_db.import_script_editable(args.slug, src.read_text(encoding="utf-8"))
        print(
            f"Imported edited script for '{res['slug']}': "
            f"{res['updated_sections']} sections updated ({res['total_words']} words)."
        )
        if res["artifact_synced"]:
            print(f"Synced artifact: {res['artifact_synced']}")
        return 0

    text = studio_db.export_script_editable(args.slug)
    if args.export_file:
        out = Path(args.export_file)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text, encoding="utf-8")
        print(f"Exported editable script to: {out}")
        return 0

    print(text)
    return 0


def _cmd_seo(args: argparse.Namespace) -> int:
    detail = studio_db.get_episode_detail(args.slug)
    seo = detail["seo"]
    if not seo:
        print(f"No SEO packaging stored yet for '{args.slug}'.")
        return 1
    print(f"=== YOUTUBE SEO PACKAGE: {detail['episode']['title']} ===\n")
    titles = json.loads(seo["titles_json"] or "[]")
    print("TITLES:")
    for idx, t in enumerate(titles, start=1):
        label = t.get("title") if isinstance(t, dict) else str(t)
        print(f"  {idx}. {label}")
    print("\nDESCRIPTION:\n" + (seo["description"] or ""))
    tags = json.loads(seo["tags_json"] or "[]")
    tag_str = ", ".join(tags) if isinstance(tags, list) else str(tags)
    print(f"\nTAGS ({len(tag_str)} chars):\n{tag_str}")
    if seo["pinned_comment"]:
        print(f"\nPINNED COMMENT:\n{seo['pinned_comment']}")
    thumbs = json.loads(seo["thumbnails_json"] or "[]")
    if thumbs:
        print("\nA/B THUMBNAIL CONCEPTS:")
        for idx, th in enumerate(thumbs, start=1):
            if isinstance(th, dict):
                print(f"  Concept {idx}: {th.get('headline') or th.get('concept') or th}")
            else:
                print(f"  Concept {idx}: {th}")
    return 0


def _cmd_search(args: argparse.Namespace) -> int:
    res = studio_db.search_studio(args.query)
    print(f"=== SEARCH: '{args.query}' ===")
    print(f"Episodes ({len(res['episodes'])}):")
    for e in res["episodes"]:
        print(f"  - [{e['id']}] {e['slug']} ({e['format']}, {e['status']}): {e['title']}")
    print(f"Verified Facts ({len(res['facts'])}):")
    for f in res["facts"]:
        print(f"  - [{f['slug']}] {f['claim']}")
    print(f"Scenes/Prompts ({len(res['scenes'])}):")
    for s in res["scenes"]:
        print(f"  - [{s['slug']}/{s['scene_id']} · {s['module']}] {s['beat_purpose'] or ''}")
    return 0


def _cmd_sync(args: argparse.Namespace) -> int:
    pdir = REPO_ROOT / "projects" / args.slug
    if not pdir.exists():
        print(f"Project folder not found: {pdir}", file=sys.stderr)
        return 1
    res = studio_db.sync_episode_from_project(pdir)
    print(json.dumps(res, indent=2))
    return 0


def _cmd_backup(_args: argparse.Namespace) -> int:
    res = studio_db.backup_db()
    print(f"SQL backup : {res['sql_backup']}")
    print(f"JSON backup: {res['json_backup']}")
    return 0


def _cmd_qc(args: argparse.Namespace) -> int:
    vpath = Path(args.video) if getattr(args, "video", None) else None
    if vpath and not vpath.is_absolute():
        cand = REPO_ROOT / "projects" / args.slug / vpath
        vpath = cand if cand.exists() else (REPO_ROOT / vpath)
    res = audit_origin_loop_episode(args.slug, video_path=vpath)
    verdict = "PASS" if res["passed"] else "FAIL"
    print(f"=== ORIGIN LOOP 9+ DOCUMENTARY HARD QC (12 GATES): {res['slug']} ({res['format']}) ===")
    print(f"Overall: {verdict} ({res['passed_count']}/{res['total_gates']} gates passed)\n")
    for name, g in res["gates"].items():
        tag = "PASS" if g["passed"] else ("WARN" if g["severity"] == "warn" else "FAIL")
        print(f"  [{tag:<4}] {name:<30} {g['detail']}")
    if args.record and res.get("technical_qc"):
        final_mp4 = vpath if (vpath and vpath.exists()) else (REPO_ROOT / "projects" / args.slug / "renders" / "final.mp4")
        rel = str(final_mp4.relative_to(REPO_ROOT)) if final_mp4.exists() else None
        studio_db.record_qc_run(args.slug, res["technical_qc"], final_mp4_path=rel)
        print("\nRecorded QC run in studio.db.")
    return 0 if res["passed"] else 1


def _cmd_prefs(args: argparse.Namespace) -> int:
    if args.assign:
        for kv in args.assign:
            if "=" not in kv:
                print(f"Invalid preference '{kv}' — use key=value", file=sys.stderr)
                return 1
            k, v = kv.split("=", 1)
            studio_db.set_pref(k, v)
    prefs = studio_db.get_prefs()
    for k, v in prefs.items():
        print(f"{k} = {v}")
    return 0


def _print_compact_ideas(rows: list[dict], heading: str) -> None:
    print(f"=== {heading} ===")
    if not rows:
        print("  (none — run `.venv/bin/python studio.py scout` to fetch fresh English topics)")
        return
    print(f"{'ID':<4} {'SCR':<5} {'PILLAR':<17} {'PROOF':<26} {'TOPIC'}")
    print("-" * 105)
    for r in rows:
        title = (r.get("title") or "").strip()
        if len(title) > 58:
            title = title[:55] + "..."
        proof = (r.get("proof_metric") or r.get("source") or "-")[:25]
        print(
            f"#{r['id']:<3} {float(r['demand_score']):<5.1f} {r['pillar']:<17} {proof:<26} {title}"
        )


def _print_topic_brief(brief: dict) -> None:
    active = brief.get("active")
    counts = brief.get("counts", {})
    covered = brief.get("covered_slugs", [])
    print("=== ORIGIN LOOP SESSION BRIEF (CONTEXT-SAFE) ===")
    print(
        f"Backlog: {counts.get('new', 0)} new | {counts.get('picked', 0)} picked | "
        f"{counts.get('done', 0)} done | {counts.get('skipped', 0)} skipped"
    )
    if covered:
        print("Already Covered (DO NOT REPEAT): " + ", ".join(covered[:12]))
    if not active:
        print("\nActive Topic: NONE — pick one with `.venv/bin/python studio.py pick <ID>`")
        if brief.get("top_backup"):
            print("Top Ready Candidates:")
            for r in brief["top_backup"]:
                print(f"  #{r['id']} [{r['demand_score']:.1f} | {r['pillar']}] {r['title']} ({r['proof_metric']})")
        return
    print(f"\nACTIVE TOPIC (#{active['id']} | {active['pillar']} | Score {active['demand_score']:.1f}/100)")
    print(f"  Title    : {active['title']}")
    print(f"  Proof    : {active.get('proof_metric') or active['source']} ({active.get('source_channel') or '-'})")
    if active.get("source_url"):
        print(f"  Ref URL  : {active['source_url']}")
    if active.get("hook_seed"):
        print(f"  Angle    : {active['hook_seed']}")
    print("  Target   : English Tier-1 (US/UK) Short | 35-45s | 85-92 words | 0-2s real hook + number")
    print("  DNA Rule : Engineering/science/origin lens; 2-source facts; unified cinema + Nano cutaways.")


def _cmd_scout(args: argparse.Namespace) -> int:
    res = run_topic_scout(pillar=args.pillar, top=args.top, include_suggest=not args.no_suggest)
    stats_str = ", ".join(f"{k}={v}" for k, v in sorted(res["source_stats"].items()))
    up = res["upsert"]
    print(
        f"Scouted ({stats_str}) -> +{up['inserted']} new, {up['updated']} refreshed, "
        f"{res['pruned']} pruned | Backlog: {res['counts']['new']} new"
    )
    label = f"TOP {len(res['top'])} ENGLISH TOPICS" + (f" ({args.pillar})" if args.pillar else "")
    _print_compact_ideas(res["top"], label)
    print("\nNext: `.venv/bin/python studio.py pick <ID>` to lock one, or `skip <ID>` to reject.")
    return 0


def _cmd_ideas(args: argparse.Namespace) -> int:
    rows = studio_db.list_topic_ideas(status=args.status, pillar=args.pillar, limit=args.top)
    counts = studio_db.count_topic_ideas()
    label = f"TOPIC BACKLOG ({args.status.upper()}, top {args.top})" + (f" [{args.pillar}]" if args.pillar else "")
    _print_compact_ideas(rows, label)
    print(
        f"Counts: {counts['new']} new | {counts['picked']} picked | "
        f"{counts['done']} done | {counts['skipped']} skipped"
    )
    return 0


def _cmd_pick(args: argparse.Namespace) -> int:
    studio_db.set_topic_status(args.id, "picked", exclusive_pick=True)
    _print_topic_brief(studio_db.get_active_topic_brief())
    return 0


def _cmd_brief(_args: argparse.Namespace) -> int:
    _print_topic_brief(studio_db.get_active_topic_brief())
    return 0


def _cmd_skip(args: argparse.Namespace) -> int:
    for tid in args.ids:
        row = studio_db.set_topic_status(tid, "skipped", exclusive_pick=False)
        print(f"Skipped #{row['id']}: {row['title']}")
    return 0


def _cmd_done(args: argparse.Namespace) -> int:
    row = studio_db.set_topic_status(args.id, "done", linked_slug=args.slug, exclusive_pick=False)
    print(f"Marked DONE #{row['id']}: {row['title']}" + (f" (slug={args.slug})" if args.slug else ""))
    return 0


def _cmd_ui(args: argparse.Namespace) -> int:
    serve_weekly_ui(host="127.0.0.1", port=args.port, open_browser=not args.no_open)
    return 0


def _cmd_week(args: argparse.Namespace) -> int:
    state = studio_db.get_weekly_state()
    if args.generate:
        try:
            res = generate_locked_week()
            state = res["state"]
            print(f"Locked Week #{state['batch_num']} with 7 fresh English Tier-1 topics!")
        except PermissionError as e:
            print(f"LOCKED: {e}", file=sys.stderr)
            return 1
    if not state["slots"]:
        print("No active week yet. Run `.venv/bin/python studio.py ui` or `.venv/bin/python studio.py week --generate`.")
        return 0
    up_id = state["up_next"]["id"] if state["up_next"] else None
    lock_note = "UNLOCKED (ready for next 7)" if state["can_generate_next"] else f"LOCKED ({state['done_count']}/7 done)"
    print(f"=== ORIGIN LOOP WEEK #{state['batch_num']} — {lock_note} ===")
    for s in state["slots"]:
        if s["status"] == "done":
            tag = f"DONE {(s['completed_at'] or '')[:10]}"
        elif s["id"] == up_id:
            tag = "TODAY ->"
        else:
            tag = "PENDING"
        title = s["title"][:54] + ("..." if len(s["title"]) > 54 else "")
        print(f"  Day {s['slot_day']} [{tag:<15}] {s['pillar']:<17} {title} ({s.get('proof_metric') or s['source']})")
    print(f"Permanent History: {state['history_done_count']} completed | Launch UI: `.venv/bin/python studio.py ui`")
    return 0


def _cmd_today(args: argparse.Namespace) -> int:
    state = studio_db.get_weekly_state()
    up = state.get("up_next")
    if not up:
        print("=== ORIGIN LOOP TODAY (CONTEXT-SAFE) ===")
        print(f"All 7 topics in Week #{state['batch_num']} are DONE! Run `studio.py ui` or `studio.py week --generate` for the next 7.")
        return 0
    if args.done:
        res = studio_db.mark_weekly_slot_done(up["id"])
        st = res["state"]
        print(f"PERMANENTLY MARKED DONE: Day {up['slot_day']} — {up['title']} ({st['done_count']}/7 complete)")
        if st["can_generate_next"]:
            print("7/7 COMPLETE! Next 7 topics are now UNLOCKED.")
        elif st["up_next"]:
            nxt = st["up_next"]
            print(f"Next Up -> Day {nxt['slot_day']}: {nxt['title']}")
        return 0
    print(f"=== ORIGIN LOOP TODAY (Week #{up['batch_num']} · Day {up['slot_day']}/7) ===")
    print(f"  Topic   : {up['title']}")
    print(f"  Pillar  : {up['pillar']} | Proof: {up.get('proof_metric') or up['source']} ({up.get('source_channel') or '-'})")
    if up.get("source_url"):
        print(f"  Ref URL : {up['source_url']}")
    if up.get("hook_seed"):
        print(f"  Angle   : {up['hook_seed']}")
    print("  Target  : English Tier-1 (US/UK) Short | 35-45s | 85-92 words | 0-2s real hook + number")
    print(f"  Progress: {state['done_count']}/7 Done | Mark permanent done: `.venv/bin/python studio.py today --done`")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Origin Loop Studio CLI (SQLite studio.db)")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_ui = sub.add_parser("ui", help="Launch the Origin Loop Weekly Topic Studio Web UI")
    p_ui.add_argument("--port", type=int, default=8765, help="Local port (default 8765)")
    p_ui.add_argument("--no-open", action="store_true", help="Do not auto-open system browser")
    p_ui.set_defaults(func=_cmd_ui)

    p_wk = sub.add_parser("week", help="View locked 7-day calendar (or --generate when 7/7 done)")
    p_wk.add_argument("--generate", action="store_true", help="Generate & lock next 7 topics (only allowed when 0 pending)")
    p_wk.set_defaults(func=_cmd_week)

    p_td = sub.add_parser("today", help="Print ~150-token active topic brief (or --done to lock permanently)")
    p_td.add_argument("--done", action="store_true", help="Irreversibly mark today's topic DONE and save to History")
    p_td.set_defaults(func=_cmd_today)

    p_sct = sub.add_parser("scout", help="Fetch & rank fresh English Tier-1 topics into studio.db (context-safe)")
    p_sct.add_argument("--pillar", choices=studio_db.VALID_TOPIC_PILLARS, help="Filter top output by Origin Loop pillar")
    p_sct.add_argument("--top", type=int, default=5, help="Max topics to display (default 5, context-safe)")
    p_sct.add_argument("--no-suggest", action="store_true", help="Skip YouTube US autocomplete seeds")
    p_sct.set_defaults(func=_cmd_scout)

    p_id = sub.add_parser("ideas", help="View top ranked topics from studio.db offline (<=250 tokens)")
    p_id.add_argument("--pillar", choices=studio_db.VALID_TOPIC_PILLARS)
    p_id.add_argument("--status", choices=(*studio_db.VALID_TOPIC_STATUSES, "all"), default="new")
    p_id.add_argument("--top", type=int, default=5)
    p_id.set_defaults(func=_cmd_ideas)

    p_pk = sub.add_parser("pick", help="Lock one topic ID as your active next video & print compact brief")
    p_pk.add_argument("id", type=int)
    p_pk.set_defaults(func=_cmd_pick)

    sub.add_parser("brief", help="Print ~200-token stateless handoff brief for any fresh chat session").set_defaults(func=_cmd_brief)

    p_sk = sub.add_parser("skip", help="Permanently reject topic ID(s) so they never appear again")
    p_sk.add_argument("ids", type=int, nargs="+")
    p_sk.set_defaults(func=_cmd_skip)

    p_dn = sub.add_parser("done", help="Mark a topic ID as produced")
    p_dn.add_argument("id", type=int)
    p_dn.add_argument("--slug", help="Optional episode slug to link")
    p_dn.set_defaults(func=_cmd_done)

    sub.add_parser("list", help="List all episodes with drop-in and QC status").set_defaults(func=_cmd_list)

    p_pr = sub.add_parser("prompts", help="Show Flow/Nano prompts or build 1-click Copy HTML board")
    p_pr.add_argument("slug")
    p_pr.add_argument("--html", action="store_true", help="Generate 1-click Copy HTML board in /tmp")
    p_pr.add_argument("--open", action="store_true", help="Generate and open 1-click Copy HTML board")
    p_pr.set_defaults(func=_cmd_prompts)

    p_chk = sub.add_parser("check", help="Check dropped clips/stills + global SHA-256 Zero-Reuse Lock")
    p_chk.add_argument("slug")
    p_chk.set_defaults(func=_cmd_check)

    p_sc = sub.add_parser("script", help="Print, export, or re-import an episode script")
    p_sc.add_argument("slug")
    p_sc.add_argument("--export", dest="export_file", help="Export editable script .txt")
    p_sc.add_argument("--import", dest="import_file", help="Re-import edited script .txt into studio.db + script.json")
    p_sc.set_defaults(func=_cmd_script)

    p_seo = sub.add_parser("seo", help="Print copy-ready YouTube SEO packaging")
    p_seo.add_argument("slug")
    p_seo.set_defaults(func=_cmd_seo)

    p_qc = sub.add_parser("qc", help="Run expanded 12-gate 9+ Documentary Hard QC on an episode")
    p_qc.add_argument("slug")
    p_qc.add_argument("--video", help="Optional path to video MP4 (e.g. renders/final_v3.mp4)")
    p_qc.add_argument("--record", action="store_true", help="Record technical QC run into studio.db")
    p_qc.set_defaults(func=_cmd_qc)

    p_sr = sub.add_parser("search", help="Search episodes, verified facts, scripts, and prompts")
    p_sr.add_argument("query")
    p_sr.set_defaults(func=_cmd_search)

    p_sy = sub.add_parser("sync", help="Sync projects/<slug>/ workspace into studio.db")
    p_sy.add_argument("slug")
    p_sy.set_defaults(func=_cmd_sync)

    sub.add_parser("backup", help="Write timestamped SQL + JSON backup into backups/").set_defaults(func=_cmd_backup)

    p_pf = sub.add_parser("prefs", help="View or set studio defaults (key=value)")
    p_pf.add_argument("assign", nargs="*")
    p_pf.set_defaults(func=_cmd_prefs)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
