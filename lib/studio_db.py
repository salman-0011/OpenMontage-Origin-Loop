"""Origin Loop (@OriginLoop) Embedded SQLite Studio Database (`studio.db`).

Single-file, zero-server, WAL-enabled SQLite database storing all dynamic episode state:
  - episodes (metadata, format, status, full script JSON)
  - facts (2-source verified channel-wide fact bank)
  - scenes (module tags, Flow/Nano prompts, drop status, global SHA-256 asset lock)
  - seo (titles, description, tags, chapters, pinned comment, A/B thumbnails)
  - qc_runs (post-render QC history: drift, loudness, caption audit, final MP4)
  - studio_prefs (channel defaults: voice, flow_dropin, animate_stills, etc.)
"""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = REPO_ROOT / "studio.db"
DEFAULT_BACKUPS_DIR = REPO_ROOT / "backups"

DEFAULT_PREFS: dict[str, str] = {
    "channel": "Origin Loop (@OriginLoop)",
    "voice": "Charon",
    "tts_model": "gemini-3.8-flash-tts",
    "wpm_range": "145-160",
    "default_mode": "flow_dropin",
    "cinema_grade": "true",
    "animate_stills": "true",
    "skip_thumbnails": "true",
    "show_debug_badge": "false",
    "target_lufs": "-14..-15",
    "music_duck_db": "20-23",
    "duck_floor": "0.60",
    "sfx_max_seconds": "6.0",
    "min_typography_coverage_pct": "70",
    "max_consecutive_dry_scenes": "2",
    "chapter_pill_max_s": "3.8",
    "spec_stamp_max_s": "4.8",
    "max_av_drift_s": "0.08",
}

SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS episodes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    format TEXT NOT NULL CHECK(format IN ('short', 'long_form')),
    status TEXT NOT NULL DEFAULT 'planned',
    production_mode TEXT NOT NULL DEFAULT 'flow_dropin',
    angle_statement TEXT,
    duration_s REAL,
    api_cost_usd REAL NOT NULL DEFAULT 0.0,
    script_json TEXT,
    youtube_url TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS facts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    episode_id INTEGER NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
    claim TEXT NOT NULL,
    source_1 TEXT,
    source_2 TEXT,
    verified INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS scenes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    episode_id INTEGER NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
    scene_id TEXT NOT NULL,
    order_idx INTEGER NOT NULL,
    module TEXT NOT NULL,
    start_s REAL,
    end_s REAL,
    beat_purpose TEXT,
    description TEXT,
    prompt TEXT,
    camera_motion TEXT,
    drop_status TEXT NOT NULL DEFAULT 'n/a',
    asset_path TEXT,
    asset_sha256 TEXT,
    UNIQUE(episode_id, scene_id)
);

CREATE TABLE IF NOT EXISTS seo (
    episode_id INTEGER PRIMARY KEY REFERENCES episodes(id) ON DELETE CASCADE,
    titles_json TEXT,
    description TEXT,
    tags_json TEXT,
    chapters_json TEXT,
    pinned_comment TEXT,
    thumbnails_json TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qc_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    episode_id INTEGER NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
    passed INTEGER NOT NULL,
    av_drift_s REAL,
    video_duration_s REAL,
    audio_duration_s REAL,
    resolution TEXT,
    mean_db REAL,
    peak_db REAL,
    unique_assets INTEGER,
    caption_issues INTEGER,
    final_mp4_path TEXT,
    report_json TEXT,
    checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS studio_prefs (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS topic_ideas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fingerprint TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    pillar TEXT NOT NULL CHECK(pillar IN ('everyday_design', 'mega_machines', 'engineering_fails', 'hidden_origins')),
    source TEXT NOT NULL,
    source_channel TEXT,
    source_url TEXT,
    proof_metric TEXT,
    demand_score REAL NOT NULL DEFAULT 0.0,
    outlier_ratio REAL,
    views INTEGER,
    hook_seed TEXT,
    status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'picked', 'done', 'skipped')),
    linked_slug TEXT,
    discovered_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS weekly_slots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_num INTEGER NOT NULL,
    slot_day INTEGER NOT NULL CHECK(slot_day BETWEEN 1 AND 7),
    title TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    pillar TEXT NOT NULL CHECK(pillar IN ('everyday_design', 'mega_machines', 'engineering_fails', 'hidden_origins')),
    source TEXT NOT NULL,
    source_channel TEXT,
    source_url TEXT,
    proof_metric TEXT,
    demand_score REAL NOT NULL DEFAULT 0.0,
    hook_seed TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'done')),
    completed_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(batch_num, slot_day)
);

CREATE TABLE IF NOT EXISTS topic_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fingerprint TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    pillar TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK(outcome IN ('done', 'rejected', 'episode')),
    batch_num INTEGER,
    completed_date TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    source_url TEXT,
    proof_metric TEXT,
    notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_scenes_episode ON scenes(episode_id, order_idx);
CREATE INDEX IF NOT EXISTS idx_scenes_sha256 ON scenes(asset_sha256);
CREATE INDEX IF NOT EXISTS idx_facts_episode ON facts(episode_id);
CREATE INDEX IF NOT EXISTS idx_qc_episode ON qc_runs(episode_id, checked_at);
CREATE INDEX IF NOT EXISTS idx_topics_status_score ON topic_ideas(status, demand_score DESC);
CREATE INDEX IF NOT EXISTS idx_topics_pillar ON topic_ideas(pillar, status);
CREATE INDEX IF NOT EXISTS idx_weekly_batch ON weekly_slots(batch_num, slot_day);
CREATE INDEX IF NOT EXISTS idx_history_outcome ON topic_history(outcome, completed_at DESC);
"""


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


@contextmanager
def connect(db_path: Path | None = None) -> Iterator[sqlite3.Connection]:
    """Open a WAL + foreign-key enabled SQLite connection."""
    path = Path(db_path) if db_path else DEFAULT_DB_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Path | None = None) -> Path:
    """Create schema, run idempotent column migrations, and seed default studio preferences."""
    path = Path(db_path) if db_path else DEFAULT_DB_PATH
    with connect(path) as conn:
        conn.executescript(SCHEMA_SQL)
        # Idempotent migration for existing DBs created before angle_statement column
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(episodes)").fetchall()}
        if "angle_statement" not in cols:
            conn.execute("ALTER TABLE episodes ADD COLUMN angle_statement TEXT")
        wcols = {r["name"] for r in conn.execute("PRAGMA table_info(weekly_slots)").fetchall()}
        if "launched_conv_id" not in wcols:
            conn.execute("ALTER TABLE weekly_slots ADD COLUMN launched_conv_id TEXT")
        if "launched_at" not in wcols:
            conn.execute("ALTER TABLE weekly_slots ADD COLUMN launched_at TEXT")
        now = _now_iso()
        for k, v in DEFAULT_PREFS.items():
            conn.execute(
                "INSERT OR IGNORE INTO studio_prefs(key, value, updated_at) VALUES (?, ?, ?)",
                (k, v, now),
            )
    return path


def get_prefs(db_path: Path | None = None) -> dict[str, str]:
    init_db(db_path)
    with connect(db_path) as conn:
        rows = conn.execute("SELECT key, value FROM studio_prefs ORDER BY key").fetchall()
        return {r["key"]: r["value"] for r in rows}


def set_pref(key: str, value: str, db_path: Path | None = None) -> None:
    init_db(db_path)
    with connect(db_path) as conn:
        conn.execute(
            "INSERT INTO studio_prefs(key, value, updated_at) VALUES (?, ?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
            (key.strip(), str(value).strip(), _now_iso()),
        )


def find_global_sha256_conflict(
    sha256: str,
    *,
    exclude_slug: str | None = None,
    exclude_scene_id: str | None = None,
    db_path: Path | None = None,
    conn: sqlite3.Connection | None = None,
) -> dict[str, Any] | None:
    """Check if an asset SHA-256 already exists in any other scene or episode."""
    if not sha256:
        return None
    sql = """
        SELECT e.slug, s.scene_id, s.asset_path, s.asset_sha256
        FROM scenes s
        JOIN episodes e ON e.id = s.episode_id
        WHERE s.asset_sha256 = ?
    """
    if conn is not None:
        rows = conn.execute(sql, (sha256,)).fetchall()
    else:
        init_db(db_path)
        with connect(db_path) as c:
            rows = c.execute(sql, (sha256,)).fetchall()
    for r in rows:
        if exclude_slug and r["slug"] == exclude_slug and (
            exclude_scene_id is None or r["scene_id"] == exclude_scene_id
        ):
            continue
        return dict(r)
    return None


def upsert_episode(
    slug: str,
    title: str,
    fmt: str = "short",
    *,
    status: str = "planned",
    production_mode: str = "flow_dropin",
    angle_statement: str | None = None,
    duration_s: float | None = None,
    api_cost_usd: float = 0.0,
    script_data: dict[str, Any] | None = None,
    notes: str | None = None,
    db_path: Path | None = None,
) -> int:
    init_db(db_path)
    norm_fmt = "short" if fmt in ("short", "shorts", "9:16") else "long_form"
    now = _now_iso()
    script_str = json.dumps(script_data, ensure_ascii=False) if script_data is not None else None
    with connect(db_path) as conn:
        existing = conn.execute("SELECT id, created_at FROM episodes WHERE slug = ?", (slug,)).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE episodes
                SET title = ?, format = ?, status = ?, production_mode = ?,
                    angle_statement = COALESCE(?, angle_statement),
                    duration_s = COALESCE(?, duration_s),
                    api_cost_usd = ?,
                    script_json = COALESCE(?, script_json),
                    notes = COALESCE(?, notes),
                    updated_at = ?
                WHERE id = ?
                """,
                (title, norm_fmt, status, production_mode, angle_statement, duration_s, api_cost_usd, script_str, notes, now, existing["id"]),
            )
            return int(existing["id"])
        cur = conn.execute(
            """
            INSERT INTO episodes(
                slug, title, format, status, production_mode, angle_statement, duration_s,
                api_cost_usd, script_json, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (slug, title, norm_fmt, status, production_mode, angle_statement, duration_s, api_cost_usd, script_str, notes, now, now),
        )
        return int(cur.lastrowid)


def save_facts(slug: str, facts: list[dict[str, Any]], db_path: Path | None = None) -> int:
    init_db(db_path)
    with connect(db_path) as conn:
        ep = conn.execute("SELECT id FROM episodes WHERE slug = ?", (slug,)).fetchone()
        if not ep:
            raise KeyError(f"Episode not found: {slug}")
        ep_id = ep["id"]
        conn.execute("DELETE FROM facts WHERE episode_id = ?", (ep_id,))
        for f in facts:
            claim = str(f.get("claim") or f.get("fact") or f.get("statement") or "").strip()
            if not claim:
                continue
            s1 = (
                f.get("source_1")
                or f.get("source_url")
                or (f.get("sources")[0] if isinstance(f.get("sources"), list) and len(f["sources"]) > 0 else None)
            )
            s2 = (
                f.get("source_2")
                or f.get("source_name")
                or (f.get("sources")[1] if isinstance(f.get("sources"), list) and len(f["sources"]) > 1 else None)
            )
            if isinstance(s1, dict):
                s1 = s1.get("url") or s1.get("name") or json.dumps(s1)
            if isinstance(s2, dict):
                s2 = s2.get("url") or s2.get("name") or json.dumps(s2)
            conn.execute(
                "INSERT INTO facts(episode_id, claim, source_1, source_2, verified) VALUES (?, ?, ?, ?, ?)",
                (ep_id, claim, str(s1) if s1 else None, str(s2) if s2 else None, 1 if f.get("verified", True) else 0),
            )
        return len(facts)


def save_scenes(
    slug: str,
    scenes: list[dict[str, Any]],
    *,
    project_dir: Path | None = None,
    db_path: Path | None = None,
) -> int:
    init_db(db_path)
    with connect(db_path) as conn:
        ep = conn.execute("SELECT id FROM episodes WHERE slug = ?", (slug,)).fetchone()
        if not ep:
            raise KeyError(f"Episode not found: {slug}")
        ep_id = ep["id"]
        conn.execute("DELETE FROM scenes WHERE episode_id = ?", (ep_id,))

        for idx, sc in enumerate(scenes, start=1):
            sid = str(sc.get("id") or f"scene_{idx:02d}")
            mod = str(sc.get("visual_module") or sc.get("module") or "LIVE_WHITEBOARD").upper()
            prompt = (
                sc.get("veo_prompt")
                or sc.get("image_prompt")
                or sc.get("visual_prompt")
                or sc.get("prompt")
                or ""
            ).strip()
            cam = sc.get("camera_motion") or (
                json.dumps(sc["camera_orbit"]) if isinstance(sc.get("camera_orbit"), dict) else None
            )

            drop_status = "n/a"
            asset_path = None
            asset_sha = None
            if mod == "AI_CINEMATIC_CLIP":
                drop_status = "pending"
                if project_dir:
                    for ext in (".mp4", ".mov", ".webm"):
                        cand = project_dir / "assets" / "hero_clips" / f"{sid}{ext}"
                        if cand.exists():
                            drop_status = "dropped"
                            asset_path = str(cand.relative_to(project_dir))
                            asset_sha = _sha256(cand)
                            break
            elif mod == "NANO_STILL":
                drop_status = "pending"
                if project_dir:
                    for ext in (".png", ".jpg", ".jpeg", ".webp"):
                        cand = project_dir / "assets" / "images" / f"{sid}{ext}"
                        if cand.exists():
                            drop_status = "dropped"
                            asset_path = str(cand.relative_to(project_dir))
                            asset_sha = _sha256(cand)
                            break
            else:
                drop_status = "procedural"

            conn.execute(
                """
                INSERT INTO scenes(
                    episode_id, scene_id, order_idx, module, start_s, end_s,
                    beat_purpose, description, prompt, camera_motion,
                    drop_status, asset_path, asset_sha256
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ep_id,
                    sid,
                    idx,
                    mod,
                    float(sc["start_s"]) if "start_s" in sc else (float(sc["start_seconds"]) if "start_seconds" in sc else None),
                    float(sc["end_s"]) if "end_s" in sc else (float(sc["end_seconds"]) if "end_seconds" in sc else None),
                    sc.get("beat_purpose") or sc.get("shot_intent"),
                    sc.get("description"),
                    prompt or None,
                    cam,
                    drop_status,
                    asset_path,
                    asset_sha,
                ),
            )
        return len(scenes)


def save_seo(slug: str, seo_data: dict[str, Any], db_path: Path | None = None) -> None:
    init_db(db_path)
    with connect(db_path) as conn:
        ep = conn.execute("SELECT id FROM episodes WHERE slug = ?", (slug,)).fetchone()
        if not ep:
            raise KeyError(f"Episode not found: {slug}")
        titles = seo_data.get("titles") or seo_data.get("title_options") or []
        tags = seo_data.get("tags") or seo_data.get("tag_cluster") or []
        chapters = seo_data.get("chapters") or []
        thumbs = seo_data.get("thumbnails") or seo_data.get("ab_thumbnails") or []
        desc = seo_data.get("description") or seo_data.get("full_description") or ""
        if isinstance(desc, dict):
            parts = [str(v) for v in desc.values() if v]
            desc = "\n\n".join(parts)
        pinned = seo_data.get("pinned_comment") or ""
        conn.execute(
            """
            INSERT INTO seo(episode_id, titles_json, description, tags_json, chapters_json, pinned_comment, thumbnails_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(episode_id) DO UPDATE SET
                titles_json=excluded.titles_json,
                description=excluded.description,
                tags_json=excluded.tags_json,
                chapters_json=excluded.chapters_json,
                pinned_comment=excluded.pinned_comment,
                thumbnails_json=excluded.thumbnails_json,
                updated_at=excluded.updated_at
            """,
            (
                ep["id"],
                json.dumps(titles, ensure_ascii=False),
                str(desc),
                json.dumps(tags, ensure_ascii=False),
                json.dumps(chapters, ensure_ascii=False),
                str(pinned),
                json.dumps(thumbs, ensure_ascii=False),
                _now_iso(),
            ),
        )


def record_qc_run(
    slug: str,
    qc: dict[str, Any],
    final_mp4_path: str | None = None,
    *,
    db_path: Path | None = None,
) -> int:
    init_db(db_path)
    with connect(db_path) as conn:
        ep = conn.execute("SELECT id FROM episodes WHERE slug = ?", (slug,)).fetchone()
        if not ep:
            raise KeyError(f"Episode not found: {slug}")
        cap_audit = qc.get("caption_audit") or {}
        cap_issues = len(cap_audit.get("issues", [])) if isinstance(cap_audit, dict) else 0
        passed = 1 if qc.get("passed") else 0
        cur = conn.execute(
            """
            INSERT INTO qc_runs(
                episode_id, passed, av_drift_s, video_duration_s, audio_duration_s,
                resolution, mean_db, peak_db, unique_assets, caption_issues,
                final_mp4_path, report_json, checked_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                ep["id"],
                passed,
                qc.get("av_drift_s"),
                qc.get("video_duration_s"),
                qc.get("audio_duration_s"),
                qc.get("resolution"),
                qc.get("mean_volume_db"),
                qc.get("max_volume_db"),
                qc.get("unique_assets_verified"),
                cap_issues,
                final_mp4_path,
                json.dumps(qc, ensure_ascii=False),
                _now_iso(),
            ),
        )
        if passed:
            conn.execute(
                "UPDATE episodes SET status = 'qc_pass', duration_s = COALESCE(?, duration_s), updated_at = ? WHERE id = ?",
                (qc.get("video_duration_s"), _now_iso(), ep["id"]),
            )
        return int(cur.lastrowid)


def sync_episode_from_project(project_dir: Path, db_path: Path | None = None) -> dict[str, Any]:
    """Import/sync an existing OpenMontage projects/<slug>/ workspace into studio.db."""
    pdir = Path(project_dir).resolve()
    slug = pdir.name
    marker = json.loads((pdir / "project.json").read_text()) if (pdir / "project.json").exists() else {}
    script = json.loads((pdir / "artifacts/script.json").read_text()) if (pdir / "artifacts/script.json").exists() else None
    scene_plan = json.loads((pdir / "artifacts/scene_plan.json").read_text()) if (pdir / "artifacts/scene_plan.json").exists() else None
    research = json.loads((pdir / "artifacts/research_brief.json").read_text()) if (pdir / "artifacts/research_brief.json").exists() else None
    seo_data = json.loads((pdir / "artifacts/seo_packaging.json").read_text()) if (pdir / "artifacts/seo_packaging.json").exists() else None
    qc_data = json.loads((pdir / "renders/qc_report.json").read_text()) if (pdir / "renders/qc_report.json").exists() else None
    edit_data = json.loads((pdir / "artifacts/edit_decisions.json").read_text()) if (pdir / "artifacts/edit_decisions.json").exists() else None

    title = marker.get("title") or (script.get("title") if script else slug)
    fmt = (
        (script or {}).get("metadata", {}).get("format")
        or (scene_plan or {}).get("metadata", {}).get("format")
        or "short"
    )
    dur = (
        (qc_data or {}).get("video_duration_s")
        or (edit_data or {}).get("metadata", {}).get("duration_seconds")
        or (script or {}).get("total_duration_seconds")
    )
    status = "qc_pass" if (qc_data and qc_data.get("passed")) else ("planned")

    angle_stmt = (
        (script or {}).get("metadata", {}).get("angle_statement")
        or ((research or {}).get("angles_discovered") or [{}])[0].get("name")
        or None
    )

    ep_id = upsert_episode(
        slug=slug,
        title=title,
        fmt=fmt,
        status=status,
        angle_statement=angle_stmt,
        duration_s=dur,
        api_cost_usd=0.0,
        script_data=script,
        db_path=db_path,
    )

    facts_count = 0
    if research:
        raw_facts = (
            research.get("data_points")
            or research.get("verified_claims")
            or research.get("key_facts")
            or research.get("facts")
            or []
        )
        if raw_facts:
            facts_count = save_facts(slug, raw_facts, db_path=db_path)

    scenes_count = 0
    if scene_plan:
        ol_scenes = (scene_plan.get("metadata") or {}).get("origin_loop_scenes") or scene_plan.get("scenes", [])
        # Apply actual final edit timings if edit_decisions.json exists
        cut_map = {c["id"]: c for c in (edit_data or {}).get("cuts", [])}
        merged_scenes = []
        for sc in ol_scenes:
            item = dict(sc)
            c = cut_map.get(item.get("id"))
            if c:
                item["start_s"] = c["in_seconds"]
                item["end_s"] = c["out_seconds"]
            merged_scenes.append(item)
        scenes_count = save_scenes(slug, merged_scenes, project_dir=pdir, db_path=db_path)

    if seo_data:
        save_seo(slug, seo_data, db_path=db_path)

    qc_id = None
    if qc_data:
        final_mp4 = pdir / "renders/final.mp4"
        rel_mp4 = str(final_mp4.relative_to(REPO_ROOT)) if final_mp4.exists() and str(final_mp4).startswith(str(REPO_ROOT)) else str(final_mp4)
        qc_id = record_qc_run(slug, qc_data, final_mp4_path=rel_mp4, db_path=db_path)

    return {
        "episode_id": ep_id,
        "slug": slug,
        "title": title,
        "format": fmt,
        "status": status,
        "facts_synced": facts_count,
        "scenes_synced": scenes_count,
        "seo_synced": bool(seo_data),
        "qc_run_id": qc_id,
    }


def list_episodes(db_path: Path | None = None) -> list[dict[str, Any]]:
    init_db(db_path)
    with connect(db_path) as conn:
        rows = conn.execute(
            """
            SELECT e.*,
                (SELECT COUNT(*) FROM scenes s WHERE s.episode_id = e.id AND s.module = 'AI_CINEMATIC_CLIP') AS clips_total,
                (SELECT COUNT(*) FROM scenes s WHERE s.episode_id = e.id AND s.module = 'AI_CINEMATIC_CLIP' AND s.drop_status = 'dropped') AS clips_dropped,
                (SELECT COUNT(*) FROM scenes s WHERE s.episode_id = e.id AND s.module = 'NANO_STILL') AS stills_total,
                (SELECT COUNT(*) FROM scenes s WHERE s.episode_id = e.id AND s.module = 'NANO_STILL' AND s.drop_status = 'dropped') AS stills_dropped,
                (SELECT passed FROM qc_runs q WHERE q.episode_id = e.id ORDER BY q.id DESC LIMIT 1) AS latest_qc_passed,
                (SELECT av_drift_s FROM qc_runs q WHERE q.episode_id = e.id ORDER BY q.id DESC LIMIT 1) AS latest_av_drift
            FROM episodes e
            ORDER BY e.id ASC
            """
        ).fetchall()
        return [dict(r) for r in rows]


def get_episode_detail(slug: str, db_path: Path | None = None) -> dict[str, Any]:
    init_db(db_path)
    with connect(db_path) as conn:
        ep = conn.execute("SELECT * FROM episodes WHERE slug = ?", (slug,)).fetchone()
        if not ep:
            raise KeyError(f"Episode '{slug}' not found in studio.db")
        ep_dict = dict(ep)
        ep_id = ep["id"]
        scenes = [dict(r) for r in conn.execute("SELECT * FROM scenes WHERE episode_id = ? ORDER BY order_idx", (ep_id,)).fetchall()]
        facts = [dict(r) for r in conn.execute("SELECT * FROM facts WHERE episode_id = ? ORDER BY id", (ep_id,)).fetchall()]
        seo_row = conn.execute("SELECT * FROM seo WHERE episode_id = ?", (ep_id,)).fetchone()
        qc_rows = [dict(r) for r in conn.execute("SELECT * FROM qc_runs WHERE episode_id = ? ORDER BY id DESC", (ep_id,)).fetchall()]
        return {
            "episode": ep_dict,
            "scenes": scenes,
            "facts": facts,
            "seo": dict(seo_row) if seo_row else None,
            "qc_runs": qc_rows,
        }


def check_episode_drops(slug: str, projects_dir: Path | None = None, db_path: Path | None = None) -> dict[str, Any]:
    """Scan assets/hero_clips & assets/images on disk, check HD & cross-episode SHA-256 duplicates, update studio.db."""
    from PIL import Image

    pdir = (projects_dir or (REPO_ROOT / "projects")) / slug
    detail = get_episode_detail(slug, db_path=db_path)
    fmt = detail["episode"]["format"]
    min_w = 720 if fmt == "short" else 1024

    results: list[dict[str, Any]] = []
    conflicts: list[str] = []
    seen_local: dict[str, str] = {}

    with connect(db_path) as conn:
        for sc in detail["scenes"]:
            mod = sc["module"]
            if mod not in ("AI_CINEMATIC_CLIP", "NANO_STILL"):
                continue
            sid = sc["scene_id"]
            if mod == "AI_CINEMATIC_CLIP":
                folder = pdir / "assets" / "hero_clips"
                exts = (".mp4", ".mov", ".webm")
                expected = f"assets/hero_clips/{sid}.mp4"
            else:
                folder = pdir / "assets" / "images"
                exts = (".png", ".jpg", ".jpeg", ".webp")
                expected = f"assets/images/{sid}.png"

            found = next((folder / f"{sid}{ext}" for ext in exts if (folder / f"{sid}{ext}").exists()), None)
            if not found:
                conn.execute(
                    "UPDATE scenes SET drop_status='pending', asset_path=NULL, asset_sha256=NULL WHERE id=?",
                    (sc["id"],),
                )
                results.append({"scene_id": sid, "module": mod, "status": "pending", "expected": expected})
                continue

            digest = _sha256(found)
            res_note = None
            if mod == "NANO_STILL":
                with Image.open(found) as im:
                    iw, ih = im.size
                    res_note = f"{iw}x{ih}"
                    if iw < min_w:
                        conflicts.append(f"{sid}: image width {iw}px < {min_w}px minimum")

            if digest in seen_local:
                conflicts.append(f"{sid} duplicates {seen_local[digest]} inside this episode ({digest[:12]})")
            else:
                seen_local[digest] = sid

            other = find_global_sha256_conflict(
                digest, exclude_slug=slug, exclude_scene_id=sid, conn=conn
            )
            if other:
                conflicts.append(
                    f"{sid} duplicates {other['slug']}/{other['scene_id']} across episodes ({digest[:12]})"
                )

            rel = str(found.relative_to(pdir))
            conn.execute(
                "UPDATE scenes SET drop_status='dropped', asset_path=?, asset_sha256=? WHERE id=?",
                (rel, digest, sc["id"]),
            )
            results.append({
                "scene_id": sid,
                "module": mod,
                "status": "dropped",
                "path": rel,
                "sha256": digest[:12],
                "resolution": res_note,
            })

    dropped = sum(1 for r in results if r["status"] == "dropped")
    return {
        "slug": slug,
        "format": fmt,
        "total_required": len(results),
        "dropped": dropped,
        "pending": len(results) - dropped,
        "items": results,
        "conflicts": conflicts,
        "ready": (dropped == len(results)) and len(conflicts) == 0,
    }


def export_script_editable(slug: str, db_path: Path | None = None) -> str:
    """Format an episode's script as clean, human-editable section-delimited text."""
    detail = get_episode_detail(slug, db_path=db_path)
    raw = detail["episode"].get("script_json")
    if not raw:
        raise ValueError(f"Episode '{slug}' has no script stored yet.")
    script = json.loads(raw)
    lines = [
        f"# ORIGIN LOOP SCRIPT: {script.get('title', detail['episode']['title'])}",
        f"# SLUG: {slug} | FORMAT: {detail['episode']['format']}",
        "# Edit spoken prose under each [SECTION ...] header, then run:",
        f"#   .venv/bin/python studio.py script {slug} --import <this_file>",
        "",
    ]
    for sec in script.get("sections", []):
        sid = sec.get("id", "sec")
        label = sec.get("label", "")
        t0 = sec.get("start_seconds", 0.0)
        t1 = sec.get("end_seconds", 0.0)
        lines.append(f"[SECTION {sid} | {label} | {t0}s-{t1}s]")
        lines.append(sec.get("text", "").strip())
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def import_script_editable(
    slug: str,
    editable_text: str,
    *,
    projects_dir: Path | None = None,
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Parse edited section-delimited text and sync it back to studio.db AND artifacts/script.json."""
    detail = get_episode_detail(slug, db_path=db_path)
    raw = detail["episode"].get("script_json")
    if not raw:
        raise ValueError(f"Episode '{slug}' has no base script JSON to update.")
    script = json.loads(raw)

    header_re = re.compile(r"^\[SECTION\s+([^\|\]]+?)(?:\s*\|\s*([^\|\]]*))?(?:\s*\|[^\]]*)?\]\s*$")
    parsed: dict[str, str] = {}
    cur_id: str | None = None
    buf: list[str] = []

    for line in editable_text.splitlines():
        if line.strip().startswith("#"):
            continue
        m = header_re.match(line.strip())
        if m:
            if cur_id is not None:
                parsed[cur_id] = " ".join(x.strip() for x in buf if x.strip())
            cur_id = m.group(1).strip()
            buf = []
        elif cur_id is not None:
            buf.append(line)
    if cur_id is not None:
        parsed[cur_id] = " ".join(x.strip() for x in buf if x.strip())

    if not parsed:
        raise ValueError("No [SECTION ...] headers found in imported script file.")

    updated_sections = 0
    total_words = 0
    for sec in script.get("sections", []):
        sid = sec.get("id")
        if sid in parsed and parsed[sid]:
            sec["text"] = parsed[sid]
            updated_sections += 1
        total_words += len(sec.get("text", "").split())

    script.setdefault("metadata", {})["word_count"] = total_words

    with connect(db_path) as conn:
        conn.execute(
            "UPDATE episodes SET script_json = ?, updated_at = ? WHERE slug = ?",
            (json.dumps(script, ensure_ascii=False), _now_iso(), slug),
        )

    art_path = (projects_dir or (REPO_ROOT / "projects")) / slug / "artifacts" / "script.json"
    if art_path.parent.exists():
        art_path.write_text(json.dumps(script, indent=2, ensure_ascii=False), encoding="utf-8")

    return {
        "slug": slug,
        "updated_sections": updated_sections,
        "total_words": total_words,
        "artifact_synced": str(art_path) if art_path.exists() else None,
    }


def search_studio(query: str, db_path: Path | None = None) -> dict[str, list[dict[str, Any]]]:
    """Full-text substring search across episodes, scripts, facts, scenes, prompts, and SEO."""
    init_db(db_path)
    like = f"%{query.strip()}%"
    with connect(db_path) as conn:
        eps = [
            dict(r)
            for r in conn.execute(
                "SELECT id, slug, title, format, status FROM episodes WHERE slug LIKE ? OR title LIKE ? OR script_json LIKE ?",
                (like, like, like),
            ).fetchall()
        ]
        facts = [
            dict(r)
            for r in conn.execute(
                """
                SELECT e.slug, f.claim, f.source_1, f.source_2
                FROM facts f JOIN episodes e ON e.id = f.episode_id
                WHERE f.claim LIKE ? OR f.source_1 LIKE ? OR f.source_2 LIKE ?
                """,
                (like, like, like),
            ).fetchall()
        ]
        scenes = [
            dict(r)
            for r in conn.execute(
                """
                SELECT e.slug, s.scene_id, s.module, s.beat_purpose, s.prompt
                FROM scenes s JOIN episodes e ON e.id = s.episode_id
                WHERE s.description LIKE ? OR s.beat_purpose LIKE ? OR s.prompt LIKE ?
                """,
                (like, like, like),
            ).fetchall()
        ]
        return {"episodes": eps, "facts": facts, "scenes": scenes}


def backup_db(backups_dir: Path | None = None, db_path: Path | None = None) -> dict[str, str]:
    """Dump a timestamped SQL backup and portable JSON snapshot into backups/."""
    init_db(db_path)
    bdir = Path(backups_dir) if backups_dir else DEFAULT_BACKUPS_DIR
    bdir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    sql_path = bdir / f"studio_{stamp}.sql"
    json_path = bdir / f"studio_{stamp}.json"

    with connect(db_path) as conn:
        sql_path.write_text("\n".join(conn.iterdump()) + "\n", encoding="utf-8")
        snapshot: dict[str, Any] = {
            "exported_at": _now_iso(),
            "prefs": {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM studio_prefs").fetchall()},
            "episodes": [],
        }
        for ep in conn.execute("SELECT * FROM episodes ORDER BY id").fetchall():
            ep_d = dict(ep)
            ep_id = ep["id"]
            ep_d["facts"] = [dict(r) for r in conn.execute("SELECT * FROM facts WHERE episode_id=?", (ep_id,)).fetchall()]
            ep_d["scenes"] = [dict(r) for r in conn.execute("SELECT * FROM scenes WHERE episode_id=? ORDER BY order_idx", (ep_id,)).fetchall()]
            seo_r = conn.execute("SELECT * FROM seo WHERE episode_id=?", (ep_id,)).fetchone()
            ep_d["seo"] = dict(seo_r) if seo_r else None
            ep_d["qc_runs"] = [dict(r) for r in conn.execute("SELECT * FROM qc_runs WHERE episode_id=? ORDER BY id", (ep_id,)).fetchall()]
            snapshot["episodes"].append(ep_d)
        snapshot["topic_ideas"] = [
            dict(r) for r in conn.execute("SELECT * FROM topic_ideas ORDER BY demand_score DESC, id DESC").fetchall()
        ]
        snapshot["weekly_slots"] = [
            dict(r) for r in conn.execute("SELECT * FROM weekly_slots ORDER BY batch_num DESC, slot_day ASC").fetchall()
        ]
        snapshot["topic_history"] = [
            dict(r) for r in conn.execute("SELECT * FROM topic_history ORDER BY completed_at DESC, id DESC").fetchall()
        ]
        json_path.write_text(json.dumps(snapshot, indent=2, ensure_ascii=False), encoding="utf-8")

    return {"sql_backup": str(sql_path), "json_backup": str(json_path)}


# ---------------------------------------------------------------------------
# Topic Scout Backlog & Zero-Context-Loss Brief Helpers (Pillar 1)
# ---------------------------------------------------------------------------

VALID_TOPIC_PILLARS = ("everyday_design", "mega_machines", "engineering_fails", "hidden_origins")
VALID_TOPIC_STATUSES = ("new", "picked", "done", "skipped")


def topic_fingerprint(title: str) -> str:
    """Stable normalized fingerprint for cross-source deduplication."""
    cleaned = re.sub(r"[^a-z0-9\s]", " ", (title or "").lower())
    stop = {
        "the", "a", "an", "of", "to", "in", "on", "for", "and", "or", "is", "are",
        "was", "were", "how", "why", "what", "this", "that", "with", "from", "you",
        "your", "actually", "really", "ever", "shorts", "short",
    }
    tokens = sorted({tok for tok in cleaned.split() if len(tok) > 2 and tok not in stop})
    basis = " ".join(tokens[:10]) if tokens else cleaned.strip()
    return hashlib.sha1(basis.encode("utf-8")).hexdigest()[:16]


def get_covered_topic_corpus(db_path: Path | None = None) -> list[dict[str, str]]:
    """Return compact list of already-produced/planned episodes + done/skipped topics for dedup."""
    init_db(db_path)
    with connect(db_path) as conn:
        eps = [
            {"slug": r["slug"], "title": r["title"], "status": r["status"]}
            for r in conn.execute("SELECT slug, title, status FROM episodes ORDER BY id DESC").fetchall()
        ]
    return eps


def upsert_topic_ideas(
    ideas: list[dict[str, Any]],
    *,
    db_path: Path | None = None,
) -> dict[str, int]:
    """Insert or refresh scouted topic ideas without overwriting picked/done/skipped statuses."""
    init_db(db_path)
    now = _now_iso()
    inserted = 0
    updated = 0
    ignored = 0

    with connect(db_path) as conn:
        for item in ideas:
            title = (item.get("title") or "").strip()
            if not title:
                continue
            fp = item.get("fingerprint") or topic_fingerprint(title)
            pillar = item.get("pillar") or "everyday_design"
            if pillar not in VALID_TOPIC_PILLARS:
                pillar = "everyday_design"

            existing = conn.execute(
                "SELECT id, status, demand_score FROM topic_ideas WHERE fingerprint = ?",
                (fp,),
            ).fetchone()

            if existing:
                if existing["status"] in ("skipped", "done", "picked"):
                    ignored += 1
                    continue
                # Keep the stronger signal/score if rescanned
                new_score = max(float(existing["demand_score"] or 0.0), float(item.get("demand_score") or 0.0))
                conn.execute(
                    """
                    UPDATE topic_ideas
                    SET demand_score = ?,
                        pillar = ?,
                        proof_metric = COALESCE(?, proof_metric),
                        outlier_ratio = COALESCE(?, outlier_ratio),
                        views = COALESCE(?, views),
                        source_url = COALESCE(?, source_url),
                        hook_seed = COALESCE(?, hook_seed),
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        round(new_score, 2),
                        pillar,
                        item.get("proof_metric"),
                        item.get("outlier_ratio"),
                        item.get("views"),
                        item.get("source_url"),
                        item.get("hook_seed"),
                        now,
                        existing["id"],
                    ),
                )
                updated += 1
            else:
                conn.execute(
                    """
                    INSERT INTO topic_ideas(
                        fingerprint, title, pillar, source, source_channel, source_url,
                        proof_metric, demand_score, outlier_ratio, views, hook_seed,
                        status, linked_slug, discovered_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', NULL, ?, ?)
                    """,
                    (
                        fp,
                        title[:140],
                        pillar,
                        str(item.get("source") or "yt_outlier"),
                        item.get("source_channel"),
                        item.get("source_url"),
                        item.get("proof_metric"),
                        round(float(item.get("demand_score") or 0.0), 2),
                        item.get("outlier_ratio"),
                        item.get("views"),
                        (item.get("hook_seed") or "")[:160] or None,
                        now,
                        now,
                    ),
                )
                inserted += 1

    return {"inserted": inserted, "updated": updated, "ignored": ignored}


def prune_topic_ideas(
    *,
    max_new: int = 120,
    max_age_days: int = 45,
    db_path: Path | None = None,
) -> int:
    """Keep backlog lean: auto-delete stale or low-ranked 'new' ideas; never touch picked/done/skipped."""
    init_db(db_path)
    deleted = 0
    with connect(db_path) as conn:
        # 1. Remove stale untouched 'new' rows older than max_age_days
        cur1 = conn.execute(
            """
            DELETE FROM topic_ideas
            WHERE status = 'new'
              AND julianday('now') - julianday(updated_at) > ?
            """,
            (float(max_age_days),),
        )
        deleted += cur1.rowcount or 0

        # 2. Enforce hard cap on 'new' backlog size (keep highest-scoring max_new)
        cur2 = conn.execute(
            """
            DELETE FROM topic_ideas
            WHERE status = 'new'
              AND id NOT IN (
                  SELECT id FROM topic_ideas
                  WHERE status = 'new'
                  ORDER BY demand_score DESC, updated_at DESC
                  LIMIT ?
              )
            """,
            (int(max_new),),
        )
        deleted += cur2.rowcount or 0
    return deleted


def list_topic_ideas(
    *,
    status: str = "new",
    pillar: str | None = None,
    limit: int = 5,
    db_path: Path | None = None,
) -> list[dict[str, Any]]:
    """Return a strictly bounded, ranked list of topic ideas (context-window safe)."""
    init_db(db_path)
    clauses = []
    params: list[Any] = []
    if status and status != "all":
        clauses.append("status = ?")
        params.append(status)
    if pillar:
        clauses.append("pillar = ?")
        params.append(pillar)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT id, title, pillar, source, source_channel, source_url,
               proof_metric, demand_score, outlier_ratio, views, hook_seed,
               status, linked_slug, updated_at
        FROM topic_ideas
        {where}
        ORDER BY demand_score DESC, id DESC
        LIMIT ?
    """
    params.append(max(1, min(int(limit), 25)))
    with connect(db_path) as conn:
        return [dict(r) for r in conn.execute(sql, params).fetchall()]


def count_topic_ideas(db_path: Path | None = None) -> dict[str, int]:
    init_db(db_path)
    counts = {s: 0 for s in VALID_TOPIC_STATUSES}
    with connect(db_path) as conn:
        for r in conn.execute("SELECT status, COUNT(*) AS n FROM topic_ideas GROUP BY status").fetchall():
            counts[r["status"]] = int(r["n"])
    return counts


def set_topic_status(
    idea_id: int,
    status: str,
    *,
    linked_slug: str | None = None,
    exclusive_pick: bool = True,
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Transition a topic idea's status (new -> picked -> done | skipped)."""
    if status not in VALID_TOPIC_STATUSES:
        raise ValueError(f"Invalid topic status: {status}")
    init_db(db_path)
    now = _now_iso()
    with connect(db_path) as conn:
        row = conn.execute("SELECT * FROM topic_ideas WHERE id = ?", (int(idea_id),)).fetchone()
        if not row:
            raise KeyError(f"Topic idea #{idea_id} not found in studio.db.")
        if status == "picked" and exclusive_pick:
            # Keep only 1 active picked topic at a time so focus stays razor-sharp
            conn.execute(
                "UPDATE topic_ideas SET status = 'new', updated_at = ? WHERE status = 'picked' AND id != ?",
                (now, int(idea_id)),
            )
        conn.execute(
            "UPDATE topic_ideas SET status = ?, linked_slug = COALESCE(?, linked_slug), updated_at = ? WHERE id = ?",
            (status, linked_slug, now, int(idea_id)),
        )
        updated = conn.execute("SELECT * FROM topic_ideas WHERE id = ?", (int(idea_id),)).fetchone()
        return dict(updated)


def get_active_topic_brief(db_path: Path | None = None) -> dict[str, Any]:
    """Return a compact, stateless session handoff brief (<220 tokens when rendered)."""
    init_db(db_path)
    with connect(db_path) as conn:
        picked = conn.execute(
            "SELECT * FROM topic_ideas WHERE status = 'picked' ORDER BY updated_at DESC LIMIT 1"
        ).fetchone()
        covered = [
            r["slug"]
            for r in conn.execute("SELECT slug FROM episodes ORDER BY id DESC LIMIT 20").fetchall()
        ]
        counts = {s: 0 for s in VALID_TOPIC_STATUSES}
        for r in conn.execute("SELECT status, COUNT(*) AS n FROM topic_ideas GROUP BY status").fetchall():
            counts[r["status"]] = int(r["n"])
        top_backup = [
            dict(r)
            for r in conn.execute(
                "SELECT id, title, pillar, demand_score, proof_metric FROM topic_ideas "
                "WHERE status = 'new' ORDER BY demand_score DESC LIMIT 3"
            ).fetchall()
        ]
    return {
        "active": dict(picked) if picked else None,
        "covered_slugs": covered,
        "counts": counts,
        "top_backup": top_backup,
    }


# ---------------------------------------------------------------------------
# Strict Weekly 7-Day Locked Planner & Permanent Irreversible History
# ---------------------------------------------------------------------------

def _title_tokens(text: str) -> set[str]:
    stop = {
        "the", "a", "an", "of", "to", "in", "on", "for", "and", "or", "is", "are",
        "was", "were", "how", "why", "what", "this", "that", "with", "from", "you",
        "your", "actually", "really", "ever", "does", "did", "have", "has", "can",
        "short", "shorts", "video", "about", "into", "their", "they", "them", "its",
        "our", "one", "new", "most", "best", "make", "made", "built", "build",
    }
    words = re.findall(r"[a-z0-9]+", (text or "").lower())
    return {w for w in words if len(w) > 2 and w not in stop}


def _today_date_str() -> str:
    return datetime.now().strftime("%Y-%m-%d")


def sync_episodes_into_history(db_path: Path | None = None) -> int:
    """Record ONLY truly completed episodes (qc_pass/published/done) in `topic_history`."""
    init_db(db_path)
    added = 0
    with connect(db_path) as conn:
        # Remove any prematurely recorded history row for episodes still in planned/draft status
        conn.execute(
            """
            DELETE FROM topic_history
            WHERE outcome = 'episode'
              AND notes LIKE 'episode:%'
              AND substr(notes, 9) IN (
                  SELECT slug FROM episodes WHERE status NOT IN ('qc_pass', 'published', 'delivered', 'done')
              )
            """
        )
        eps = conn.execute(
            "SELECT slug, title, created_at, updated_at FROM episodes "
            "WHERE status IN ('qc_pass', 'published', 'delivered', 'done')"
        ).fetchall()
        for ep in eps:
            fp = topic_fingerprint(f"{ep['title']} {ep['slug']}")
            ts = ep["updated_at"] or ep["created_at"] or _now_iso()
            dt = ts[:10]
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO topic_history(
                    fingerprint, title, pillar, outcome, batch_num,
                    completed_date, completed_at, source_url, proof_metric, notes
                ) VALUES (?, ?, 'mega_machines', 'episode', NULL, ?, ?, NULL, 'Existing Episode', ?)
                """,
                (fp, ep["title"], dt, ts, f"episode:{ep['slug']}"),
            )
            added += cur.rowcount or 0
    return added


def get_all_used_topics(
    *,
    exclude_slot_id: int | None = None,
    db_path: Path | None = None,
) -> list[dict[str, Any]]:
    """Return every topic ever completed, rejected, produced as an episode, or currently active."""
    sync_episodes_into_history(db_path=db_path)
    items: list[dict[str, Any]] = []
    with connect(db_path) as conn:
        for r in conn.execute(
            "SELECT title, fingerprint, outcome, completed_date, notes FROM topic_history"
        ).fetchall():
            items.append({
                "title": r["title"],
                "fingerprint": r["fingerprint"],
                "reason": r["outcome"],
                "date": r["completed_date"],
                "extra": r["notes"] or "",
            })
        for ep in conn.execute("SELECT slug, title, created_at FROM episodes").fetchall():
            items.append({
                "title": f"{ep['title']} ({ep['slug']})",
                "fingerprint": topic_fingerprint(ep["title"]),
                "reason": "episode",
                "date": (ep["created_at"] or "")[:10],
                "extra": ep["slug"],
            })
        # Also protect against duplicating another slot in the latest active batch
        latest = conn.execute("SELECT MAX(batch_num) AS b FROM weekly_slots").fetchone()
        if latest and latest["b"] is not None:
            for s in conn.execute(
                "SELECT id, slot_day, title, fingerprint, status, created_at FROM weekly_slots WHERE batch_num = ?",
                (latest["b"],),
            ).fetchall():
                if exclude_slot_id is not None and s["id"] == exclude_slot_id:
                    continue
                items.append({
                    "title": s["title"],
                    "fingerprint": s["fingerprint"],
                    "reason": f"Day {s['slot_day']} (current week)",
                    "date": (s["created_at"] or "")[:10],
                    "extra": "",
                })
    return items


def check_topic_duplicate(
    title: str,
    *,
    exclude_slot_id: int | None = None,
    db_path: Path | None = None,
) -> dict[str, Any] | None:
    """Return the first matching historical/episode/active duplicate if found, else None."""
    fp = topic_fingerprint(title)
    t_toks = _title_tokens(title)
    if not t_toks:
        return None
    for item in get_all_used_topics(exclude_slot_id=exclude_slot_id, db_path=db_path):
        if item["fingerprint"] == fp:
            return item
        e_toks = _title_tokens(f"{item['title']} {item.get('extra', '')}")
        if not e_toks:
            continue
        overlap = len(t_toks & e_toks)
        ratio = overlap / max(1, min(len(t_toks), len(e_toks)))
        if (overlap >= 2 and ratio >= 0.45) or (overlap >= 3) or (len(t_toks) <= 2 and overlap >= 1 and ratio >= 0.5):
            return item
    return None


def get_weekly_state(db_path: Path | None = None) -> dict[str, Any]:
    """Return the current locked 7-day batch, strict unlock status, up-next slot, and history."""
    sync_episodes_into_history(db_path=db_path)
    with connect(db_path) as conn:
        latest_row = conn.execute("SELECT MAX(batch_num) AS b FROM weekly_slots").fetchone()
        batch_num = int(latest_row["b"]) if (latest_row and latest_row["b"] is not None) else 0
        slots: list[dict[str, Any]] = []
        if batch_num > 0:
            slots = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM weekly_slots WHERE batch_num = ? ORDER BY slot_day ASC",
                    (batch_num,),
                ).fetchall()
            ]
        done_count = sum(1 for s in slots if s["status"] == "done")
        pending_count = sum(1 for s in slots if s["status"] == "pending")
        can_generate_next = (len(slots) == 0) or (pending_count == 0 and done_count >= 7)

        pref_row = conn.execute(
            "SELECT value FROM studio_prefs WHERE key = 'active_weekly_slot_id'"
        ).fetchone()
        pref_slot_id = int(pref_row["value"]) if (pref_row and str(pref_row["value"]).isdigit()) else None
        up_next = next((s for s in slots if s["id"] == pref_slot_id and s["status"] == "pending"), None)
        if up_next is None:
            up_next = next((s for s in slots if s["status"] == "pending"), None)

        history_done = [
            dict(r)
            for r in conn.execute(
                """
                SELECT id, title, pillar, outcome, batch_num, completed_date, completed_at,
                       source_url, proof_metric, notes
                FROM topic_history
                WHERE outcome IN ('done', 'episode')
                ORDER BY completed_at DESC, id DESC
                LIMIT 200
                """
            ).fetchall()
        ]
        rejected_count = int(
            conn.execute("SELECT COUNT(*) AS n FROM topic_history WHERE outcome = 'rejected'").fetchone()["n"]
        )

    return {
        "batch_num": batch_num,
        "slots": slots,
        "done_count": done_count,
        "total_slots": len(slots),
        "pending_count": pending_count,
        "can_generate_next": can_generate_next,
        "up_next": up_next,
        "history": history_done,
        "history_done_count": len(history_done),
        "rejected_count": rejected_count,
    }


def save_new_weekly_batch(
    chosen_seven: list[dict[str, Any]],
    *,
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Atomically lock a new 7-topic batch ONLY if no pending slots remain in the current batch."""
    if len(chosen_seven) != 7:
        raise ValueError(f"Weekly batch requires exactly 7 topics, got {len(chosen_seven)}.")
    state = get_weekly_state(db_path=db_path)
    if not state["can_generate_next"]:
        raise PermissionError(
            f"Current Week #{state['batch_num']} is LOCKED ({state['done_count']}/7 done). "
            f"Mark all 7 topics Done before generating the next 7."
        )
    next_batch = state["batch_num"] + 1
    now = _now_iso()
    with connect(db_path) as conn:
        for idx, item in enumerate(chosen_seven, start=1):
            title = (item.get("title") or "").strip()[:140]
            pillar = item.get("pillar") or "everyday_design"
            if pillar not in VALID_TOPIC_PILLARS:
                pillar = "everyday_design"
            fp = item.get("fingerprint") or topic_fingerprint(title)
            conn.execute(
                """
                INSERT INTO weekly_slots(
                    batch_num, slot_day, title, fingerprint, pillar, source,
                    source_channel, source_url, proof_metric, demand_score,
                    hook_seed, status, completed_at, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?)
                """,
                (
                    next_batch,
                    idx,
                    title,
                    fp,
                    pillar,
                    str(item.get("source") or "yt_outlier"),
                    item.get("source_channel"),
                    item.get("source_url"),
                    item.get("proof_metric"),
                    round(float(item.get("demand_score") or 0.0), 1),
                    (item.get("hook_seed") or "")[:160] or None,
                    now,
                ),
            )
    return get_weekly_state(db_path=db_path)


def mark_weekly_slot_done(slot_id: int, *, db_path: Path | None = None) -> dict[str, Any]:
    """IRREVERSIBLY mark a slot Done and permanently record it in topic_history with today's date."""
    init_db(db_path)
    now = _now_iso()
    today = _today_date_str()
    with connect(db_path) as conn:
        row = conn.execute("SELECT * FROM weekly_slots WHERE id = ?", (int(slot_id),)).fetchone()
        if not row:
            raise KeyError(f"Slot #{slot_id} not found.")
        if row["status"] == "done":
            # Irreversible: already done, never unmark
            return {"slot": dict(row), "already_done": True, "state": get_weekly_state(db_path=db_path)}

        conn.execute(
            "UPDATE weekly_slots SET status = 'done', completed_at = ? WHERE id = ? AND status = 'pending'",
            (now, int(slot_id)),
        )
        conn.execute(
            """
            INSERT INTO topic_history(
                fingerprint, title, pillar, outcome, batch_num,
                completed_date, completed_at, source_url, proof_metric, notes
            ) VALUES (?, ?, ?, 'done', ?, ?, ?, ?, ?, ?)
            ON CONFLICT(fingerprint) DO UPDATE SET
                outcome = 'done',
                batch_num = excluded.batch_num,
                completed_date = excluded.completed_date,
                completed_at = excluded.completed_at
            """,
            (
                row["fingerprint"],
                row["title"],
                row["pillar"],
                row["batch_num"],
                today,
                now,
                row["source_url"],
                row["proof_metric"],
                f"Week #{row['batch_num']} · Day {row['slot_day']}",
            ),
        )
        updated = conn.execute("SELECT * FROM weekly_slots WHERE id = ?", (int(slot_id),)).fetchone()
    return {"slot": dict(updated), "already_done": False, "state": get_weekly_state(db_path=db_path)}


def replace_pending_slot(
    slot_id: int,
    new_item: dict[str, Any],
    *,
    record_old_rejected: bool = True,
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Replace a PENDING slot only (refuses Done slots). Optionally blacklists the replaced topic."""
    init_db(db_path)
    now = _now_iso()
    today = _today_date_str()
    with connect(db_path) as conn:
        old = conn.execute("SELECT * FROM weekly_slots WHERE id = ?", (int(slot_id),)).fetchone()
        if not old:
            raise KeyError(f"Slot #{slot_id} not found.")
        if old["status"] == "done":
            raise PermissionError("This topic is permanently marked DONE and cannot be changed or unmarked.")

        if record_old_rejected:
            conn.execute(
                """
                INSERT OR IGNORE INTO topic_history(
                    fingerprint, title, pillar, outcome, batch_num,
                    completed_date, completed_at, source_url, proof_metric, notes
                ) VALUES (?, ?, ?, 'rejected', ?, ?, ?, ?, ?, ?)
                """,
                (
                    old["fingerprint"],
                    old["title"],
                    old["pillar"],
                    old["batch_num"],
                    today,
                    now,
                    old["source_url"],
                    old["proof_metric"],
                    f"Swapped out of Week #{old['batch_num']} Day {old['slot_day']}",
                ),
            )

        title = (new_item.get("title") or "").strip()[:140]
        pillar = new_item.get("pillar") or old["pillar"]
        if pillar not in VALID_TOPIC_PILLARS:
            pillar = old["pillar"]
        fp = new_item.get("fingerprint") or topic_fingerprint(title)
        conn.execute(
            """
            UPDATE weekly_slots
            SET title = ?, fingerprint = ?, pillar = ?, source = ?,
                source_channel = ?, source_url = ?, proof_metric = ?,
                demand_score = ?, hook_seed = ?, created_at = ?
            WHERE id = ? AND status = 'pending'
            """,
            (
                title,
                fp,
                pillar,
                str(new_item.get("source") or "custom"),
                new_item.get("source_channel"),
                new_item.get("source_url"),
                new_item.get("proof_metric"),
                round(float(new_item.get("demand_score") or 80.0), 1),
                (new_item.get("hook_seed") or "")[:160] or None,
                now,
                int(slot_id),
            ),
        )
    return get_weekly_state(db_path=db_path)


def set_active_weekly_slot(
    slot_id: int,
    *,
    launched_conv_id: str | None = None,
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Pin a specific pending slot as the active topic synced across UI and `studio.py today`."""
    init_db(db_path)
    now = _now_iso()
    with connect(db_path) as conn:
        row = conn.execute("SELECT * FROM weekly_slots WHERE id = ?", (int(slot_id),)).fetchone()
        if not row:
            raise KeyError(f"Slot #{slot_id} not found.")
        if row["status"] == "done":
            raise PermissionError("Cannot activate a slot that is already permanently DONE.")
        conn.execute(
            "INSERT INTO studio_prefs(key, value, updated_at) VALUES ('active_weekly_slot_id', ?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
            (str(int(slot_id)), now),
        )
        if launched_conv_id:
            conn.execute(
                "UPDATE weekly_slots SET launched_conv_id = ?, launched_at = ? WHERE id = ?",
                (str(launched_conv_id), now, int(slot_id)),
            )
        row = conn.execute("SELECT * FROM weekly_slots WHERE id = ?", (int(slot_id),)).fetchone()
    return {"slot": dict(row), "state": get_weekly_state(db_path=db_path)}
